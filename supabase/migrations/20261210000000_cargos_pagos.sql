-- T006: cargos, comprobantes y aplicación de pagos.
--
-- Cargo: la administración lo emite de forma explícita para un plan de la
-- matrícula y un período. Copia el plan, la tarifa, los beneficios y el importe
-- en centavos de USD; los cambios posteriores del catálogo o del grupo no lo
-- alteran. Si el importe depende de una regla no confirmada (prorrateo,
-- frecuencia del bus, acumulación de beneficios), la base no lo calcula: pide
-- un importe con motivo.
--
-- Pago: dinero recibido de una familia. La familia envía un comprobante
-- privado y la administración lo valida, o la administración registra un pago
-- recibido. Subir un comprobante no es pagar: solo un pago validado tiene recibo
-- interno y se puede aplicar.
--
-- Aplicación: movimiento que destina parte de un pago validado a un cargo. Lo
-- que no se aplica queda como saldo a favor de la familia. Una corrección es un
-- movimiento compensatorio vinculado al original; ninguno se borra ni se edita.
--
-- Cada escritura pasa por una función que verifica el actor en la base,
-- bloquea las filas afectadas (siempre pago antes que cargo), registra el
-- cambio en la misma transacción y acepta una clave de operación: repetir la
-- misma clave devuelve la operación ya registrada en lugar de duplicarla.

-- Clave compuesta para que el cargo guarde matrícula y alumno coherentes.
alter table public.matriculas add constraint matriculas_id_alumno_key unique (id, alumno_id);

-- ─── Cargos ────────────────────────────────────────────────────────────────

create table public.cargos (
  id uuid primary key default gen_random_uuid(),
  matricula_id uuid not null,
  alumno_id uuid not null references public.alumnos (id),
  asignacion_id uuid not null,
  plan_id uuid not null,
  -- Copias del momento de la emisión.
  plan_nombre text not null,
  periodo_desde date not null,
  periodo_hasta date not null,
  vence_el date not null,
  tarifa_id uuid references public.tarifas (id),
  tarifa_centavos integer check (tarifa_centavos > 0),
  beneficios jsonb not null default '[]' check (jsonb_typeof(beneficios) = 'array'),
  -- calculado: tarifa y, como mucho, un beneficio que cubre todo el período.
  -- manual: importe indicado por la administración con su motivo.
  modo text not null check (modo in ('calculado', 'manual')),
  motivo_importe text check (motivo_importe is null or length(motivo_importe) between 1 and 300),
  importe_centavos integer not null check (importe_centavos between 1 and 10000000),
  moneda text not null default 'USD' check (moneda = 'USD'),
  emitido_por uuid not null references auth.users (id),
  emitido_en timestamptz not null default now(),
  clave_operacion uuid not null unique,
  anulado_en timestamptz,
  anulado_por uuid references auth.users (id),
  motivo_anulacion text,
  foreign key (matricula_id, alumno_id) references public.matriculas (id, alumno_id),
  foreign key (asignacion_id, matricula_id, plan_id) references public.matricula_planes (id, matricula_id, plan_id),
  check (periodo_hasta >= periodo_desde and periodo_hasta - periodo_desde <= 366),
  check (vence_el >= periodo_desde),
  check ((tarifa_id is null) = (tarifa_centavos is null)),
  check ((modo = 'manual') = (motivo_importe is not null)),
  check (modo = 'manual' or tarifa_id is not null),
  check ((anulado_en is null) = (motivo_anulacion is null) and (anulado_en is null) = (anulado_por is null)),
  -- Un plan del alumno no se cobra dos veces por el mismo día.
  exclude using gist (
    alumno_id with =, plan_id with =, daterange(periodo_desde, periodo_hasta, '[]') with &&
  ) where (anulado_en is null)
);

create index cargos_alumno_idx on public.cargos (alumno_id, periodo_desde desc);

-- ─── Pagos ─────────────────────────────────────────────────────────────────

