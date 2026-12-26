-- T020: totales agregados en la base frente al reporte al mismo corte, con más
-- de 1.000 filas, y alcance de cada perfil. Datos ficticios de esta transacción.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Familia Totales (Carrera es su representante) con dos alumnos; Familia
-- Totales Dos comparte el segundo alumno y le paga cargos.
insert into public.familias (id, nombre) values
  ('20220000-0000-4000-8000-0000000000f1', 'Familia Totales'),
  ('20220000-0000-4000-8000-0000000000f2', 'Familia Totales Dos');
insert into public.familia_miembros (familia_id, user_id) values ('20220000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000002');
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select x.id, x.nombre, 'Totales', c.id
from (values ('20220000-0000-4000-8000-0000000000a1'::uuid, 'Uno'), ('20220000-0000-4000-8000-0000000000a2'::uuid, 'Dos')) as x (id, nombre)
cross join public.categorias c where c.nombre = 'Prueba Juvenil';
insert into public.familia_alumnos (familia_id, alumno_id) values
  ('20220000-0000-4000-8000-0000000000f1', '20220000-0000-4000-8000-0000000000a1'),
  ('20220000-0000-4000-8000-0000000000f1', '20220000-0000-4000-8000-0000000000a2'),
  ('20220000-0000-4000-8000-0000000000f2', '20220000-0000-4000-8000-0000000000a2');
insert into public.matriculas (id, alumno_id)
select x.m, x.a from (values
  ('20220000-0000-4000-8000-0000000000e1'::uuid, '20220000-0000-4000-8000-0000000000a1'::uuid),
  ('20220000-0000-4000-8000-0000000000e2'::uuid, '20220000-0000-4000-8000-0000000000a2'::uuid)) as x (m, a);
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('20220000-0000-4000-8000-0000000000b1', 'Plan de totales', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde) values
  ('20220000-0000-4000-8000-0000000000c1', '20220000-0000-4000-8000-0000000000e1', '20220000-0000-4000-8000-0000000000b1', '2023-01-01'),
  ('20220000-0000-4000-8000-0000000000c2', '20220000-0000-4000-8000-0000000000e2', '20220000-0000-4000-8000-0000000000b1', '2023-01-01');

