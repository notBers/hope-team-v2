-- T020 (segunda entrega): totales financieros agregados en la base.
--
-- La API devuelve como máximo 1.000 filas por consulta (max_rows). Los saldos
-- de Pagos (familia) y de Caja y bancos se sumaban en la aplicación a partir de
-- las filas recibidas, así que una cuenta con más filas mostraba un total
-- parcial como si fuera completo. Estas funciones agregan en PostgreSQL.
--
-- Son `security invoker`: cada sesión suma solo las filas que RLS le deja ver
-- (la familia sus cargos, pagos y aplicaciones; la administración todo; el
-- entrenador nada), sin elevar su acceso. Con fecha de corte usan las mismas
-- reglas que admin_reporte_financiero: cargos no anulados cuyo período empezó
-- hasta el corte, pagos validados con fecha de pago hasta el corte, sus
-- aplicaciones netas entre ambos y movimientos de caja hasta el corte. Sin
-- corte, cuentan todo lo emitido y validado.

-- Las aplicaciones visibles para la familia pueden venir de un pago o ir a un
-- cargo que ella no ve (alumno con dos familias). Estas comprobaciones
-- responden solo si la otra mitad entra en el corte, sin devolver sus datos.
create function privado.pago_en_corte(p_pago uuid, p_corte date)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.pagos p
    where p.id = p_pago and (
      (select privado.es_administrador())
      or p.familia_id in (select privado.familias_vigentes_del_usuario())
      or exists (
        select 1 from public.aplicaciones_pago a
        join public.cargos c on c.id = a.cargo_id
        where a.pago_id = p.id and c.alumno_id in (select privado.alumnos_vigentes_del_usuario())
      )
    ) and p.estado = 'validado' and (p_corte is null or p.fecha_pago <= p_corte))
$$;

create function privado.cargo_en_corte(p_cargo uuid, p_corte date)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.cargos c
    where c.id = p_cargo and (
      (select privado.es_administrador())
      or c.alumno_id in (select privado.alumnos_vigentes_del_usuario())
      or exists (
        select 1 from public.aplicaciones_pago a
        join public.pagos p on p.id = a.pago_id
        where a.cargo_id = c.id and p.familia_id in (select privado.familias_vigentes_del_usuario())
      )
    ) and c.anulado_en is null and (p_corte is null or c.periodo_desde <= p_corte))
$$;

revoke all on function privado.pago_en_corte(uuid, date), privado.cargo_en_corte(uuid, date) from public, anon;
grant execute on function privado.pago_en_corte(uuid, date), privado.cargo_en_corte(uuid, date) to authenticated;

-- Definer solo para leer privado.hoy(); no consulta datos.
create function privado.validar_corte(p_corte date)
returns date
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if p_corte > privado.hoy() then
    raise exception 'La fecha de corte no puede ser futura.' using errcode = 'P0001';
  end if;
  return p_corte;
end;
$$;

revoke all on function privado.validar_corte(date) from public, anon;
grant execute on function privado.validar_corte(date) to authenticated;

-- Deuda de los cargos visibles: importe, neto aplicado y pendiente. Cada cargo
-- cuenta una vez aunque el alumno esté en dos familias de la misma cuenta.
create function public.saldo_cargos(p_corte date default null)
returns table (cargos bigint, aplicado bigint, pendiente bigint, cantidad bigint)
language sql stable security invoker
set search_path = ''
as $$
  with corte as (select privado.validar_corte(p_corte) as dia),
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
  from c left join ap on ap.cargo_id = c.id
$$;

-- Por cuenta familiar visible: validado, aplicado, saldo a favor y deuda de
-- sus alumnos con vínculo vigente. Mismas columnas que la hoja de familias
-- del reporte.
create function public.saldos_familias(p_corte date default null)
returns table (familia_id uuid, pagado bigint, aplicado bigint, a_favor bigint, pendiente_alumnos bigint, pagos bigint)
language sql stable security invoker
set search_path = ''
as $$
  with corte as (select privado.validar_corte(p_corte) as dia),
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
  left join deuda d on d.familia_id = f.id
$$;

-- Saldo de cada cuenta de caja o banco al corte. RLS: solo administración.
create function public.saldos_cuentas(p_corte date default null)
returns table (cuenta_id uuid, saldo bigint, movimientos bigint)
language sql stable security invoker
set search_path = ''
as $$
  with corte as (select privado.validar_corte(p_corte) as dia)
  select c.id, coalesce(sum(m.importe_centavos), 0)::bigint, count(m.id)::bigint
  from public.cuentas_financieras c
  cross join corte
  left join public.movimientos_financieros m on m.cuenta_id = c.id and (corte.dia is null or m.fecha <= corte.dia)
  group by c.id
$$;

revoke all on function public.saldo_cargos(date), public.saldos_familias(date), public.saldos_cuentas(date) from public, anon;
grant execute on function public.saldo_cargos(date), public.saldos_familias(date), public.saldos_cuentas(date) to authenticated;