create table public.pagos (
  id uuid primary key default gen_random_uuid(),
  familia_id uuid not null references public.familias (id),
  origen text not null check (origen in ('familia', 'administracion')),
  medio text not null check (medio in ('transferencia', 'efectivo')),
  -- Lo que la familia declara en su comprobante y lo que la administración valida.
  importe_declarado_centavos integer not null check (importe_declarado_centavos between 1 and 10000000),
  importe_centavos integer check (importe_centavos between 1 and 10000000),
  moneda text not null default 'USD' check (moneda = 'USD'),
  fecha_pago date not null,
  referencia text check (referencia is null or length(referencia) between 1 and 80),
  estado text not null check (estado in ('en_revision', 'validado', 'observado')),
  observacion text check (observacion is null or length(observacion) between 1 and 500),
  -- Comprobante privado (opcional en un pago registrado por la administración).
  ruta text unique,
  nombre_original text check (nombre_original is null or length(nombre_original) between 1 and 120),
  huella_archivo text check (huella_archivo is null or huella_archivo ~ '^[0-9a-f]{64}$'),
  tipo_mime text check (tipo_mime is null or tipo_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  tamano_bytes bigint check (tamano_bytes is null or tamano_bytes between 1 and 4194304),
  registrado_por uuid not null references auth.users (id),
  registrado_en timestamptz not null default now(),
  revisado_por uuid references auth.users (id),
  revisado_en timestamptz,
  recibo_numero integer unique,
  clave_operacion uuid not null unique,
  check ((ruta is null) = (nombre_original is null) and (ruta is null) = (tipo_mime is null) and (ruta is null) = (tamano_bytes is null)),
  check (origen = 'administracion' or (ruta is not null and huella_archivo is not null)),
  check ((estado = 'validado') = (importe_centavos is not null) and (estado = 'validado') = (recibo_numero is not null)),
  check ((estado = 'observado') = (observacion is not null)),
  check ((estado = 'en_revision') = (revisado_en is null) and (revisado_en is null) = (revisado_por is null))
);

create index pagos_familia_idx on public.pagos (familia_id, registrado_en desc);
create index pagos_estado_idx on public.pagos (estado, registrado_en);

-- ─── Aplicaciones ──────────────────────────────────────────────────────────

create table public.aplicaciones_pago (
  id uuid primary key default gen_random_uuid(),
  pago_id uuid not null references public.pagos (id),
  cargo_id uuid not null references public.cargos (id),
  -- Positivo: aplicación. Negativo: corrección que compensa una aplicación.
  importe_centavos integer not null check (importe_centavos <> 0 and abs(importe_centavos) <= 10000000),
  corrige_id uuid unique references public.aplicaciones_pago (id),
  motivo text check (motivo is null or length(motivo) between 1 and 300),
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  clave_operacion uuid not null unique,
  check ((importe_centavos < 0) = (corrige_id is not null)),
  check ((corrige_id is null) = (motivo is null))
);

create index aplicaciones_pago_pago_idx on public.aplicaciones_pago (pago_id);
create index aplicaciones_pago_cargo_idx on public.aplicaciones_pago (cargo_id);

-- Los movimientos no se editan ni se borran: se compensan.
create function privado.impedir_cambio_movimiento()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Los movimientos de pago no se modifican ni se borran. Registra una corrección.' using errcode = 'P0001';
end;
$$;

create trigger aplicaciones_pago_inmutables
  before update or delete on public.aplicaciones_pago
  for each row execute function privado.impedir_cambio_movimiento();

-- Cargos y pagos conservan su historial: se anulan u observan, no se borran.
create trigger cargos_sin_borrado before delete on public.cargos
  for each row execute function privado.impedir_cambio_movimiento();
create trigger pagos_sin_borrado before delete on public.pagos
  for each row execute function privado.impedir_cambio_movimiento();

-- Numeración correlativa de recibos internos, sin huecos: el contador se
-- bloquea dentro de la transacción que valida el pago.
create table privado.contadores (
  clave text primary key,
  valor integer not null default 0
);

insert into privado.contadores (clave) values ('recibo');
revoke all on privado.contadores from public, anon, authenticated;

-- ─── Lectura ───────────────────────────────────────────────────────────────

alter table public.cargos enable row level security;
alter table public.pagos enable row level security;
alter table public.aplicaciones_pago enable row level security;

revoke all on public.cargos, public.pagos, public.aplicaciones_pago from anon, authenticated;
grant select on public.cargos, public.pagos, public.aplicaciones_pago to authenticated;

-- La familia ve los cargos de sus alumnos vigentes y los pagos de su cuenta
-- familiar; la administración, todo.
create policy "familia ve cargos de sus alumnos" on public.cargos for select to authenticated
  using (alumno_id in (select privado.alumnos_vigentes_del_usuario()));
create policy "administración lee cargos" on public.cargos for select to authenticated
  using ((select privado.es_administrador()));

create policy "familia ve sus pagos" on public.pagos for select to authenticated
  using (familia_id in (select privado.familias_vigentes_del_usuario()));
create policy "administración lee pagos" on public.pagos for select to authenticated
  using ((select privado.es_administrador()));

-- Una aplicación es visible si se ve su pago o su cargo: así la familia conoce
-- cuánto se aplicó a cada cargo suyo.
create policy "familia ve aplicaciones de sus pagos y cargos" on public.aplicaciones_pago for select to authenticated
  using (
    pago_id in (select p.id from public.pagos p)
    or cargo_id in (select c.id from public.cargos c)
  );
create policy "administración lee aplicaciones" on public.aplicaciones_pago for select to authenticated
  using ((select privado.es_administrador()));

-- Plan vigente o programado de los alumnos de la familia, con la tarifa de hoy.
-- Los acuerdos y sus motivos siguen siendo internos: la familia ve los
-- beneficios aplicados en cada cargo emitido.
create function public.familia_planes()
returns table (alumno_id uuid, plan text, periodicidad text, vigente_desde date, vigente_hasta date, tarifa_centavos integer)
language sql stable security definer
set search_path = ''
as $$
  select m.alumno_id, p.nombre, p.periodicidad, mp.vigente_desde, mp.vigente_hasta,
    (select t.importe_centavos from public.tarifas t
      where t.plan_id = p.id and t.anulada_en is null and t.vigente_desde <= privado.hoy()
      order by t.vigente_desde desc limit 1)
  from public.matricula_planes mp
  join public.matriculas m on m.id = mp.matricula_id
  join public.planes p on p.id = mp.plan_id
  where m.alumno_id in (select privado.alumnos_vigentes_del_usuario((select auth.uid())))
    and m.fecha_baja is null
    and mp.anulado_en is null
    and (mp.vigente_hasta is null or mp.vigente_hasta >= privado.hoy())
  order by p.tipo, p.nombre, mp.vigente_desde
$$;

revoke all on function public.familia_planes() from public, anon;
grant execute on function public.familia_planes() to authenticated;

-- ─── Utilidades internas ───────────────────────────────────────────────────

create function privado.familias_vigentes_de(p_usuario uuid)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select fm.familia_id
  from public.familia_miembros fm
  join public.familias f on f.id = fm.familia_id
  where fm.user_id = p_usuario
    and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)
    and f.archivado_en is null
