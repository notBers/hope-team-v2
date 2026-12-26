-- T022 (primera entrega): historiales de Pagos administrativos y de Caja y
-- bancos. Filtros, orden y límite se aplican en PostgreSQL antes de devolver
-- filas; los totales salen de la misma consulta filtrada, no de una página.
-- Solo la administración llama a estas funciones.

-- Palabras de una búsqueda normalizada, como en los listados de T016. Hasta
-- seis palabras distintas; todas deben aparecer, en cualquier orden.
create function privado.palabras_busqueda(p_texto text)
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(array_agg(distinct w), '{}')
  from (select w from unnest(string_to_array(privado.texto_busqueda(coalesce(p_texto, '')), ' ')) w
        where w <> '' limit 6) x
$$;

create function privado.coincide(p_texto text, p_palabras text[])
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select not exists (select 1 from unnest(p_palabras) w where strpos(p_texto, w) = 0)
$$;

revoke all on function privado.palabras_busqueda(text), privado.coincide(text, text[]) from public, anon;

-- Texto en el que se busca un pago: familia, referencia y recibo (R-000123 o 123).
create function privado.busqueda_pago(p_familia text, p_referencia text, p_recibo bigint)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select privado.texto_busqueda(concat_ws(' ', p_familia, p_referencia,
    case when p_recibo is not null then 'r-' || lpad(p_recibo::text, 6, '0') || ' ' || p_recibo::text end))
$$;

revoke all on function privado.busqueda_pago(text, text, bigint) from public, anon;

-- Órdenes de cada bandeja: la revisión atiende primero lo más antiguo; los
-- validados se recorren por fecha de pago y recibo; los observados y anulados
-- por la última acción.
create index pagos_revision_orden_idx on public.pagos (registrado_en, id) where estado = 'en_revision';
create index pagos_validados_orden_idx on public.pagos (fecha_pago desc, recibo_numero desc, id desc) where estado = 'validado';
create index pagos_observados_orden_idx on public.pagos (registrado_en desc, id desc) where estado = 'observado';
create index pagos_anulados_orden_idx on public.pagos (anulado_en desc, id desc) where estado = 'anulado';
create index movimientos_financieros_orden_idx on public.movimientos_financieros (fecha desc, registrado_en desc, id desc);
create index movimientos_financieros_cuenta_orden_idx on public.movimientos_financieros (cuenta_id, fecha desc, registrado_en desc, id desc);

-- ─── Pagos ─────────────────────────────────────────────────────────────────

