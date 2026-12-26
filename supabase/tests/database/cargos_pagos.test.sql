-- T006: cargos, comprobantes y aplicación de pagos con identidades sintéticas
-- de supabase/seed.sql. Todo se deshace al final.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(92);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.id(p_nombre text) returns uuid language sql stable as $$
  select current_setting('prueba.' || p_nombre)::uuid
$$;
create function pg_temp.guardar(p_nombre text, p_valor text) returns text language sql as $$
  select set_config('prueba.' || p_nombre, p_valor, true)
$$;
grant execute on function pg_temp.como(text), pg_temp.id(text), pg_temp.guardar(text, text) to anon, authenticated, service_role;

-- Saldo disponible de un pago y pendiente de un cargo, con la sesión actual.
create function pg_temp.disponible(p_pago uuid) returns integer language sql stable as $$
  select p.importe_centavos - coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.pago_id = p.id), 0)::integer
  from public.pagos p where p.id = p_pago
$$;
create function pg_temp.pendiente(p_cargo uuid) returns integer language sql stable as $$
  select c.importe_centavos - coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.cargo_id = c.id), 0)::integer
  from public.cargos c where c.id = p_cargo
$$;
grant execute on function pg_temp.disponible(uuid), pg_temp.pendiente(uuid) to authenticated;

-- ─── Datos de la prueba ────────────────────────────────────────────────────
-- Plan mensual con tarifa de MXN 60 desde enero y MXN 65 desde el 15 de marzo.
-- Mateo (familia Andrade) y Tomás (familia Benítez) lo tienen desde enero.
insert into public.planes (id, nombre, tipo, periodicidad, area_id)
values ('96000000-0000-4000-8000-0000000000b1', 'Plan de prueba T006', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values
  ('96000000-0000-4000-8000-0000000000b1', 6000, '2026-01-01'),
  ('96000000-0000-4000-8000-0000000000b1', 6500, '2026-03-15');
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde, vigente_hasta) values
  ('96000000-0000-4000-8000-0000000000c1', 'f0000000-0000-4000-8000-000000000001', '96000000-0000-4000-8000-0000000000b1', '2026-01-01', null),
  ('96000000-0000-4000-8000-0000000000c2', 'f0000000-0000-4000-8000-000000000003', '96000000-0000-4000-8000-0000000000b1', '2026-01-01', null);
-- Bus de Tomás solo en enero; su frecuencia no está confirmada.
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde, vigente_hasta)
select '96000000-0000-4000-8000-0000000000c3', 'f0000000-0000-4000-8000-000000000003', id, '2026-01-01', '2026-01-31'
from public.planes where nombre = 'Transporte';
-- Beneficios de Mateo: beca de febrero; dos beneficios en mayo; uno que cubre
-- solo parte de junio.
insert into public.beneficios (id, asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, importe_centavos, motivo, vigente_desde, vigente_hasta)
select b.id, '96000000-0000-4000-8000-0000000000c1', 'f0000000-0000-4000-8000-000000000001', '96000000-0000-4000-8000-0000000000b1',
  b.tipo, b.modalidad, b.porcentaje, b.importe, 'Prueba', b.desde, b.hasta
from (values
  ('96000000-0000-4000-8000-0000000000d1'::uuid, 'beca', 'porcentaje', 50::smallint, null::integer, '2026-02-01'::date, '2026-02-28'::date),
  ('96000000-0000-4000-8000-0000000000d2'::uuid, 'acuerdo', 'precio', null, 4000, '2026-05-01', '2026-05-31'),
  ('96000000-0000-4000-8000-0000000000d3'::uuid, 'hermanos', 'porcentaje', 10, null, '2026-05-01', '2026-05-31'),
  ('96000000-0000-4000-8000-0000000000d4'::uuid, 'excepcion', 'descuento', null, 500, '2026-06-10', '2026-06-30')
) as b (id, tipo, modalidad, porcentaje, importe, desde, hasta);

-- ─── Emisión de cargos ─────────────────────────────────────────────────────