$$;

-- Importe legible en mensajes: USD 40.00.
create function privado.usd(p_centavos integer)
returns text
language sql immutable
set search_path = ''
as $$ select 'USD ' || (p_centavos / 100)::text || '.' || lpad((p_centavos % 100)::text, 2, '0') $$;

create function privado.exigir_clave(p_clave uuid)
returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_clave is null then
    raise exception 'Falta la clave de operación. Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;
end;
$$;

create function privado.clave_reutilizada()
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Esta clave de operación ya se usó para otra operación. Recarga la página.' using errcode = 'P0001';
end;
$$;

create function privado.siguiente_numero(p_clave text)
returns integer
language sql
security definer
set search_path = ''
as $$ update privado.contadores set valor = valor + 1 where clave = p_clave returning valor $$;

-- Neto aplicado de un pago o a un cargo: aplicaciones menos correcciones.
create function privado.aplicado_de_pago(p_pago uuid)
returns integer
language sql stable
set search_path = ''
as $$ select coalesce(sum(importe_centavos), 0)::integer from public.aplicaciones_pago where pago_id = p_pago $$;

create function privado.aplicado_a_cargo(p_cargo uuid)
returns integer
language sql stable
set search_path = ''
as $$ select coalesce(sum(importe_centavos), 0)::integer from public.aplicaciones_pago where cargo_id = p_cargo $$;

-- Importe de un cargo según la tarifa y los beneficios de la asignación. Si
-- hace falta una regla no confirmada, devuelve la decisión pendiente y ningún
-- importe. Redondeo de porcentajes: al centavo más cercano, la mitad sube.
create function privado.calcular_cargo(p_asignacion uuid, p_desde date, p_hasta date,
  out tarifa_id uuid, out tarifa_centavos integer, out beneficios jsonb, out importe_centavos integer, out decision text)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_asignacion public.matricula_planes;
  v_plan public.planes;
  v_tarifa public.tarifas;
  v_periodo daterange := daterange(p_desde, p_hasta, '[]');
  v_total integer;
  v_parciales integer;
  v_beneficio public.beneficios;
