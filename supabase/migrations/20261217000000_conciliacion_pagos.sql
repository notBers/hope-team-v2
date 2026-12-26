-- T020 (primera entrega): coincidencias al registrar o validar un pago.
--
-- Antes, dos registros administrativos del mismo abono con claves de
-- operación distintas producían dos pagos validados y dos recibos. La clave
-- solo protege los reintentos del mismo formulario. Ahora la base compara
-- cada pago nuevo o por validar con los pagos vigentes de la misma familia y,
-- si encuentra uno parecido, pide confirmación con motivo. No hay unicidad
-- obligatoria sobre la referencia: el club aún no confirmó qué identificador
-- del banco es fiable ni su alcance (ver la PR). Dos pagos genuinos con datos
-- parecidos se registran con su motivo, que queda en el pago y en el registro.

-- ─── Referencia normalizada ────────────────────────────────────────────────

-- Mayúsculas y solo letras y números: «trf-0042», «TRF 0042» y «Trf.0042»
-- coinciden. Los ceros a la izquierda se conservan (decisión pendiente).
create function privado.normalizar_referencia(p_referencia text)
returns text
language sql immutable
set search_path = ''
as $$ select nullif(upper(regexp_replace(coalesce(p_referencia, ''), '[^0-9A-Za-z]', '', 'g')), '') $$;

revoke all on function privado.normalizar_referencia(text) from public, anon, authenticated;
-- La columna generada la calcula quien inserta: el servidor (service_role)
-- y los datos de prueba escriben pagos directamente.
grant execute on function privado.normalizar_referencia(text) to service_role;

alter table public.pagos
  add column referencia_normalizada text generated always as (privado.normalizar_referencia(referencia)) stored;

-- Confirmación motivada de que un pago es distinto de los parecidos. Es una
-- nota interna: la familia ve su pago, pero no esta decisión.
create table public.pagos_confirmaciones (
  pago_id uuid primary key references public.pagos (id),
  motivo text not null check (length(motivo) between 1 and 300),
  coincide_con uuid[] not null check (cardinality(coincide_con) > 0),
  confirmado_por uuid not null references auth.users (id),
  confirmado_en timestamptz not null default now()
);

create trigger pagos_confirmaciones_inmutables
  before update or delete on public.pagos_confirmaciones
  for each row execute function privado.impedir_cambio_movimiento();

alter table public.pagos_confirmaciones enable row level security;
revoke all on public.pagos_confirmaciones from anon, authenticated;
grant select on public.pagos_confirmaciones to authenticated;
create policy "administración lee confirmaciones" on public.pagos_confirmaciones for select to authenticated
  using ((select privado.es_administrador()));

create index pagos_referencia_idx on public.pagos (familia_id, referencia_normalizada) where referencia_normalizada is not null;
create index pagos_familia_fecha_idx on public.pagos (familia_id, fecha_pago);

-- ─── Coincidencias ─────────────────────────────────────────────────────────

-- Pagos vigentes (en revisión o validados) de la familia que pueden ser el
-- mismo abono:
--   · «referencia»: mismo medio, misma referencia normalizada e importe;
--   · «archivo»: el mismo comprobante (huella) ya enviado;
--   · «fecha_importe»: transferencia del mismo día e importe cuando a alguno
--     le falta la referencia.
-- El efectivo sin referencia no se compara: dos pagos en caja del mismo día
-- e importe son habituales (política pendiente del club).
create function privado.coincidencias_pago(
  p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid
)
returns table (pago_id uuid, motivo text, estado text, origen text, medio text, importe_centavos integer,
  fecha_pago date, referencia text, recibo_numero integer)
