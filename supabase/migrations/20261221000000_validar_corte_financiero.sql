-- Valida la fecha antes de consultar filas. Con RLS puede no haber filas
-- visibles y el planificador puede omitir expresiones de la consulta.

create or replace function public.saldo_cargos(p_corte date default null)
returns table (cargos bigint, aplicado bigint, pendiente bigint, cantidad bigint)
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_corte date := privado.validar_corte(p_corte);
begin
  return query
    with corte as (select v_corte as dia),
    c as (
      select c.id, c.importe_centavos
      from public.cargos c, corte
      where c.anulado_en is null and (corte.dia is null or c.periodo_desde <= corte.dia)
    ),
    ap as (
      select a.cargo_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.cargo_id in (select id from c) and privado.pago_en_corte(a.pago_id, corte.dia)
      group by a.cargo_id
    )
    select coalesce(sum(c.importe_centavos), 0)::bigint,
      coalesce(sum(ap.aplicado), 0)::bigint,
      coalesce(sum(c.importe_centavos - coalesce(ap.aplicado, 0)), 0)::bigint,
      count(c.id)::bigint
    from c left join ap on ap.cargo_id = c.id;
end;
$$;

create or replace function public.saldos_familias(p_corte date default null)
returns table (familia_id uuid, pagado bigint, aplicado bigint, a_favor bigint, pendiente_alumnos bigint, pagos bigint)
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_corte date := privado.validar_corte(p_corte);
begin
  return query
    with corte as (select v_corte as dia),
    p as (
      select p.id, p.familia_id, p.importe_centavos
      from public.pagos p, corte
      where p.estado = 'validado' and (corte.dia is null or p.fecha_pago <= corte.dia)
    ),
    ap_pago as (
      select a.pago_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.pago_id in (select id from p) and privado.cargo_en_corte(a.cargo_id, corte.dia)
      group by a.pago_id
    ),
    c as (
      select c.id, c.alumno_id, c.importe_centavos
      from public.cargos c, corte
      where c.anulado_en is null and (corte.dia is null or c.periodo_desde <= corte.dia)
    ),
    ap_cargo as (
      select a.cargo_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.cargo_id in (select id from c) and privado.pago_en_corte(a.pago_id, corte.dia)
      group by a.cargo_id
    ),
    deuda as (
      select fa.familia_id, sum(c.importe_centavos - coalesce(ap.aplicado, 0)) as pendiente
      from public.familia_alumnos fa
      join c on c.alumno_id = fa.alumno_id
      left join ap_cargo ap on ap.cargo_id = c.id
      where public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
      group by fa.familia_id
    ),
    pagos_familia as (
      select p.familia_id, sum(p.importe_centavos) as pagado, sum(coalesce(ap.aplicado, 0)) as aplicado, count(*) as pagos
      from p left join ap_pago ap on ap.pago_id = p.id
      group by p.familia_id
    )
    select f.id,
      coalesce(pf.pagado, 0)::bigint,
      coalesce(pf.aplicado, 0)::bigint,
      coalesce(pf.pagado - pf.aplicado, 0)::bigint,
      coalesce(d.pendiente, 0)::bigint,
      coalesce(pf.pagos, 0)::bigint
    from public.familias f
    left join pagos_familia pf on pf.familia_id = f.id
    left join deuda d on d.familia_id = f.id;
end;
$$;

create or replace function public.saldos_cuentas(p_corte date default null)
returns table (cuenta_id uuid, saldo bigint, movimientos bigint)
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_corte date := privado.validar_corte(p_corte);
begin
  return query
    with corte as (select v_corte as dia)
    select c.id, coalesce(sum(m.importe_centavos), 0)::bigint, count(m.id)::bigint
    from public.cuentas_financieras c
    cross join corte
    left join public.movimientos_financieros m on m.cuenta_id = c.id and (corte.dia is null or m.fecha <= corte.dia)
    group by c.id;
end;
$$;