create function public.admin_historial_pagos(
  p_estado text,
  p_texto text default null,
  p_familia uuid default null,
  p_medio text default null,
  p_desde date default null,
  p_hasta date default null,
  p_limite integer default 25,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  perform privado.exigir_administrador();
  if p_estado is null or p_estado not in ('en_revision', 'validado', 'observado', 'anulado') then
    raise exception 'Elige el estado de los pagos.' using errcode = 'P0001';
  end if;
  if p_medio is not null and p_medio not in ('transferencia', 'efectivo') then
    raise exception 'Elige un medio de pago válido.' using errcode = 'P0001';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha final es anterior a la inicial.' using errcode = 'P0001';
  end if;

  with filtrados as (
    select p.*, f.nombre as familia
    from public.pagos p
    join public.familias f on f.id = p.familia_id
    where p.estado = p_estado
      and (p_familia is null or p.familia_id = p_familia)
      and (p_medio is null or p.medio = p_medio)
      and (p_desde is null or p.fecha_pago >= p_desde)
      and (p_hasta is null or p.fecha_pago <= p_hasta)
      and (cardinality(v_palabras) = 0 or privado.coincide(privado.busqueda_pago(f.nombre, p.referencia, p.recibo_numero), v_palabras))
  ),
  pagina as (
    select *, row_number() over orden as n from filtrados
    window orden as (order by
      case when p_estado = 'en_revision' then registrado_en end asc,
      case when p_estado = 'validado' then fecha_pago end desc,
      case when p_estado = 'validado' then recibo_numero end desc,
      case when p_estado = 'observado' then registrado_en end desc,
      case when p_estado = 'anulado' then anulado_en end desc,
      case when p_estado = 'en_revision' then id end asc,
      id desc)
    order by n
    limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'importe_centavos', (select coalesce(sum(coalesce(importe_centavos, importe_declarado_centavos)), 0) from filtrados),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'familia_id', g.familia_id, 'familia', g.familia, 'origen', g.origen, 'medio', g.medio,
          'importe_declarado_centavos', g.importe_declarado_centavos, 'importe_centavos', g.importe_centavos,
          'fecha_pago', g.fecha_pago, 'referencia', g.referencia, 'estado', g.estado, 'observacion', g.observacion,
          'nombre_original', g.nombre_original, 'registrado_en', g.registrado_en, 'revisado_en', g.revisado_en,
          'recibo_numero', g.recibo_numero, 'anulado_en', g.anulado_en, 'motivo_anulacion', g.motivo_anulacion,
          'aplicado', privado.aplicado_de_pago(g.id))
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

-- ─── Caja y bancos ─────────────────────────────────────────────────────────

create function public.admin_historial_movimientos(
  p_cuenta uuid default null,
  p_tipo text default null,
  p_estado text default null,
  p_texto text default null,
  p_desde date default null,
  p_hasta date default null,
  p_limite integer default 25,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  perform privado.exigir_administrador();
  if p_tipo is not null and p_tipo not in ('ingreso', 'gasto') then
    raise exception 'Elige ingreso o gasto.' using errcode = 'P0001';
  end if;
  if p_estado is not null and p_estado not in ('vigente', 'revertido', 'reversion', 'reemplazo') then
    raise exception 'Elige un estado válido.' using errcode = 'P0001';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha final es anterior a la inicial.' using errcode = 'P0001';
  end if;

  with base as (
    select m.*, c.nombre as cuenta, p.recibo_numero, f.nombre as familia,
      case
        when m.revierte_id is not null then 'reversion'
        when exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id) then 'revertido'
        when m.reemplaza_id is not null then 'reemplazo'
        else 'vigente'
      end as estado
    from public.movimientos_financieros m
    join public.cuentas_financieras c on c.id = m.cuenta_id
    left join public.pagos p on p.id = m.pago_id
    left join public.familias f on f.id = p.familia_id
    where (p_cuenta is null or m.cuenta_id = p_cuenta)
      and (p_tipo is null or m.tipo = p_tipo)
      and (p_desde is null or m.fecha >= p_desde)
      and (p_hasta is null or m.fecha <= p_hasta)
      and (cardinality(v_palabras) = 0 or privado.coincide(
        privado.texto_busqueda(concat_ws(' ', m.concepto, m.referencia, m.motivo, privado.busqueda_pago(f.nombre, null, p.recibo_numero))),
        v_palabras))
  ),
  filtrados as (
    select * from base where p_estado is null or estado = p_estado
  ),
  pagina as (
    select *, row_number() over (order by fecha desc, registrado_en desc, id desc) as n from filtrados
    order by n limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    -- Efecto neto en las cuentas de lo filtrado: reversiones incluidas, con signo.
    'entradas_centavos', (select coalesce(sum(importe_centavos) filter (where importe_centavos > 0), 0) from filtrados),
    'salidas_centavos', (select coalesce(-sum(importe_centavos) filter (where importe_centavos < 0), 0) from filtrados),
    'neto_centavos', (select coalesce(sum(importe_centavos), 0) from filtrados),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'cuenta_id', g.cuenta_id, 'cuenta', g.cuenta, 'tipo', g.tipo, 'fecha', g.fecha, 'concepto', g.concepto,
          'referencia', g.referencia, 'importe_centavos', g.importe_centavos, 'pago_id', g.pago_id, 'revierte_id', g.revierte_id,
          'reemplaza_id', g.reemplaza_id, 'motivo', g.motivo, 'registrado_en', g.registrado_en, 'estado', g.estado,
          'recibo_numero', g.recibo_numero, 'familia', g.familia)
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

-- Pagos validados sin ingreso vigente en caja o banco, del más reciente al
-- más antiguo (lo que se suele registrar es lo del día). Antes la pantalla los
-- sacaba, todos, del reporte completo.
create function public.admin_pagos_por_registrar(p_limite integer default 25, p_desplazamiento integer default 0)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  perform privado.exigir_administrador();
  with filtrados as (
    select p.id, p.familia_id, f.nombre as familia, p.recibo_numero, p.medio, p.fecha_pago, p.importe_centavos
    from public.pagos p
    join public.familias f on f.id = p.familia_id
    where p.estado = 'validado'
      and coalesce((select sum(m.importe_centavos) from public.movimientos_financieros m where m.pago_id = p.id), 0) = 0
  ),
  pagina as (
    select *, row_number() over (order by fecha_pago desc, recibo_numero desc, id desc) as n from filtrados
    order by n limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'importe_centavos', (select coalesce(sum(importe_centavos), 0) from filtrados),
    'filas', coalesce((select jsonb_agg(to_jsonb(g) - 'n' order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

revoke all on function
  public.admin_historial_pagos(text, text, uuid, text, date, date, integer, integer),
  public.admin_historial_movimientos(uuid, text, text, text, date, date, integer, integer),
  public.admin_pagos_por_registrar(integer, integer)
from public, anon;
grant execute on function
  public.admin_historial_pagos(text, text, uuid, text, date, date, integer, integer),
  public.admin_historial_movimientos(uuid, text, text, text, date, date, integer, integer),
  public.admin_pagos_por_registrar(integer, integer)
to authenticated;