language sql stable
set search_path = ''
as $$
  select p.id,
    case
      when p_huella is not null and p.huella_archivo = p_huella then 'archivo'
      when privado.normalizar_referencia(p_referencia) is not null
        and p.referencia_normalizada = privado.normalizar_referencia(p_referencia) then 'referencia'
      else 'fecha_importe'
    end,
    p.estado, p.origen, p.medio, coalesce(p.importe_centavos, p.importe_declarado_centavos), p.fecha_pago, p.referencia, p.recibo_numero
  from public.pagos p
  where p.familia_id = p_familia
    and p.estado in ('en_revision', 'validado')
    and p.id is distinct from p_excluir
    and (
      (p_huella is not null and p.huella_archivo = p_huella)
      or (
        p.medio = p_medio
        and coalesce(p.importe_centavos, p.importe_declarado_centavos) = p_importe
        and (
          (privado.normalizar_referencia(p_referencia) is not null
            and p.referencia_normalizada = privado.normalizar_referencia(p_referencia))
          or (p_medio = 'transferencia' and p.fecha_pago = p_fecha
            and (p.referencia_normalizada is null or privado.normalizar_referencia(p_referencia) is null))
        )
      )
    )
  order by p.registrado_en, p.id
$$;

revoke all on function privado.coincidencias_pago(uuid, text, integer, date, text, text, uuid) from public, anon, authenticated;

-- Detiene la operación si hay coincidencias sin motivo. El detalle viaja como
-- JSON para que la administración vea con qué pagos coincide.
create function privado.exigir_confirmacion(p_coincidencias jsonb, p_motivo text)
returns text
language plpgsql stable
set search_path = ''
as $$
declare
  v_motivo text := nullif(regexp_replace(trim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), '');
begin
  if jsonb_array_length(p_coincidencias) = 0 then
    return null;
  end if;
  if v_motivo is null then
    raise exception 'Hay un pago parecido de esta familia. Revisa si es el mismo abono antes de continuar.'
      using errcode = 'LFC01', detail = p_coincidencias::text;
  end if;
  if length(v_motivo) > 300 then
    raise exception 'Usa como máximo 300 caracteres en el motivo.' using errcode = 'P0001';
  end if;
  return v_motivo;
end;
$$;

revoke all on function privado.exigir_confirmacion(jsonb, text) from public, anon, authenticated;

create function privado.coincidencias_json(
  p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid
)
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.pago_id, 'motivo', c.motivo, 'estado', c.estado, 'origen', c.origen, 'medio', c.medio,
    'importe_centavos', c.importe_centavos, 'fecha_pago', c.fecha_pago, 'referencia', c.referencia,
    'recibo_numero', c.recibo_numero)), '[]'::jsonb)
  from privado.coincidencias_pago(p_familia, p_medio, p_importe, p_fecha, p_referencia, p_huella, p_excluir) c
$$;

revoke all on function privado.coincidencias_json(uuid, text, integer, date, text, text, uuid) from public, anon, authenticated;