-- 1.100 cargos diarios del primer alumno (algunos anulados), 100 del segundo y uno futuro.
insert into public.cargos (area_id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
  modo, motivo_importe, importe_centavos, emitido_por, clave_operacion, anulado_en, anulado_por, motivo_anulacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000e1', '20220000-0000-4000-8000-0000000000a1', '20220000-0000-4000-8000-0000000000c1',
  '20220000-0000-4000-8000-0000000000b1', 'Plan de totales', d, d, d, 'manual', 'Dato ficticio', 1000 + (i % 7) * 100,
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid(),
  case when i % 250 = 3 then now() end, case when i % 250 = 3 then 'd0000000-0000-4000-8000-000000000001'::uuid end,
  case when i % 250 = 3 then 'Dato ficticio' end
from generate_series(0, 1099) i, lateral (select date '2023-01-01' + i as d) x;
insert into public.cargos (area_id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
  modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000e2'::uuid, '20220000-0000-4000-8000-0000000000a2'::uuid, '20220000-0000-4000-8000-0000000000c2'::uuid,
  '20220000-0000-4000-8000-0000000000b1'::uuid, 'Plan de totales', d, d, d, 'manual', 'Dato ficticio', 2500,
  'd0000000-0000-4000-8000-000000000001'::uuid, gen_random_uuid()
from generate_series(0, 99) i, lateral (select date '2023-01-01' + i as d) x
union all
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000e2', '20220000-0000-4000-8000-0000000000a2', '20220000-0000-4000-8000-0000000000c2',
  '20220000-0000-4000-8000-0000000000b1', 'Plan de totales', privado.hoy() + 15, privado.hoy() + 15, privado.hoy() + 15, 'manual', 'Dato ficticio', 4000,
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid();

-- 1.050 pagos validados de la primera familia y 30 de la segunda; dos en revisión.
insert into public.pagos (area_id, id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, estado,
  registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, ('20220000-0000-4000-8000-' || lpad(to_hex(10000 + j), 12, '0'))::uuid, '20220000-0000-4000-8000-0000000000f1'::uuid, 'administracion',
  'transferencia', 1500, 1500, date '2023-01-01' + j, 'validado', 'd0000000-0000-4000-8000-000000000001'::uuid,
  'd0000000-0000-4000-8000-000000000001'::uuid, now(), 600000000 + j, gen_random_uuid()
from generate_series(0, 1049) j
union all
select '0a000000-0000-4000-8000-000000000001'::uuid, ('20220000-0000-4000-8000-' || lpad(to_hex(20000 + j), 12, '0'))::uuid, '20220000-0000-4000-8000-0000000000f2', 'administracion',
  'transferencia', 2500, 2500, date '2023-01-01' + 200 + j, 'validado', 'd0000000-0000-4000-8000-000000000001',
  'd0000000-0000-4000-8000-000000000001', now(), 600100000 + j, gen_random_uuid()
from generate_series(0, 29) j;
insert into public.pagos (area_id, familia_id, origen, medio, importe_declarado_centavos, fecha_pago, estado, registrado_por, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000f1', 'administracion', 'transferencia', 9900, '2023-01-02', 'en_revision',
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid() from generate_series(1, 2);

-- Cada pago de la primera familia se aplica a su cargo del mismo día; uno de cada
-- diez se corrige y se vuelve a aplicar en parte. La segunda paga cargos del alumno compartido.
create temporary table cargo_dia on commit drop as
select c.id, c.alumno_id, c.periodo_desde, c.importe_centavos, c.anulado_en from public.cargos c
where c.alumno_id in ('20220000-0000-4000-8000-0000000000a1', '20220000-0000-4000-8000-0000000000a2');
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select p.id, c.id, least(1500, c.importe_centavos), 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.pagos p join cargo_dia c on c.alumno_id = '20220000-0000-4000-8000-0000000000a1' and c.periodo_desde = p.fecha_pago and c.anulado_en is null
where p.familia_id = '20220000-0000-4000-8000-0000000000f1' and p.estado = 'validado';
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, creado_por, clave_operacion)
select a.pago_id, a.cargo_id, -a.importe_centavos, a.id, 'Corrección ficticia', 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id
where p.familia_id = '20220000-0000-4000-8000-0000000000f1' and (p.fecha_pago - date '2023-01-01') % 10 = 0;
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select a.pago_id, a.cargo_id, 500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.aplicaciones_pago a where a.corrige_id is not null and a.pago_id in (select id from public.pagos where familia_id = '20220000-0000-4000-8000-0000000000f1');
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select p.id, c.id, 2500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.pagos p join cargo_dia c on c.alumno_id = '20220000-0000-4000-8000-0000000000a2'
  and c.periodo_desde = date '2023-01-01' + 3 * (p.fecha_pago - date '2023-01-01' - 200)
where p.familia_id = '20220000-0000-4000-8000-0000000000f2';

-- Una cuenta con 1.050 ingresos, 60 gastos y reversiones con reemplazo.
insert into public.cuentas_financieras (id, nombre, tipo, area_id) values ('20220000-0000-4000-8000-0000000000d1', 'Banco de totales', 'banco', '0a000000-0000-4000-8000-000000000001');
insert into public.movimientos_financieros (id, cuenta_id, tipo, fecha, concepto, importe_centavos, pago_id, registrado_por, clave_operacion)
select gen_random_uuid(), '20220000-0000-4000-8000-0000000000d1', 'ingreso', p.fecha_pago, 'Pago ficticio', 1500, p.id,
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.pagos p where p.familia_id = '20220000-0000-4000-8000-0000000000f1' and p.estado = 'validado';
insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, registrado_por, clave_operacion)
select '20220000-0000-4000-8000-0000000000d1', 'gasto', date '2023-01-01' + 17 * j, 'Gasto ficticio', -700, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from generate_series(0, 59) j;
insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, pago_id, revierte_id, motivo, registrado_por, clave_operacion)
select m.cuenta_id, 'ingreso', m.fecha + 1, 'Reversión ficticia', -1500, m.pago_id, m.id, 'Corrección ficticia', m.registrado_por, gen_random_uuid()
from public.movimientos_financieros m where m.cuenta_id = '20220000-0000-4000-8000-0000000000d1' and m.pago_id is not null and (m.fecha - date '2023-01-01') % 100 = 5;
insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, pago_id, reemplaza_id, motivo, registrado_por, clave_operacion)
select m.cuenta_id, 'ingreso', m.fecha + 1, 'Reemplazo ficticio', 1500, m.pago_id, m.id, 'Corrección ficticia', m.registrado_por, gen_random_uuid()
from public.movimientos_financieros m
where m.cuenta_id = '20220000-0000-4000-8000-0000000000d1' and m.revierte_id is null and m.pago_id is not null
  and (m.fecha - date '2023-01-01') % 100 = 5 and not exists (select 1 from public.movimientos_financieros r where r.reemplaza_id = m.id);