begin
  select * into v_asignacion from public.matricula_planes where id = p_asignacion;
  select * into v_plan from public.planes where id = v_asignacion.plan_id;
  select * into v_tarifa from public.tarifas
  where plan_id = v_plan.id and anulada_en is null and vigente_desde <= p_desde
  order by vigente_desde desc limit 1;
  tarifa_id := v_tarifa.id;
  tarifa_centavos := v_tarifa.importe_centavos;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'tipo', b.tipo, 'modalidad', b.modalidad, 'porcentaje', b.porcentaje,
      'importe_centavos', b.importe_centavos, 'vigente_desde', b.vigente_desde, 'vigente_hasta', b.vigente_hasta
    ) order by b.vigente_desde, b.creado_en), '[]'::jsonb),
    count(*)::integer,
    (count(*) filter (where not daterange(b.vigente_desde, b.vigente_hasta, '[]') @> v_periodo))::integer
  into beneficios, v_total, v_parciales
  from public.beneficios b
  where b.asignacion_id = p_asignacion and b.anulado_en is null
    and daterange(b.vigente_desde, b.vigente_hasta, '[]') && v_periodo;

  if not daterange(v_asignacion.vigente_desde, v_asignacion.vigente_hasta, '[]') @> v_periodo then
    decision := 'El alumno no tiene este plan durante todo el período y el prorrateo no está confirmado.';
  elsif v_plan.periodicidad = 'sin_confirmar' then
    decision := 'La frecuencia de este plan no está confirmada.';
  elsif v_plan.periodicidad = 'unica' then
    decision := 'Un plan de pago único requiere indicación manual.';
  elsif v_plan.periodicidad = 'mensual'
    and (p_desde <> date_trunc('month', p_desde)::date or p_hasta <> (date_trunc('month', p_desde) + interval '1 month - 1 day')::date) then
    decision := 'Un plan mensual se calcula por mes completo y el prorrateo no está confirmado.';
  elsif v_plan.periodicidad = 'semanal' and p_hasta - p_desde <> 6 then
    decision := 'Un plan semanal se calcula por semana completa y el prorrateo no está confirmado.';
  elsif v_tarifa.id is null then
    decision := 'El plan no tiene tarifa vigente al inicio del período.';
  elsif exists (
    select 1 from public.tarifas
    where plan_id = v_plan.id and anulada_en is null and vigente_desde > p_desde and vigente_desde <= p_hasta
  ) then
    decision := 'La tarifa cambia dentro del período y el prorrateo no está confirmado.';
  elsif v_total > 1 then
    decision := format('Hay %s beneficios en el período y la acumulación no está confirmada.', v_total);
  elsif v_parciales > 0 then
    decision := 'El beneficio no cubre todo el período y el prorrateo no está confirmado.';
  else
    importe_centavos := v_tarifa.importe_centavos;
    if v_total = 1 then
      select b.* into v_beneficio from public.beneficios b
      where b.id = (calcular_cargo.beneficios -> 0 ->> 'id')::uuid;
      importe_centavos := case v_beneficio.modalidad
        when 'porcentaje' then (v_tarifa.importe_centavos * (100 - v_beneficio.porcentaje) + 50) / 100
        when 'descuento' then greatest(0, v_tarifa.importe_centavos - v_beneficio.importe_centavos)
        else v_beneficio.importe_centavos
      end;
    end if;
    if importe_centavos = 0 then
      importe_centavos := null;
      decision := 'Con el beneficio vigente el importe es USD 0.00: no hace falta emitir el cargo.';
    end if;
  end if;
end;
$$;

revoke all on function privado.familias_vigentes_de(uuid), privado.usd(integer), privado.exigir_clave(uuid),
  privado.clave_reutilizada(), privado.siguiente_numero(text), privado.aplicado_de_pago(uuid),
  privado.aplicado_a_cargo(uuid), privado.calcular_cargo(uuid, date, date), privado.impedir_cambio_movimiento()
  from public, anon, authenticated;

-- ─── Cargos ────────────────────────────────────────────────────────────────