set local role anon;
select throws_ok('select * from public.cargos', '42501', null, 'anon no lee cargos');
select throws_ok('select * from public.pagos', '42501', null, 'anon no lee pagos');
select throws_ok('select * from public.familia_planes()', '42501', null, 'anon no consulta planes');
reset role;

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, gen_random_uuid())$$,
  '42501', null, 'una familia no emite cargos');
reset role;

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('cargo_ene', public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null,
  '96000000-0000-4000-8000-0000000000f1')::text);
select results_eq(
  $$select modo, tarifa_centavos, importe_centavos, plan_nombre, alumno_id from public.cargos where id = pg_temp.id('cargo_ene')$$,
  $$values ('calculado'::text, 6000, 6000, 'Plan de prueba T006'::text, 'a0000000-0000-4000-8000-0000000000a1'::uuid)$$,
  'enero sin beneficios: cargo de MXN 60 con la tarifa copiada'
);
select is(
  public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '96000000-0000-4000-8000-0000000000f1'),
  pg_temp.id('cargo_ene'),
  'repetir la emisión con la misma clave devuelve el mismo cargo'
);
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-06', null, null, '96000000-0000-4000-8000-0000000000f1')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave no cambia el vencimiento');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-08-01', '2026-08-31', '2026-08-05', null, null, '96000000-0000-4000-8000-0000000000f1')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave no sirve para otro período');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, gen_random_uuid())$$,
  'P0001', 'Este plan ya tiene un cargo en ese período.', 'otra clave no duplica el cargo del mismo período');

select pg_temp.guardar('cargo_feb', public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-02-01', '2026-02-28', '2026-02-05', null, null, gen_random_uuid())::text);
select results_eq(
  $$select importe_centavos, beneficios -> 0 ->> 'tipo', (beneficios -> 0 ->> 'porcentaje')::int from public.cargos where id = pg_temp.id('cargo_feb')$$,
  $$values (3000, 'beca'::text, 50)$$,
  'la beca que termina el último día del mes se aplica completa: MXN 30'
);
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-03-01', '2026-03-31', '2026-03-05', null, null, gen_random_uuid())$$,
  'P0001', 'La tarifa cambia dentro del período y el prorrateo no está confirmado. Indica el importe y el motivo.',
  'un cambio de tarifa a mitad de mes pide una decisión');
select pg_temp.guardar('cargo_abr', public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-04-01', '2026-04-30', '2026-04-05', null, null, gen_random_uuid())::text);
select is((select importe_centavos from public.cargos where id = pg_temp.id('cargo_abr')), 6500, 'abril usa la tarifa nueva: MXN 65');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-05-01', '2026-05-31', '2026-05-05', null, null, gen_random_uuid())$$,
  'P0001', 'Hay 2 beneficios en el período y la acumulación no está confirmada. Indica el importe y el motivo.',
  'dos beneficios a la vez piden una decisión');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-05-01', '2026-05-31', '2026-05-05', 4500, ' ', gen_random_uuid())$$,
  'P0001', 'Escribe el motivo del importe.', 'un importe indicado exige motivo');
select pg_temp.guardar('cargo_may', public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-05-01', '2026-05-31', '2026-05-05', 4500,
  'Acuerdo y hermanos revisados con la familia', gen_random_uuid())::text);
select results_eq(
  $$select modo, importe_centavos, tarifa_centavos, jsonb_array_length(beneficios), motivo_importe from public.cargos where id = pg_temp.id('cargo_may')$$,
  $$values ('manual'::text, 4500, 6500, 2, 'Acuerdo y hermanos revisados con la familia'::text)$$,
  'el importe indicado conserva tarifa y beneficios de referencia'
);
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-06-01', '2026-06-30', '2026-06-05', null, null, gen_random_uuid())$$,
  'P0001', 'El beneficio no cubre todo el período y el prorrateo no está confirmado. Indica el importe y el motivo.',
  'un beneficio que cubre parte del mes pide una decisión');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-07-10', '2026-07-31', '2026-07-10', null, null, gen_random_uuid())$$,
  'P0001', 'Un plan mensual se calcula por mes completo y el prorrateo no está confirmado. Indica el importe y el motivo.',
  'medio mes de un plan mensual pide una decisión');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c3', '2026-01-01', '2026-01-31', '2026-01-05', null, null, gen_random_uuid())$$,
  'P0001', 'La frecuencia de este plan no está confirmada. Indica el importe y el motivo.',
  'el bus sin frecuencia confirmada pide una decisión');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c3', '2026-02-01', '2026-02-28', '2026-02-05', null, null, gen_random_uuid())$$,
  'P0001', 'El alumno no tiene este plan durante todo el período y el prorrateo no está confirmado. Indica el importe y el motivo.',
  'un período fuera del plan pide una decisión');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-09-01', '2026-09-30', '2026-08-31', null, null, gen_random_uuid())$$,
  'P0001', 'El vencimiento debe ser el primer día del período o posterior.', 'el vencimiento no es anterior al período');