create function privado.confirmar_coincidencia(p_pago uuid, p_motivo text, p_coincidencias jsonb, p_actor uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.pagos_confirmaciones (pago_id, motivo, coincide_con, confirmado_por)
  select p_pago, p_motivo, array(select (e ->> 'id')::uuid from jsonb_array_elements(p_coincidencias) e), p_actor
  where p_motivo is not null
$$;

revoke all on function privado.confirmar_coincidencia(uuid, text, jsonb, uuid) from public, anon, authenticated;

-- ─── Registro administrativo ───────────────────────────────────────────────

drop function public.admin_registrar_pago(uuid, integer, date, text, text, uuid);

create function public.admin_registrar_pago(
  p_familia uuid, p_importe_centavos integer, p_fecha date, p_medio text, p_referencia text, p_clave uuid,
  p_motivo_coincidencia text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_existente public.pagos;
  v_referencia text;
  v_coincidencias jsonb;
  v_motivo text;
  v_id uuid;
  v_recibo integer;
begin
  perform privado.exigir_clave(p_clave);
  v_referencia := privado.validar_datos_pago(p_importe_centavos, p_fecha, p_referencia);
  -- Reintento de la misma operación: devuelve el pago ya registrado.
  select * into v_existente from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_existente.origen, v_existente.familia_id, v_existente.importe_centavos, v_existente.fecha_pago,
        v_existente.medio, v_existente.referencia)
        is distinct from ('administracion', p_familia, p_importe_centavos, p_fecha, p_medio, v_referencia) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  -- Bloquea la familia: dos registros simultáneos se deciden uno detrás de otro
  -- y el segundo ve el primero como coincidencia.
  perform 1 from public.familias where id = p_familia and archivado_en is null for update;
  if not found then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  if p_medio is null or p_medio not in ('transferencia', 'efectivo') then
    raise exception 'Elige el medio de pago.' using errcode = 'P0001';
  end if;
  -- Otro envío con la misma clave pudo confirmar mientras esperábamos.
  select * into v_existente from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_existente.origen, v_existente.familia_id, v_existente.importe_centavos, v_existente.fecha_pago,
        v_existente.medio, v_existente.referencia)
        is distinct from ('administracion', p_familia, p_importe_centavos, p_fecha, p_medio, v_referencia) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  v_coincidencias := privado.coincidencias_json(p_familia, p_medio, p_importe_centavos, p_fecha, v_referencia, null, null);
  v_motivo := privado.exigir_confirmacion(v_coincidencias, p_motivo_coincidencia);

  begin
    -- Si la inserción falla, el bloque deshace también el número: sin huecos.
    v_recibo := privado.siguiente_numero('recibo');
    insert into public.pagos (familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, referencia,
      estado, registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion)
    values (p_familia, 'administracion', p_medio, p_importe_centavos, p_importe_centavos, p_fecha, v_referencia,
      'validado', v_actor, v_actor, now(), v_recibo, p_clave)
    returning id into v_id;
  exception when unique_violation then
    select * into v_existente from public.pagos where clave_operacion = p_clave;
    if not found then
      raise;
    end if;
    if (v_existente.origen, v_existente.familia_id, v_existente.importe_centavos, v_existente.fecha_pago,
        v_existente.medio, v_existente.referencia)
        is distinct from ('administracion', p_familia, p_importe_centavos, p_fecha, p_medio, v_referencia) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end;
  perform privado.confirmar_coincidencia(v_id, v_motivo, v_coincidencias, v_actor);
  perform privado.registrar('pago', v_id, null, 'registrar_pago',
    jsonb_build_object('familia_id', p_familia, 'importe_centavos', p_importe_centavos, 'medio', p_medio,
      'fecha_pago', p_fecha, 'recibo', v_recibo)
      || case when v_motivo is null then '{}'::jsonb
         else jsonb_build_object('coincidencia_motivo', v_motivo, 'coincide_con', v_coincidencias) end,
    v_actor);
  return v_id;
end;
$$;

-- ─── Validación de comprobantes ────────────────────────────────────────────

drop function public.admin_validar_pago(uuid, integer);

