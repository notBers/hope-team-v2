-- Incluye el origen y el pedido sin quitar el cursor ni los controles RLS.
drop function public.historial_cargos(uuid, boolean, integer, date, uuid, integer);

create function public.historial_cargos(
  p_alumno uuid default null,
  p_abiertos boolean default false,
  p_anio integer default null,
  p_hasta date default null,
  p_hasta_id uuid default null,
  p_extra integer default 20,
  p_tienda_familia uuid default null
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
    select c.id, c.origen, c.familia_id, c.pedido_id, c.alumno_id, c.asignacion_id, c.plan_nombre, c.periodo_desde, c.periodo_hasta, c.vence_el,
      c.tarifa_centavos, c.beneficios, c.modo, c.motivo_importe, c.importe_centavos, c.emitido_en,
      c.anulado_en, c.motivo_anulacion, coalesce(a.aplicado, 0)::bigint as aplicado
    from public.cargos c
    left join lateral (
      select sum(ap.importe_centavos) as aplicado from public.aplicaciones_pago ap where ap.cargo_id = c.id
    ) a on true
    where (p_alumno is null or c.alumno_id = p_alumno)
      and (p_tienda_familia is null or (c.origen = 'tienda' and c.familia_id = p_tienda_familia))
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

revoke all on function public.historial_cargos(uuid, boolean, integer, date, uuid, integer, uuid) from public, anon;
grant execute on function public.historial_cargos(uuid, boolean, integer, date, uuid, integer, uuid) to authenticated;