select throws_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-09-01', '2026-09-30', '2026-09-05', null, null, null)$$,
  'P0001', 'Falta la clave de operación. Recarga la página y vuelve a intentarlo.', 'sin clave de operación no se emite');
select pg_temp.guardar('cargo_tomas', public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c2', '2026-01-01', '2026-01-31', '2026-01-05', null, null, gen_random_uuid())::text);
reset role;

-- Cambios posteriores de catálogo, beneficios y categoría no alteran lo emitido.
update public.planes set nombre = 'Plan renombrado T006' where id = '96000000-0000-4000-8000-0000000000b1';
insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('96000000-0000-4000-8000-0000000000b1', 9900, '2026-02-01');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select public.admin_anular_beneficio('96000000-0000-4000-8000-0000000000d1', 'Prueba de historial');
select public.admin_corregir_alumno('a0000000-0000-4000-8000-0000000000a1', 'Mateo', 'Andrade', 'e0000000-0000-4000-8000-000000000003');
select results_eq(
  $$select plan_nombre, tarifa_centavos, importe_centavos, beneficios -> 0 ->> 'tipo' from public.cargos where id = pg_temp.id('cargo_feb')$$,
  $$values ('Plan de prueba T006'::text, 6000, 3000, 'beca'::text)$$,
  'el cargo emitido conserva plan, tarifa, beneficio e importe'
);
reset role;

-- ─── Lo que ve cada familia ────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select results_eq(
  $$select alumno_id, count(*)::int from public.cargos group by alumno_id$$,
  $$values ('a0000000-0000-4000-8000-0000000000a1'::uuid, 4)$$,
  'Andrade ve solo los cuatro cargos de Mateo'
);
select ok(
  (select bool_and(alumno_id in ('a0000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-0000000000a2')) from public.familia_planes()),
  'Andrade ve solo los planes de sus alumnos'
);
select ok(
  exists (select 1 from public.familia_planes() where plan = 'Plan renombrado T006' and tarifa_centavos is not null),
  'Andrade ve el plan de Mateo con su tarifa de hoy'
);
select is_empty('select 1 from public.matricula_planes', 'los acuerdos internos siguen sin exponerse a la familia');
reset role;

set local role authenticated;
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select results_eq(
  $$select id from public.cargos$$,
  $$select pg_temp.id('cargo_tomas')$$,
  'Benítez ve solo el cargo de Tomás'
);
select is_empty($$select 1 from public.familia_planes() where alumno_id <> 'b0000000-0000-4000-8000-0000000000a1'$$, 'Benítez no ve planes ajenos');
reset role;

set local role authenticated;
select pg_temp.como('c0000000-0000-4000-8000-000000000002');
select is_empty('select 1 from public.cargos', 'una familia sin alumnos no ve cargos');
select is_empty('select 1 from public.familia_planes()', 'una familia sin alumnos no ve planes');
reset role;

-- ─── Pago, aplicación, crédito y corrección ────────────────────────────────

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('pago1', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 10000, '2026-02-02', 'transferencia', 'TRX-100',
  '96000000-0000-4000-8000-0000000000e1')::text);
