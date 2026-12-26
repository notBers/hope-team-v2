-- T022, segunda entrega (D032): historiales de lectura de la cuenta familiar y
-- de la ficha del alumno con cursor y «Cargar más».
--
-- Las funciones son security invoker: RLS decide qué cargos y pagos ve quien
-- consulta (la familia, los de sus alumnos y cuentas vigentes; la
-- administración, todos). Filtro, orden y límite se aplican aquí, antes de
-- devolver filas.
--
-- Cursor: «hasta» es la clave (fecha, id) de la última fila que ya se muestra.
-- Se devuelven todas las filas hasta esa clave, inclusive, más p_extra
-- siguientes. Así la URL conserva lo cargado al volver de una ficha y una fila
-- nueva arriba no desplaza ni duplica las de abajo. El total cargado se limita a
-- 300 filas; con más, se pide acotar por año.

create function privado.validar_cursor(p_fecha date, p_id uuid, p_extra integer, p_anio integer)
returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if (p_fecha is null) <> (p_id is null) then
    raise exception 'El punto de la lista no es válido.' using errcode = '22023';
  end if;
  if p_extra is null or p_extra < 1 or p_extra > 100 then
    raise exception 'La cantidad de filas no es válida.' using errcode = '22023';
  end if;
  if p_anio is not null and (p_anio < 2000 or p_anio > 2100) then
    raise exception 'Elige un año válido.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function privado.validar_cursor(date, uuid, integer, integer) from public, anon;
grant execute on function privado.validar_cursor(date, uuid, integer, integer) to authenticated;

-- Cargos con lo aplicado. p_abiertos: true devuelve los que tienen saldo
-- (no anulados y con importe sin cubrir), del más antiguo al más reciente, y
-- false el historial (pagados o anulados), del más reciente al más antiguo.
create function public.historial_cargos(
  p_alumno uuid default null,
  p_abiertos boolean default false,
  p_anio integer default null,
  p_hasta date default null,
  p_hasta_id uuid default null,
  p_extra integer default 20
)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_limite integer;
  v_filas jsonb;
  v_total integer;
  v_anios jsonb;
begin
  perform privado.validar_cursor(p_hasta, p_hasta_id, p_extra, p_anio);
  if p_abiertos is null then
    raise exception 'Elige qué cargos consultar.' using errcode = '22023';
  end if;

  -- Una sola consulta: la función es stable y PostgREST la ejecuta en una
  -- transacción de solo lectura.
  with base as (
    select c.id, c.alumno_id, c.asignacion_id, c.plan_nombre, c.periodo_desde, c.periodo_hasta, c.vence_el,
      c.tarifa_centavos, c.beneficios, c.modo, c.motivo_importe, c.importe_centavos, c.emitido_en,
      c.anulado_en, c.motivo_anulacion, coalesce(a.aplicado, 0)::bigint as aplicado
    from public.cargos c
    left join lateral (
      select sum(ap.importe_centavos) as aplicado from public.aplicaciones_pago ap where ap.cargo_id = c.id
    ) a on true
    where (p_alumno is null or c.alumno_id = p_alumno)
      and (
        (p_abiertos and c.anulado_en is null and c.importe_centavos > coalesce(a.aplicado, 0))
        or (not p_abiertos and (c.anulado_en is not null or c.importe_centavos <= coalesce(a.aplicado, 0)))
      )
  ),
  anios as (
    select coalesce(jsonb_agg(x.anio order by x.anio desc), '[]') as lista
    from (select distinct extract(year from b.periodo_desde)::integer as anio from base b) x
  ),
  sel as (
    select b.*, row_number() over (
      order by case when p_abiertos then b.periodo_desde end asc, case when p_abiertos then b.id end asc,
               b.periodo_desde desc, b.id desc
    ) as n
    from base b
    where p_anio is null or extract(year from b.periodo_desde)::integer = p_anio
  ),
  corte as (
    -- Filas ya mostradas: las que van hasta la clave del cursor, aunque esa
    -- fila haya cambiado de lista (se pagó o se anuló) desde que se cargó.
    select least(
      (select count(*) from sel s where p_hasta is not null and case when p_abiertos
         then (s.periodo_desde, s.id) <= (p_hasta, p_hasta_id)
         else (s.periodo_desde, s.id) >= (p_hasta, p_hasta_id) end)::integer + p_extra,
      300) as limite
  )
  select (select count(*) from sel)::integer, anios.lista, corte.limite,
    coalesce((select jsonb_agg(to_jsonb(s) - 'n' order by s.n) from sel s where s.n <= corte.limite), '[]')
  into v_total, v_anios, v_limite, v_filas
  from anios, corte;

  return jsonb_build_object('total', v_total, 'anios', v_anios, 'filas', v_filas, 'mas', v_total > v_limite, 'tope', v_limite >= 300 and v_total > 300);