-- Emite un cargo para un plan del alumno. Sin importe, lo calcula; si el
-- cálculo depende de una regla no confirmada, lo rechaza y pide un importe con
-- motivo. Con importe, exige el motivo y conserva la tarifa y los beneficios
-- del período como referencia.
create function public.admin_emitir_cargo(
  p_asignacion uuid, p_desde date, p_hasta date, p_vence date,
  p_importe_centavos integer, p_motivo text, p_clave uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_existente public.cargos;
  v_alumno uuid;
  v_matricula uuid;
  v_asignacion public.matricula_planes;
  v_plan public.planes;
  v_calculo record;
  v_modo text;
  v_motivo text := case when p_importe_centavos is not null
    then privado.texto_requerido(p_motivo, 'el motivo del importe', 300) end;
  v_importe integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  select m.alumno_id into v_alumno
  from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id
  where mp.id = p_asignacion;
  if v_alumno is null then
    raise exception 'Elige un plan del alumno.' using errcode = 'P0001';
  end if;
  -- Bloquea alumno y matrícula: ordena emisiones y cambios de plan simultáneos.
  v_matricula := privado.matricula_para_acuerdo(v_alumno);

  select * into v_existente from public.cargos where clave_operacion = p_clave;
  if found then
    if (v_existente.asignacion_id, v_existente.periodo_desde, v_existente.periodo_hasta, v_existente.vence_el,
        case when v_existente.modo = 'manual' then v_existente.importe_centavos end, v_existente.motivo_importe)
        is distinct from (p_asignacion, p_desde, p_hasta, p_vence, p_importe_centavos, v_motivo) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;

  select * into v_asignacion from public.matricula_planes where id = p_asignacion;
  if v_asignacion.matricula_id <> v_matricula or v_asignacion.anulado_en is not null then
    raise exception 'Ese plan del alumno está anulado o pertenece a una matrícula cerrada.' using errcode = 'P0001';
  end if;
  if p_desde is null or p_hasta is null then
    raise exception 'Indica el período del cargo.' using errcode = 'P0001';
  end if;
  if p_hasta < p_desde then
    raise exception 'El período termina antes de empezar.' using errcode = 'P0001';
  end if;
  if p_hasta - p_desde > 366 then
    raise exception 'El período no puede superar un año.' using errcode = 'P0001';
  end if;
  if p_vence is null or p_vence < p_desde then
    raise exception 'El vencimiento debe ser el primer día del período o posterior.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.cargos
    where alumno_id = v_alumno and plan_id = v_asignacion.plan_id and anulado_en is null
      and daterange(periodo_desde, periodo_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    raise exception 'Este plan ya tiene un cargo en ese período.' using errcode = 'P0001';
  end if;

  select * into v_calculo from privado.calcular_cargo(p_asignacion, p_desde, p_hasta);
  if p_importe_centavos is null then
    if v_calculo.decision is not null then
      raise exception '% Indica el importe y el motivo.', v_calculo.decision using errcode = 'P0001';
    end if;
    v_modo := 'calculado';
    v_importe := v_calculo.importe_centavos;
  else
    if p_importe_centavos <= 0 or p_importe_centavos > 10000000 then
      raise exception 'El importe debe ser mayor que cero y como máximo USD 100.000.' using errcode = 'P0001';
    end if;
    v_modo := 'manual';
    v_importe := p_importe_centavos;
  end if;

  select * into v_plan from public.planes where id = v_asignacion.plan_id;
  insert into public.cargos (matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta,
    vence_el, tarifa_id, tarifa_centavos, beneficios, modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
  values (v_matricula, v_alumno, p_asignacion, v_plan.id, v_plan.nombre, p_desde, p_hasta,
    p_vence, v_calculo.tarifa_id, v_calculo.tarifa_centavos, v_calculo.beneficios, v_modo, v_motivo, v_importe, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('cargo', v_id, v_alumno, 'emitir_cargo',
    jsonb_build_object('plan_id', v_plan.id, 'periodo_desde', p_desde, 'periodo_hasta', p_hasta, 'vence_el', p_vence,
      'importe_centavos', v_importe, 'modo', v_modo, 'motivo', v_motivo), v_actor);
  return v_id;
end;
$$;

-- Anula un cargo emitido por error. Se conserva con su motivo. Si tiene pagos
-- aplicados, hay que corregirlos antes.
create function public.admin_anular_cargo(p_cargo uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_cargo public.cargos;
begin
  select * into v_cargo from public.cargos where id = p_cargo for update;
  if not found then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  if v_cargo.anulado_en is not null then
    raise exception 'El cargo ya está anulado.' using errcode = 'P0001';
  end if;
  if privado.aplicado_a_cargo(p_cargo) <> 0 then
    raise exception 'El cargo tiene pagos aplicados. Corrige esas aplicaciones antes de anularlo.' using errcode = 'P0001';
  end if;
  update public.cargos set anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo where id = p_cargo;
  perform privado.registrar('cargo', p_cargo, v_cargo.alumno_id, 'anular_cargo',
    jsonb_build_object('plan_id', v_cargo.plan_id, 'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta,
      'importe_centavos', v_cargo.importe_centavos, 'motivo', v_motivo), v_actor);
end;
$$;

-- ─── Comprobantes y pagos ──────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes-pagos', 'comprobantes-pagos', false, 4194304,
  array['application/pdf', 'image/jpeg', 'image/png']);

-- Igual que los documentos: sin acceso directo al bucket. El servidor sube y
-- entrega los archivos después de comprobar la sesión y RLS.
create policy "comprobantes solo a través del servidor"
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'comprobantes-pagos')
  with check (bucket_id <> 'comprobantes-pagos');

create function public.familia_puede_enviar_pago(p_familia uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (select 1 from privado.familias_vigentes_del_usuario() f where f = p_familia)
$$;

revoke all on function public.familia_puede_enviar_pago(uuid) from public, anon;
grant execute on function public.familia_puede_enviar_pago(uuid) to authenticated;

create function privado.validar_datos_pago(p_importe integer, p_fecha date, p_referencia text)
returns text
language plpgsql stable
set search_path = ''
as $$
declare
  v_referencia text := nullif(regexp_replace(trim(coalesce(p_referencia, '')), '\s+', ' ', 'g'), '');
begin
  if p_importe is null or p_importe <= 0 or p_importe > 10000000 then
    raise exception 'El importe debe ser mayor que cero y como máximo USD 100.000.' using errcode = 'P0001';
  end if;
  if p_fecha is null then
    raise exception 'Indica la fecha del pago.' using errcode = 'P0001';
  end if;
  if p_fecha > privado.hoy() then
    raise exception 'La fecha del pago no puede ser futura.' using errcode = 'P0001';
  end if;
  if length(v_referencia) > 80 then
    raise exception 'Usa como máximo 80 caracteres en la referencia.' using errcode = 'P0001';
  end if;
  return v_referencia;
end;
$$;

revoke all on function privado.validar_datos_pago(integer, date, text) from public, anon, authenticated;

-- Registra el comprobante ya subido por el servidor como pago en revisión. Si
-- la clave ya se usó, devuelve ese pago y `nuevo` falso: el servidor borra el
-- archivo repetido.
create function public.familia_registrar_comprobante(
  p_usuario uuid, p_familia uuid, p_ruta text, p_nombre text,
  p_importe_centavos integer, p_fecha date, p_referencia text, p_clave uuid, p_huella text
)
returns table (pago_id uuid, nuevo boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existente public.pagos;
  v_referencia text;
  v_nombre text;
  v_objeto record;
  v_id uuid;
begin
  if p_usuario is null or p_familia is null or p_familia not in (select privado.familias_vigentes_de(p_usuario)) then
    raise exception 'No puedes enviar pagos para esa familia.' using errcode = '42501';
  end if;
  perform privado.exigir_clave(p_clave);
  v_referencia := privado.validar_datos_pago(p_importe_centavos, p_fecha, p_referencia);
  v_nombre := privado.texto_requerido(p_nombre, 'el nombre del archivo', 120);
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then
    raise exception 'No se pudo verificar el comprobante. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  select * into v_existente from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_existente.origen, v_existente.familia_id, v_existente.registrado_por, v_existente.importe_declarado_centavos,
        v_existente.fecha_pago, v_existente.referencia, v_existente.nombre_original, v_existente.huella_archivo)
        is distinct from ('familia', p_familia, p_usuario, p_importe_centavos, p_fecha, v_referencia, v_nombre, p_huella) then
      perform privado.clave_reutilizada();
    end if;
    return query select v_existente.id, false;
    return;
  end if;
  -- Misma forma de ruta que los documentos: <carpeta>/<identificador>.<extensión>.
  if privado.alumno_de_ruta(p_ruta) is distinct from p_familia then
    raise exception 'El archivo no corresponde a esa familia.' using errcode = 'P0001';
  end if;
  select o.metadata ->> 'mimetype' as mime, (o.metadata ->> 'size')::bigint as tamano into v_objeto
  from storage.objects o
  where o.bucket_id = 'comprobantes-pagos' and o.name = p_ruta;
  if not found then
    raise exception 'No encontramos el comprobante subido. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;

  begin
    insert into public.pagos (familia_id, origen, medio, importe_declarado_centavos, fecha_pago, referencia, estado,
      ruta, nombre_original, huella_archivo, tipo_mime, tamano_bytes, registrado_por, clave_operacion)
    values (p_familia, 'familia', 'transferencia', p_importe_centavos, p_fecha, v_referencia, 'en_revision',
      p_ruta, v_nombre, p_huella, v_objeto.mime, v_objeto.tamano, p_usuario, p_clave)
    returning id into v_id;
  exception when unique_violation then
    -- Otro envío con la misma clave confirmó primero.
    select * into v_existente from public.pagos where clave_operacion = p_clave;
    if not found then
      raise exception 'Ese comprobante ya está registrado.' using errcode = 'P0001';
    end if;
    if (v_existente.origen, v_existente.familia_id, v_existente.registrado_por, v_existente.importe_declarado_centavos,
        v_existente.fecha_pago, v_existente.referencia, v_existente.nombre_original, v_existente.huella_archivo)
        is distinct from ('familia', p_familia, p_usuario, p_importe_centavos, p_fecha, v_referencia, v_nombre, p_huella) then
      perform privado.clave_reutilizada();
    end if;
    return query select v_existente.id, false;
    return;
  end;
  perform privado.registrar('pago', v_id, null, 'enviar_comprobante',
    jsonb_build_object('familia_id', p_familia, 'importe_declarado_centavos', p_importe_centavos, 'fecha_pago', p_fecha), p_usuario);
  return query select v_id, true;
end;
$$;

revoke all on function public.familia_registrar_comprobante(uuid, uuid, text, text, integer, date, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.familia_registrar_comprobante(uuid, uuid, text, text, integer, date, text, uuid, text) to service_role;

-- Registra un pago recibido por la administración (transferencia sin
-- comprobante en la plataforma o efectivo). Queda validado con su recibo.
create function public.admin_registrar_pago(
  p_familia uuid, p_importe_centavos integer, p_fecha date, p_medio text, p_referencia text, p_clave uuid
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
  v_id uuid;
  v_recibo integer;
begin
  perform privado.exigir_clave(p_clave);
  v_referencia := privado.validar_datos_pago(p_importe_centavos, p_fecha, p_referencia);
  select * into v_existente from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_existente.origen, v_existente.familia_id, v_existente.importe_centavos, v_existente.fecha_pago,
        v_existente.medio, v_existente.referencia)
        is distinct from ('administracion', p_familia, p_importe_centavos, p_fecha, p_medio, v_referencia) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  perform 1 from public.familias where id = p_familia and archivado_en is null for share;
  if not found then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  if p_medio is null or p_medio not in ('transferencia', 'efectivo') then
    raise exception 'Elige el medio de pago.' using errcode = 'P0001';
  end if;

  begin
    -- Si la inserción falla, el bloque deshace también el número: sin huecos.
    v_recibo := privado.siguiente_numero('recibo');
    insert into public.pagos (familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, referencia,
      estado, registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion)
    values (p_familia, 'administracion', p_medio, p_importe_centavos, p_importe_centavos, p_fecha, v_referencia,
      'validado', v_actor, v_actor, now(), v_recibo, p_clave)
    returning id into v_id;
  exception when unique_violation then
    -- Otro envío con la misma clave confirmó primero: no se registra otro pago.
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
  perform privado.registrar('pago', v_id, null, 'registrar_pago',
    jsonb_build_object('familia_id', p_familia, 'importe_centavos', p_importe_centavos, 'medio', p_medio,
      'fecha_pago', p_fecha, 'recibo', v_recibo), v_actor);
  return v_id;
end;
$$;

-- Valida un comprobante en revisión con el importe realmente recibido y emite
-- el recibo interno. Repetir la misma validación devuelve el mismo recibo.
create function public.admin_validar_pago(p_pago uuid, p_importe_centavos integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_pago public.pagos;
  v_recibo integer;
begin
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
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
  v_recibo := privado.siguiente_numero('recibo');
  update public.pagos
  set estado = 'validado', importe_centavos = p_importe_centavos, revisado_por = v_actor, revisado_en = now(), recibo_numero = v_recibo
  where id = p_pago;
  perform privado.registrar('pago', p_pago, null, 'validar_pago',
    jsonb_build_object('familia_id', v_pago.familia_id, 'importe_declarado_centavos', v_pago.importe_declarado_centavos,
      'importe_centavos', p_importe_centavos, 'recibo', v_recibo), v_actor);
  return v_recibo;
end;
$$;

-- Devuelve el comprobante a la familia con la corrección que necesita. La
-- familia envía otro; este se conserva.
create function public.admin_observar_pago(p_pago uuid, p_observacion text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_observacion text := privado.texto_requerido(p_observacion, 'qué debe corregir la familia', 500);
  v_pago public.pagos;
begin
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;
  update public.pagos set estado = 'observado', observacion = v_observacion, revisado_por = v_actor, revisado_en = now()
  where id = p_pago;
  perform privado.registrar('pago', p_pago, null, 'observar_pago',
    jsonb_build_object('familia_id', v_pago.familia_id, 'observacion', v_observacion), v_actor);
end;
$$;

-- ─── Aplicaciones ──────────────────────────────────────────────────────────

-- Aplica parte del saldo disponible de un pago validado a un cargo de un
-- alumno vinculado a la familia que pagó. Lo no aplicado queda a favor.
create function public.admin_aplicar_pago(p_pago uuid, p_cargo uuid, p_importe_centavos integer, p_clave uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_pago public.pagos;
  v_cargo public.cargos;
  v_existente public.aplicaciones_pago;
  v_disponible integer;
  v_pendiente integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  -- Orden de bloqueo: pago y luego cargo.
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_existente from public.aplicaciones_pago where clave_operacion = p_clave;
  if found then
    if (v_existente.pago_id, v_existente.cargo_id, v_existente.importe_centavos) is distinct from (p_pago, p_cargo, p_importe_centavos) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Valida el pago antes de aplicarlo.' using errcode = 'P0001';
  end if;
  select * into v_cargo from public.cargos where id = p_cargo for update;
  if not found then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  if v_cargo.anulado_en is not null then
    raise exception 'El cargo está anulado.' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.familia_alumnos
    where familia_id = v_pago.familia_id and alumno_id = v_cargo.alumno_id
      and public.vinculo_vigente(vigente_desde, revocado_en)
  ) then
    raise exception 'El cargo es de un alumno que no está vinculado a la familia que pagó.' using errcode = 'P0001';
  end if;
  if p_importe_centavos is null or p_importe_centavos <= 0 then
    raise exception 'El importe a aplicar debe ser mayor que cero.' using errcode = 'P0001';
  end if;
  v_disponible := v_pago.importe_centavos - privado.aplicado_de_pago(p_pago);
  if v_disponible = 0 then
    raise exception 'El pago ya está aplicado por completo.' using errcode = 'P0001';
  end if;
  if p_importe_centavos > v_disponible then
    raise exception 'El pago solo tiene % disponibles.', privado.usd(v_disponible) using errcode = 'P0001';
  end if;
  v_pendiente := v_cargo.importe_centavos - privado.aplicado_a_cargo(p_cargo);
  if v_pendiente = 0 then
    raise exception 'El cargo ya está pagado.' using errcode = 'P0001';
  end if;
  if p_importe_centavos > v_pendiente then
    raise exception 'El cargo solo tiene % pendientes.', privado.usd(v_pendiente) using errcode = 'P0001';
  end if;
  insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
  values (p_pago, p_cargo, p_importe_centavos, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('aplicacion_pago', v_id, v_cargo.alumno_id, 'aplicar_pago',
    jsonb_build_object('pago_id', p_pago, 'cargo_id', p_cargo, 'recibo', v_pago.recibo_numero, 'plan_id', v_cargo.plan_id,
      'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta, 'importe_centavos', p_importe_centavos), v_actor);
  return v_id;
end;
$$;

-- Corrige una aplicación con un movimiento compensatorio por el mismo importe.
-- Ambos movimientos se conservan; el importe vuelve a quedar disponible en el
-- pago y pendiente en el cargo, y se puede aplicar a otro cargo.
create function public.admin_corregir_aplicacion(p_aplicacion uuid, p_motivo text, p_clave uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_original public.aplicaciones_pago;
  v_existente public.aplicaciones_pago;
  v_cargo public.cargos;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  select * into v_original from public.aplicaciones_pago where id = p_aplicacion;
  if not found then
    raise exception 'No existe esa aplicación.' using errcode = 'P0001';
  end if;
  perform 1 from public.pagos where id = v_original.pago_id for update;
  select * into v_cargo from public.cargos where id = v_original.cargo_id for update;
  select * into v_existente from public.aplicaciones_pago where clave_operacion = p_clave;
  if found then
    if (v_existente.corrige_id, v_existente.motivo) is distinct from (p_aplicacion, v_motivo) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  if v_original.corrige_id is not null then
    raise exception 'Una corrección no se corrige. Aplica el pago de nuevo si hace falta.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.aplicaciones_pago where corrige_id = p_aplicacion) then
    raise exception 'Esta aplicación ya fue corregida.' using errcode = 'P0001';
  end if;
  insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, creado_por, clave_operacion)
  values (v_original.pago_id, v_original.cargo_id, -v_original.importe_centavos, p_aplicacion, v_motivo, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('aplicacion_pago', v_id, v_cargo.alumno_id, 'corregir_aplicacion',
    jsonb_build_object('pago_id', v_original.pago_id, 'cargo_id', v_original.cargo_id, 'corrige_id', p_aplicacion,
      'plan_id', v_cargo.plan_id, 'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta,
      'importe_centavos', v_original.importe_centavos, 'motivo', v_motivo), v_actor);
  return v_id;
end;
$$;

revoke all on function
  public.admin_emitir_cargo(uuid, date, date, date, integer, text, uuid),
  public.admin_anular_cargo(uuid, text),
  public.admin_registrar_pago(uuid, integer, date, text, text, uuid),
  public.admin_validar_pago(uuid, integer),
  public.admin_observar_pago(uuid, text),
  public.admin_aplicar_pago(uuid, uuid, integer, uuid),
  public.admin_corregir_aplicacion(uuid, text, uuid)
from public, anon;

grant execute on function
  public.admin_emitir_cargo(uuid, date, date, date, integer, text, uuid),
  public.admin_anular_cargo(uuid, text),
  public.admin_registrar_pago(uuid, integer, date, text, text, uuid),
  public.admin_validar_pago(uuid, integer),
  public.admin_observar_pago(uuid, text),
  public.admin_aplicar_pago(uuid, uuid, integer, uuid),
  public.admin_corregir_aplicacion(uuid, text, uuid)
to authenticated;