select pg_temp.guardar('recibo1', (select recibo_numero::text from public.pagos where id = pg_temp.id('pago1')));
select is(
  public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 10000, '2026-02-02', 'transferencia', 'TRX-100', '96000000-0000-4000-8000-0000000000e1'),
  pg_temp.id('pago1'),
  'repetir el registro con la misma clave devuelve el mismo pago'
);
select results_eq(
  $$select count(*)::int, max(recibo_numero) from public.pagos where clave_operacion = '96000000-0000-4000-8000-0000000000e1'$$,
  $$select 1, current_setting('prueba.recibo1')::int$$,
  'el reintento no registra otro pago ni consume otro recibo'
);
select throws_ok($$select public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 9000, '2026-02-02', 'transferencia', null, '96000000-0000-4000-8000-0000000000e1')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave no registra otro importe');

select throws_ok($$select public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 10000, '2026-02-01', 'transferencia', 'TRX-100', '96000000-0000-4000-8000-0000000000e1')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave no acepta otra fecha de pago');
select throws_ok($$select public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 10000, '2026-02-02', 'efectivo', 'TRX-100', '96000000-0000-4000-8000-0000000000e1')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave no acepta otro medio de pago');
select throws_ok($$select public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 10000, '2026-02-02', 'transferencia', 'TRX-NUEVA', '96000000-0000-4000-8000-0000000000e1')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave no acepta otra referencia de pago');

-- Abono de MXN 100 aplicado a un cargo de MXN 60: quedan $40 a favor.
select pg_temp.guardar('apl_ene', public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_ene'), 6000, '96000000-0000-4000-8000-0000000000a9')::text);
select is(pg_temp.disponible(pg_temp.id('pago1')), 4000, 'un abono de MXN 100 aplicado a un cargo de MXN 60 deja MXN 40 disponibles');
select is(pg_temp.pendiente(pg_temp.id('cargo_ene')), 0, 'el cargo de enero queda pagado');
select is(
  public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_ene'), 6000, '96000000-0000-4000-8000-0000000000a9'),
  pg_temp.id('apl_ene'),
  'repetir la aplicación con la misma clave no la duplica'
);
select is((select count(*)::int from public.aplicaciones_pago where pago_id = pg_temp.id('pago1')), 1, 'sigue habiendo una sola aplicación');
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_tomas'), 1000, gen_random_uuid())$$,
  'P0001', 'El cargo es de un alumno que no está vinculado a la familia que pagó.', 'no se aplica a un alumno de otra familia');
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_feb'), 3500, gen_random_uuid())$$,
  'P0001', 'El cargo solo tiene $30.00 pendientes.', 'no se aplica más de lo pendiente');
select lives_ok($$select public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_feb'), 3000, gen_random_uuid())$$, 'el crédito se aplica a febrero');
select is(pg_temp.disponible(pg_temp.id('pago1')), 1000, 'quedan $10 a favor');
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_abr'), 2000, gen_random_uuid())$$,
  'P0001', 'El pago solo tiene $10.00 disponibles.', 'no se aplica más de lo disponible');