select ok((select count(*) from public.cargos where alumno_id in ('20220000-0000-4000-8000-0000000000a1', '20220000-0000-4000-8000-0000000000a2')) > 1000,
  'más de 1.000 cargos de prueba');
select ok((select count(*) from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id where p.familia_id = '20220000-0000-4000-8000-0000000000f1') > 1000,
  'más de 1.000 aplicaciones de prueba');
select ok((select count(*) from public.movimientos_financieros where cuenta_id = '20220000-0000-4000-8000-0000000000d1') > 1000,
  'más de 1.000 movimientos de prueba');

-- La carga masiva aún no es visible para autovacuum. Actualizar estadísticas
-- dentro de la transacción evita estimar miles de filas como tablas vacías.
analyze public.cargos;
analyze public.pagos;
analyze public.aplicaciones_pago;
analyze public.movimientos_financieros;

-- Comparación con el reporte, como administración, en cuatro cortes.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
create function pg_temp.diferencias(p_corte date) returns integer language sql as $$
  with r as (select public.admin_reporte_financiero(p_corte) as j),
  t as (select (j -> 'totales') as t from r),
  c as (select * from public.saldo_cargos(p_corte)),
  f as (select * from public.saldos_familias(p_corte)),
  k as (select * from public.saldos_cuentas(p_corte))
  select
    (select (c.cargos <> (t ->> 'cargos')::bigint)::int + (c.aplicado <> (t ->> 'cargos_aplicado')::bigint)::int
      + (c.pendiente <> (t ->> 'cargos_pendiente')::bigint)::int from c, t)
    + (select ((select sum(pagado) from f) <> (t ->> 'pagos_validados')::bigint)::int
      + ((select sum(aplicado) from f) <> (t ->> 'pagos_aplicado')::bigint)::int
      + ((select sum(a_favor) from f) <> (t ->> 'saldo_a_favor')::bigint)::int
      + ((select sum(saldo) from k) <> (t ->> 'saldo_cuentas')::bigint)::int from t)
    + (select count(*)::int from r, jsonb_array_elements(r.j -> 'familias') e
        left join f on f.familia_id = (e ->> 'id')::uuid
        where f.familia_id is null or (f.pagado, f.aplicado, f.a_favor, f.pendiente_alumnos)
          is distinct from ((e ->> 'pagado')::bigint, (e ->> 'aplicado')::bigint, (e ->> 'a_favor')::bigint, (e ->> 'pendiente_alumnos')::bigint))
    + (select count(*)::int from r, jsonb_array_elements(r.j -> 'cuentas') e
        left join k on k.cuenta_id = (e ->> 'id')::uuid
        where k.cuenta_id is null or (k.saldo, k.movimientos) is distinct from ((e ->> 'saldo')::bigint, (e ->> 'movimientos')::bigint))
$$;
grant execute on function pg_temp.diferencias(date) to authenticated;
select is(pg_temp.diferencias('2023-06-30'), 0, 'corte 2023-06-30: cargos, familias y cuentas coinciden con el reporte');
select is(pg_temp.diferencias('2024-12-31'), 0, 'corte 2024-12-31: coinciden');
select is(pg_temp.diferencias('2025-12-31'), 0, 'corte 2025-12-31: coinciden');
select is(pg_temp.diferencias(privado_hoy.d), 0, 'corte de hoy: coinciden')
from (select (now() at time zone 'America/Mexico_City')::date as d) privado_hoy;
select is(
  (select cantidad from public.saldo_cargos()) - (select cantidad from public.saldo_cargos((now() at time zone 'America/Mexico_City')::date)),
  (select count(*) from public.cargos where anulado_en is null and periodo_desde > (now() at time zone 'America/Mexico_City')::date),
  'sin corte también cuentan los cargos emitidos de períodos futuros, como el de esta prueba'
);
select results_eq(
  $$select a_favor, pendiente_alumnos from public.saldos_familias() where familia_id = '20220000-0000-4000-8000-0000000000f2'$$,
  $$values (0::bigint, ((100 * 2500 + 4000) - 30 * 2500)::bigint)$$,
  'la segunda familia aplicó todo y ve la deuda del alumno compartido'
);
select is((select saldo from public.saldos_cuentas() where cuenta_id = '20220000-0000-4000-8000-0000000000d1'),
  (1050 * 1500 - 60 * 700)::bigint, 'la cuenta suma todos sus movimientos, reversiones y reemplazos');
select throws_ok($$select * from public.saldo_cargos('2999-01-01')$$, 'P0001', 'La fecha de corte no puede ser futura.', 'el corte no puede ser futuro');
reset role;