-- Valida un comprobante en revisión. Si ya hay un pago validado parecido
-- (por ejemplo, la administración registró la misma transferencia), pide
-- motivo; si no es el mismo abono, la alternativa es pedir corrección.
-- Repetir la misma validación devuelve el mismo recibo.
create function public.admin_validar_pago(p_pago uuid, p_importe_centavos integer, p_motivo_coincidencia text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_pago public.pagos;
  v_coincidencias jsonb;
  v_motivo text;
  v_recibo integer;
begin
  select * into v_pago from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  -- Mismo orden de bloqueo que el registro: primero la familia, luego el pago.
  perform 1 from public.familias where id = v_pago.familia_id for update;
  select * into v_pago from public.pagos where id = p_pago for update;
  if v_pago.estado = 'validado' then
    if v_pago.importe_centavos = p_importe_centavos then
      return v_pago.recibo_numero;
    end if;
    raise exception 'El pago ya fue validado por otro importe. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;
  if p_importe_centavos is null or p_importe_centavos <= 0 or p_importe_centavos > 10000000 then
    raise exception 'El importe validado debe ser mayor que cero y como máximo USD 100.000.' using errcode = 'P0001';
  end if;
  -- Solo cuentan los pagos ya validados: dos comprobantes en revisión se
  -- resuelven al validar el segundo.
  select coalesce(jsonb_agg(e), '[]'::jsonb) into v_coincidencias
  from jsonb_array_elements(privado.coincidencias_json(v_pago.familia_id, v_pago.medio, p_importe_centavos, v_pago.fecha_pago,
    v_pago.referencia, v_pago.huella_archivo, v_pago.id)) e
  where e ->> 'estado' = 'validado';
  v_motivo := privado.exigir_confirmacion(v_coincidencias, p_motivo_coincidencia);
  v_recibo := privado.siguiente_numero('recibo');
  update public.pagos
  set estado = 'validado', importe_centavos = p_importe_centavos, revisado_por = v_actor, revisado_en = now(), recibo_numero = v_recibo
  where id = p_pago;
  perform privado.confirmar_coincidencia(p_pago, v_motivo, v_coincidencias, v_actor);
  perform privado.registrar('pago', p_pago, null, 'validar_pago',
    jsonb_build_object('familia_id', v_pago.familia_id, 'importe_declarado_centavos', v_pago.importe_declarado_centavos,
      'importe_centavos', p_importe_centavos, 'recibo', v_recibo)
      || case when v_motivo is null then '{}'::jsonb
         else jsonb_build_object('coincidencia_motivo', v_motivo, 'coincide_con', v_coincidencias) end,
    v_actor);
  return v_recibo;
end;
$$;

revoke all on function
  public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text),
  public.admin_validar_pago(uuid, integer, text)
from public, anon;
grant execute on function
  public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text),
  public.admin_validar_pago(uuid, integer, text)
to authenticated;

-- ─── Informe de solo lectura ───────────────────────────────────────────────

-- Pares de pagos vigentes que coinciden según las mismas reglas, para revisar
-- los históricos. No cambia nada: corregir un duplicado ya validado sigue el
-- camino de aplicaciones y caja, y la reversión completa de un pago validado
-- espera su propia decisión (D013/D019).
create function public.admin_posibles_duplicados()
returns table (pago_id uuid, coincide_con uuid, motivo text, confirmado boolean, familia_id uuid, familia text,
  medio text, importe_centavos integer, fecha_pago date, referencia text, estado text, recibo_numero integer,
  otro_fecha_pago date, otro_referencia text, otro_estado text, otro_recibo_numero integer)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  perform privado.exigir_administrador();
  return query
  select p.id, c.pago_id, c.motivo,
    exists (select 1 from public.pagos_confirmaciones k
      where (k.pago_id = p.id and c.pago_id = any (k.coincide_con)) or (k.pago_id = o.id and p.id = any (k.coincide_con))),
    p.familia_id, f.nombre, p.medio, coalesce(p.importe_centavos, p.importe_declarado_centavos), p.fecha_pago, p.referencia,
    p.estado, p.recibo_numero, c.fecha_pago, c.referencia, c.estado, c.recibo_numero
  from public.pagos p
  join public.familias f on f.id = p.familia_id
  cross join lateral privado.coincidencias_pago(p.familia_id, p.medio, coalesce(p.importe_centavos, p.importe_declarado_centavos),
    p.fecha_pago, p.referencia, p.huella_archivo, p.id) c
  join public.pagos o on o.id = c.pago_id
  where p.estado in ('en_revision', 'validado')
    -- Cada par una vez: el pago posterior frente al anterior.
    and (o.registrado_en, o.id) < (p.registrado_en, p.id)
  order by f.nombre, p.familia_id, p.registrado_en desc, p.id;
end;
$$;

revoke all on function public.admin_posibles_duplicados() from public, anon;
grant execute on function public.admin_posibles_duplicados() to authenticated;