select lives_ok($$select public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_abr'), 1000, gen_random_uuid())$$, 'pago parcial de abril');
select is(pg_temp.pendiente(pg_temp.id('cargo_abr')), 5500, 'abril queda con MXN 55 pendientes');

-- Corrección: movimiento compensatorio y reasignación del mismo dinero.
select throws_ok($$select public.admin_corregir_aplicacion(pg_temp.id('apl_ene'), ' ', gen_random_uuid())$$,
  'P0001', 'Escribe el motivo.', 'la corrección exige motivo');
select pg_temp.guardar('corr_ene', public.admin_corregir_aplicacion(pg_temp.id('apl_ene'), 'Correspondía a abril', '96000000-0000-4000-8000-0000000000a8')::text);
select results_eq(
  $$select importe_centavos, corrige_id, motivo from public.aplicaciones_pago where cargo_id = pg_temp.id('cargo_ene') order by creado_en, importe_centavos desc$$,
  $$values (6000, null::uuid, null::text), (-6000, pg_temp.id('apl_ene'), 'Correspondía a abril'::text)$$,
  'la corrección conserva la aplicación original y su compensación'
);
select is(pg_temp.pendiente(pg_temp.id('cargo_ene')), 6000, 'enero vuelve a quedar pendiente');
select is(pg_temp.disponible(pg_temp.id('pago1')), 6000, 'el importe corregido vuelve a estar disponible');
select is(
  public.admin_corregir_aplicacion(pg_temp.id('apl_ene'), 'Correspondía a abril', '96000000-0000-4000-8000-0000000000a8'),
  pg_temp.id('corr_ene'),
  'repetir la corrección con la misma clave no la duplica'
);
select throws_ok($$select public.admin_corregir_aplicacion(pg_temp.id('apl_ene'), 'Otro motivo', '96000000-0000-4000-8000-0000000000a8')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave no cambia el motivo de la corrección');
select throws_ok($$select public.admin_corregir_aplicacion(pg_temp.id('apl_ene'), 'Otra vez', gen_random_uuid())$$,
  'P0001', 'Esta aplicación ya fue corregida.', 'una aplicación se corrige una sola vez');
select throws_ok($$select public.admin_corregir_aplicacion(pg_temp.id('corr_ene'), 'Deshacer', gen_random_uuid())$$,
  'P0001', 'Una corrección no se corrige. Aplica el pago de nuevo si hace falta.', 'una corrección no se corrige');
select lives_ok($$select public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_abr'), 5500, gen_random_uuid())$$, 'el importe se reasigna a abril');
select results_eq(
  $$select pg_temp.disponible(pg_temp.id('pago1')), pg_temp.pendiente(pg_temp.id('cargo_abr')), (select sum(importe_centavos)::int from public.aplicaciones_pago where pago_id = pg_temp.id('pago1'))$$,
  $$values (500, 0, 9500)$$,
  'el mismo dinero queda reasignado sin crear otro ingreso'
);

-- Anulación de cargos.
select throws_ok($$select public.admin_anular_cargo(pg_temp.id('cargo_feb'), 'Error')$$,
  'P0001', 'El cargo tiene pagos aplicados. Corrige esas aplicaciones antes de anularlo.', 'no se anula un cargo con pagos aplicados');
select lives_ok($$select public.admin_anular_cargo(pg_temp.id('cargo_tomas'), 'Emitido por error')$$, 'se anula un cargo sin pagos');
select results_eq(
  $$select motivo_anulacion from public.cargos where id = pg_temp.id('cargo_tomas')$$,
  $$values ('Emitido por error'::text)$$,
  'el cargo anulado se conserva con su motivo'
);
select lives_ok($$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c2', '2026-01-01', '2026-01-31', '2026-01-05', null, null, gen_random_uuid())$$,
  'tras anular se puede emitir de nuevo el período');
reset role;

-- Los movimientos no se editan ni se borran, ni siquiera con privilegios.
select throws_ok($$update public.aplicaciones_pago set importe_centavos = 1 where id = pg_temp.id('apl_ene')$$,
  'P0001', 'Los movimientos de pago no se modifican ni se borran. Registra una corrección.', 'una aplicación no se edita');
select throws_ok($$delete from public.aplicaciones_pago where id = pg_temp.id('corr_ene')$$,
  'P0001', 'Los movimientos de pago no se modifican ni se borran. Registra una corrección.', 'una corrección no se borra');
select throws_ok($$delete from public.pagos where id = pg_temp.id('pago1')$$,
  'P0001', 'Los movimientos de pago no se modifican ni se borran. Registra una corrección.', 'un pago no se borra');

-- ─── Comprobante de la familia ─────────────────────────────────────────────

select pg_temp.guardar('ruta', 'a0000000-0000-4000-8000-0000000000f1/' || gen_random_uuid() || '.pdf');
select pg_temp.guardar('ruta_ajena', 'b0000000-0000-4000-8000-0000000000f1/' || gen_random_uuid() || '.pdf');
insert into storage.objects (bucket_id, name, metadata) values
  ('comprobantes-pagos', current_setting('prueba.ruta'), '{"mimetype":"application/pdf","size":2048}'),
  ('comprobantes-pagos', current_setting('prueba.ruta_ajena'), '{"mimetype":"application/pdf","size":2048}');

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select ok(public.familia_puede_enviar_pago('a0000000-0000-4000-8000-0000000000f1'), 'Andrade puede enviar pagos de su familia');
select ok(not public.familia_puede_enviar_pago('b0000000-0000-4000-8000-0000000000f1'), 'Andrade no puede enviar pagos de Benítez');
select throws_ok($$select * from public.familia_registrar_comprobante(auth.uid(), 'a0000000-0000-4000-8000-0000000000f1', current_setting('prueba.ruta'), 'x.pdf', 100, '2026-02-01', null, gen_random_uuid(), repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'una sesión no registra comprobantes sin pasar por el servidor');
reset role;

set local role service_role;
select pg_temp.guardar('pago2', (select pago_id::text from public.familia_registrar_comprobante('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1',
  current_setting('prueba.ruta'), 'transferencia.pdf', 10000, '2026-02-01', 'TRX-200', '96000000-0000-4000-8000-0000000000e2', repeat('a', 64), '0a000000-0000-4000-8000-000000000001')));
select results_eq(
  $$select pago_id, nuevo from public.familia_registrar_comprobante('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1',
    current_setting('prueba.ruta'), 'transferencia.pdf', 10000, '2026-02-01', 'TRX-200', '96000000-0000-4000-8000-0000000000e2', repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$$,
  $$select pg_temp.id('pago2'), false$$,
  'reenviar el mismo comprobante devuelve el pago ya registrado'
);
select throws_ok($$select * from public.familia_registrar_comprobante('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1',
    current_setting('prueba.ruta'), 'transferencia.pdf', 10000, '2026-02-01', 'TRX-201', '96000000-0000-4000-8000-0000000000e2', repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'el reenvío del comprobante no cambia sus datos');
select throws_ok($$select * from public.familia_registrar_comprobante('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1',
    current_setting('prueba.ruta'), 'transferencia.pdf', 10000, '2026-02-01', 'TRX-200', '96000000-0000-4000-8000-0000000000e2', repeat('b', 64), '0a000000-0000-4000-8000-000000000001')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'mismo nombre y clave no aceptan otro archivo');
select throws_ok($$select * from public.familia_registrar_comprobante('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1',
    current_setting('prueba.ruta_ajena'), 'x.pdf', 100, '2026-02-01', null, gen_random_uuid(), repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$$,
  '42501', 'No puedes enviar pagos para esa familia.', 'Benítez no envía pagos a nombre de Andrade');
select throws_ok($$select * from public.familia_registrar_comprobante('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1',
    current_setting('prueba.ruta_ajena'), 'x.pdf', 100, '2026-02-01', null, gen_random_uuid(), repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$$,
  'P0001', 'El archivo no corresponde a esa familia.', 'un comprobante debe estar en la carpeta de la familia');
select throws_ok($$select * from public.familia_registrar_comprobante('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1',
    current_setting('prueba.ruta'), 'x.pdf', 100, (now() at time zone 'America/Mexico_City')::date + 1, null, gen_random_uuid(), repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$$,
  'P0001', 'La fecha del pago no puede ser futura.', 'la fecha del pago no es futura');
reset role;

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select results_eq(
  $$select estado, importe_declarado_centavos, importe_centavos from public.pagos where id = pg_temp.id('pago2')$$,
  $$values ('en_revision'::text, 10000, null::integer)$$,
  'subir el comprobante no es pagar: queda en revisión'
);
select is((select count(*)::int from public.aplicaciones_pago), 5, 'Andrade ve las cinco aplicaciones de su pago');
select is_empty($$select 1 from storage.objects where bucket_id = 'comprobantes-pagos'$$, 'la familia no lee comprobantes directamente en Storage');
select throws_ok($$select public.admin_validar_pago(pg_temp.id('pago2'), 10000)$$, '42501', null, 'una familia no valida pagos');
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('pago1'), pg_temp.id('cargo_may'), 500, gen_random_uuid())$$, '42501', null, 'una familia no aplica pagos');
reset role;

set local role authenticated;
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is_empty('select 1 from public.pagos', 'Benítez no ve pagos de Andrade');
select is_empty('select 1 from public.aplicaciones_pago', 'Benítez no ve aplicaciones de Andrade');
select is_empty($$select 1 from storage.objects where bucket_id = 'comprobantes-pagos'$$, 'Benítez no ve comprobantes');
reset role;

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('pago2'), pg_temp.id('cargo_may'), 500, gen_random_uuid())$$,
  'P0001', 'Valida el pago antes de aplicarlo.', 'un comprobante en revisión no se aplica');
select is(public.admin_validar_pago(pg_temp.id('pago2'), 9500), current_setting('prueba.recibo1')::int + 1, 'validar emite el recibo siguiente');
select is(public.admin_validar_pago(pg_temp.id('pago2'), 9500), current_setting('prueba.recibo1')::int + 1, 'repetir la validación devuelve el mismo recibo');
select throws_ok($$select public.admin_validar_pago(pg_temp.id('pago2'), 10000)$$,
  'P0001', 'El pago ya fue validado por otro importe. Recarga la página.', 'no se valida dos veces por importes distintos');
select throws_ok($$select public.admin_observar_pago(pg_temp.id('pago2'), 'Ilegible')$$,
  'P0001', 'El pago ya fue revisado. Recarga la página.', 'un pago validado no se observa');
select is(pg_temp.disponible(pg_temp.id('pago2')), 9500, 'el pago validado queda disponible por lo recibido');
select results_eq(
  $$select accion, count(*)::int from public.registro_cambios
    where alumno_id = 'a0000000-0000-4000-8000-0000000000a1' and accion in ('emitir_cargo', 'aplicar_pago', 'corregir_aplicacion')
    group by accion order by accion$$,
  $$values ('aplicar_pago'::text, 4), ('corregir_aplicacion'::text, 1), ('emitir_cargo'::text, 4)$$,
  'cada operación queda en el registro de cambios del alumno'
);
reset role;

-- Una asignación reemplazada conserva sus cargos hasta que se anulen.
insert into public.planes (id, nombre, tipo, periodicidad, area_id)
values ('96000000-0000-4000-8000-0000000000b2', 'Inscripción T006', 'servicio', 'unica', '0a000000-0000-4000-8000-000000000001');
insert into public.tarifas (plan_id, importe_centavos, vigente_desde)
values ('96000000-0000-4000-8000-0000000000b2', 6000, '2026-01-01');

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('cargo_tomas_vigente', (select id::text from public.cargos
  where asignacion_id = '96000000-0000-4000-8000-0000000000c2' and anulado_en is null));
select public.admin_anular_plan('96000000-0000-4000-8000-0000000000c2', 'Reemplazo de la asignación');
select pg_temp.guardar('asignacion_nueva', public.admin_asignar_plan('b0000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000b1', '2026-01-01')::text);
select throws_ok($$select public.admin_emitir_cargo(pg_temp.id('asignacion_nueva'), '2026-01-31', '2026-02-15', '2026-01-31', 6000, 'Importe acordado', gen_random_uuid())$$,
  'P0001', 'Este plan ya tiene un cargo en ese período.', 'reemplazar la asignación no permite otro cargo que solape el anterior');
select public.admin_anular_cargo(pg_temp.id('cargo_tomas_vigente'), 'Cargo sustituido');
select lives_ok($$select public.admin_emitir_cargo(pg_temp.id('asignacion_nueva'), '2026-01-01', '2026-01-31', '2026-01-05', null, null, gen_random_uuid())$$,
  'se puede volver a emitir tras anular el cargo anterior');

select pg_temp.guardar('asignacion_unica', public.admin_asignar_plan('b0000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000b2', '2026-01-01')::text);
select throws_ok($$select public.admin_emitir_cargo(pg_temp.id('asignacion_unica'), '2026-01-02', '2026-01-02', '2026-01-02', null, null, gen_random_uuid())$$,
  'P0001', 'Un plan de pago único requiere indicación manual. Indica el importe y el motivo.', 'un plan de pago único no se calcula automáticamente');
select lives_ok($$select public.admin_emitir_cargo(pg_temp.id('asignacion_unica'), '2026-01-02', '2026-01-02', '2026-01-02', 6000, 'Inscripción acordada', gen_random_uuid())$$,
  'un plan de pago único permite emitir con importe y motivo');
reset role;

select * from finish();
rollback;