-- Familia Totales (Carrera): solo su cuenta familiar, sin cuentas del club.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.cargos where alumno_id in ('20220000-0000-4000-8000-0000000000a1', '20220000-0000-4000-8000-0000000000a2')),
  1201, 'la familia ve todos los cargos de sus dos alumnos');
select results_eq(
  $$select familia_id from public.saldos_familias() order by familia_id$$,
  $$select f.id from public.familias f where f.id in (select privado.familias_vigentes_del_usuario()) order by f.id$$,
  'la familia solo obtiene sus cuentas familiares'
);
select is_empty($$select 1 from public.saldos_familias() where familia_id = '20220000-0000-4000-8000-0000000000f2'$$,
  'la familia no obtiene el saldo de la otra familia del alumno compartido');
select is_empty('select 1 from public.saldos_cuentas()', 'la familia no obtiene saldos de caja');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
create temporary table admin_familia on commit drop as
select pagado, aplicado, a_favor, pendiente_alumnos from public.saldos_familias() where familia_id = '20220000-0000-4000-8000-0000000000f1';
reset role;
grant select on admin_familia to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select results_eq(
  $$select pagado, aplicado, a_favor, pendiente_alumnos from public.saldos_familias() where familia_id = '20220000-0000-4000-8000-0000000000f1'$$,
  $$select * from admin_familia$$,
  'la familia obtiene los mismos totales que la administración para su cuenta, aunque otra familia pagó cargos del alumno compartido'
);
select is(
  (select pendiente from public.saldo_cargos()),
  (select sum(c.importe_centavos - coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.cargo_id = c.id), 0))
    from public.cargos c where c.anulado_en is null)::bigint,
  'la deuda agregada es la suma completa de las filas que la familia ve, sin límite de 1.000'
);
reset role;

-- Vínculo revocado: el alumno compartido deja de sumar para la familia.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}';
create temporary table antes on commit drop as select pendiente from public.saldo_cargos();
reset role;
grant select on antes to authenticated;
update public.familia_alumnos set revocado_en = now()
where familia_id = '20220000-0000-4000-8000-0000000000f1' and alumno_id = '20220000-0000-4000-8000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(
  (select pendiente from public.saldo_cargos()),
  (select pendiente from antes) - (100 * 2500 + 4000 - 30 * 2500),
  'con el vínculo revocado deja de sumar la deuda del alumno compartido'
);
reset role;

-- Comprobar permisos de las funciones auxiliares con filas reales de la prueba.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
create temporary table ids_ajenos on commit drop as
select (select id from public.pagos where estado = 'validado' limit 1) as pago,
       (select id from public.cargos where anulado_en is null limit 1) as cargo;
grant select on ids_ajenos to authenticated;
reset role;

-- Entrenador y sesión anónima.
set local role authenticated;
set local request.jwt.claims = '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq('select cargos, aplicado, pendiente, cantidad from public.saldo_cargos()', $$values (0::bigint, 0::bigint, 0::bigint, 0::bigint)$$,
  'un entrenador no suma cargos');
select is_empty('select 1 from public.saldos_familias()', 'un entrenador no obtiene familias');
select is_empty('select 1 from public.saldos_cuentas()', 'un entrenador no obtiene cuentas');
select throws_ok($$select * from public.saldo_cargos('2999-01-01')$$,
  'P0001', 'La fecha de corte no puede ser futura.', 'un corte futuro de cargos se rechaza sin filas visibles');
select throws_ok($$select * from public.saldos_familias('2999-01-01')$$,
  'P0001', 'La fecha de corte no puede ser futura.', 'un corte futuro de familias se rechaza sin filas visibles');
select throws_ok($$select * from public.saldos_cuentas('2999-01-01')$$,
  'P0001', 'La fecha de corte no puede ser futura.', 'un corte futuro de caja se rechaza sin filas visibles');
select is(privado.pago_en_corte(pago, null), false, 'un entrenador no consulta la elegibilidad de un pago ajeno') from ids_ajenos;
select is(privado.cargo_en_corte(cargo, null), false, 'un entrenador no consulta la elegibilidad de un cargo ajeno') from ids_ajenos;
reset role;
set local role anon;
select throws_ok('select * from public.saldo_cargos()', '42501', null, 'anon no consulta la deuda');
select throws_ok('select * from public.saldos_familias()', '42501', null, 'anon no consulta saldos familiares');
select throws_ok('select * from public.saldos_cuentas()', '42501', null, 'anon no consulta cuentas');
reset role;

select * from finish();
rollback;