end;
$$;

-- Pagos de la cuenta familiar ya resueltos (validados o anulados), del más
-- reciente al más antiguo, con lo aplicado. Los que esperan revisión o
-- corrección se muestran aparte y completos.
create function public.historial_pagos_cuenta(
  p_familia uuid default null,
  p_anio integer default null,
  p_hasta date default null,
  p_hasta_id uuid default null,
  p_extra integer default 20
)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_previas integer := 0;
  v_limite integer;
  v_total integer;
  v_importe bigint;
  v_filas jsonb;
  v_anios jsonb;
begin
  perform privado.validar_cursor(p_hasta, p_hasta_id, p_extra, p_anio);

  select coalesce(jsonb_agg(distinct extract(year from p.fecha_pago)::integer order by extract(year from p.fecha_pago)::integer desc), '[]')
  into v_anios
  from public.pagos p
  where p.estado in ('validado', 'anulado') and (p_familia is null or p.familia_id = p_familia);

  select count(*), coalesce(sum(p.importe_centavos) filter (where p.estado = 'validado'), 0)
  into v_total, v_importe
  from public.pagos p
  where p.estado in ('validado', 'anulado')
    and (p_familia is null or p.familia_id = p_familia)
    and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1));

  if p_hasta is not null then
    select count(*) into v_previas
    from public.pagos p
    where p.estado in ('validado', 'anulado')
      and (p_familia is null or p.familia_id = p_familia)
      and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1))
      and (p.fecha_pago, p.id) >= (p_hasta, p_hasta_id);
  end if;
  v_limite := least(v_previas + p_extra, 300);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id, 'familia_id', p.familia_id, 'familia', f.nombre, 'origen', p.origen, 'medio', p.medio,
      'importe_declarado_centavos', p.importe_declarado_centavos, 'importe_centavos', p.importe_centavos,
      'fecha_pago', p.fecha_pago, 'referencia', p.referencia, 'estado', p.estado, 'observacion', p.observacion,
      'nombre_original', p.nombre_original, 'registrado_en', p.registrado_en, 'revisado_en', p.revisado_en,
      'recibo_numero', p.recibo_numero, 'anulado_en', p.anulado_en, 'motivo_anulacion', p.motivo_anulacion,
      'aplicado', coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.pago_id = p.id), 0)
    ) order by p.fecha_pago desc, p.id desc), '[]')
  into v_filas
  from (
    select p.* from public.pagos p
    where p.estado in ('validado', 'anulado')
      and (p_familia is null or p.familia_id = p_familia)
      and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1))
    order by p.fecha_pago desc, p.id desc
    limit v_limite
  ) p
  left join public.familias f on f.id = p.familia_id;

  return jsonb_build_object(
    'total', v_total, 'importe_validado_centavos', v_importe, 'anios', v_anios, 'filas', v_filas,
    'mas', v_total > v_limite, 'tope', v_limite >= 300 and v_total > 300
  );
end;
$$;

create index pagos_familia_resueltos_idx on public.pagos (familia_id, fecha_pago desc, id desc) where estado in ('validado', 'anulado');

revoke all on function public.historial_cargos(uuid, boolean, integer, date, uuid, integer) from public, anon;
revoke all on function public.historial_pagos_cuenta(uuid, integer, date, uuid, integer) from public, anon;
grant execute on function public.historial_cargos(uuid, boolean, integer, date, uuid, integer) to authenticated;
grant execute on function public.historial_pagos_cuenta(uuid, integer, date, uuid, integer) to authenticated;
