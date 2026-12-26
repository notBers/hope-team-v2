-- T011: caja, banco y reporte al corte con identidades sintéticas de
-- supabase/seed.sql. Los datos financieros son de 2025 para que el cotejo no
-- dependa de lo que hayan dejado otras pruebas. Todo se deshace al final.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(82);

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
-- Reporte al corte, con la sesión actual.
create function pg_temp.reporte(p_corte date) returns jsonb language sql as $$
  select public.admin_reporte_financiero(p_corte)
$$;
create function pg_temp.cuenta(p_reporte jsonb, p_cuenta uuid) returns jsonb language sql immutable as $$
  select c from jsonb_array_elements(p_reporte -> 'cuentas') c where (c ->> 'id')::uuid = p_cuenta
$$;
create function pg_temp.familia(p_reporte jsonb, p_nombre text) returns jsonb language sql immutable as $$
  select f from jsonb_array_elements(p_reporte -> 'familias') f where f ->> 'nombre' = p_nombre
$$;
grant execute on function pg_temp.como(text), pg_temp.id(text), pg_temp.guardar(text, text), pg_temp.reporte(date),
  pg_temp.cuenta(jsonb, uuid), pg_temp.familia(jsonb, text) to anon, authenticated, service_role;

-- ─── Datos de la prueba ────────────────────────────────────────────────────
-- Plan mensual de MXN 60 desde 2025 para Mateo y Lucía (familia Andrade).
insert into public.planes (id, nombre, tipo, periodicidad, area_id)
values ('98000000-0000-4000-8000-0000000000b1', 'Plan de prueba T011', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.tarifas (plan_id, importe_centavos, vigente_desde)
values ('98000000-0000-4000-8000-0000000000b1', 6000, '2025-01-01');
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde, vigente_hasta) values
  ('98000000-0000-4000-8000-0000000000c1', 'f0000000-0000-4000-8000-000000000001', '98000000-0000-4000-8000-0000000000b1', '2025-01-01', '2025-12-31'),
  ('98000000-0000-4000-8000-0000000000c2', 'f0000000-0000-4000-8000-000000000002', '98000000-0000-4000-8000-0000000000b1', '2025-01-01', '2025-12-31');

-- ─── Sin sesión y sin rol ──────────────────────────────────────────────────

set local role anon;
select throws_ok('select * from public.cuentas_financieras', '42501', null, 'anon no lee cuentas');
select throws_ok('select * from public.movimientos_financieros', '42501', null, 'anon no lee movimientos');
select throws_ok($$select public.admin_reporte_financiero('2025-01-31')$$, '42501', null, 'anon no pide el reporte');
reset role;

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.cuentas_financieras), 0, 'una familia no ve las cuentas');
select throws_ok($$select public.admin_reporte_financiero('2025-01-31')$$, '42501', null, 'una familia no pide el reporte');
select throws_ok($$select public.admin_crear_cuenta_financiera('Caja falsa', 'caja')$$, '42501', null, 'una familia no crea cuentas');
select throws_ok($$select public.admin_registrar_movimiento('e4000000-0000-4000-8000-000000000001', 'ingreso', '2025-01-02', 'X', null, 100, gen_random_uuid())$$,
  '42501', null, 'una familia no registra movimientos');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.movimientos_financieros), 0, 'un responsable no ve movimientos');
select throws_ok($$select public.admin_reporte_financiero('2025-01-31')$$, '42501', null, 'un responsable no pide el reporte');
select throws_ok($$select public.admin_registrar_movimiento('e4000000-0000-4000-8000-000000000001', 'gasto', '2025-01-02', 'X', null, 100, gen_random_uuid())$$,
  '42501', null, 'un responsable no registra movimientos');
reset role;

-- ─── Cuentas ───────────────────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('caja', public.admin_crear_cuenta_financiera('Caja de prueba T011', 'caja')::text);
select pg_temp.guardar('banco', public.admin_crear_cuenta_financiera('Banco de prueba T011', 'banco')::text);
select is((select tipo from public.cuentas_financieras where id = pg_temp.id('caja')), 'caja', 'la administración crea una caja');
select throws_ok($$select public.admin_crear_cuenta_financiera('caja de PRUEBA t011', 'caja')$$, 'P0001',
  'Ya existe una cuenta con ese nombre.', 'el nombre de cuenta no se repite');
select throws_ok($$select public.admin_crear_cuenta_financiera('Tarjeta', 'tarjeta')$$, 'P0001',
  'Elige si es una caja o una cuenta bancaria.', 'solo caja o banco');

-- ─── Cargos y pagos de T006 ────────────────────────────────────────────────
-- Enero de Mateo y Lucía, febrero de Mateo. Pago A en efectivo de MXN 60 a
-- enero de Mateo. Pago B por transferencia de MXN 150 a enero de Lucía y MXN 30
-- de febrero de Mateo: un pago, dos cargos y MXN 60 a favor.
select pg_temp.guardar('mateo_ene', public.admin_emitir_cargo('98000000-0000-4000-8000-0000000000c1', '2025-01-01', '2025-01-31', '2025-01-05', null, null, gen_random_uuid())::text);
select pg_temp.guardar('lucia_ene', public.admin_emitir_cargo('98000000-0000-4000-8000-0000000000c2', '2025-01-01', '2025-01-31', '2025-01-05', null, null, gen_random_uuid())::text);
select pg_temp.guardar('mateo_feb', public.admin_emitir_cargo('98000000-0000-4000-8000-0000000000c1', '2025-02-01', '2025-02-28', '2025-02-05', null, null, gen_random_uuid())::text);
select pg_temp.guardar('pago_a', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 6000, '2025-01-03', 'efectivo', null, gen_random_uuid())::text);
select pg_temp.guardar('pago_b', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 15000, '2025-01-10', 'transferencia', 'TRF-0110', gen_random_uuid())::text);
select public.admin_aplicar_pago(pg_temp.id('pago_a'), pg_temp.id('mateo_ene'), 6000, gen_random_uuid());
select public.admin_aplicar_pago(pg_temp.id('pago_b'), pg_temp.id('lucia_ene'), 6000, gen_random_uuid());
select public.admin_aplicar_pago(pg_temp.id('pago_b'), pg_temp.id('mateo_feb'), 3000, gen_random_uuid());
reset role;

-- Comprobante de la familia todavía en revisión (sin archivo real: prueba).
insert into public.pagos (id, familia_id, origen, medio, importe_declarado_centavos, fecha_pago, estado, registrado_por, clave_operacion, area_id)
values ('98000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-0000000000f1', 'administracion', 'transferencia', 4000, '2025-01-12',
  'en_revision', 'a0000000-0000-4000-8000-000000000001', gen_random_uuid(), '0a000000-0000-4000-8000-000000000001');

-- ─── Pagos en caja y banco ─────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('clave_a', gen_random_uuid()::text);
select pg_temp.guardar('mov_a', public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_a'), pg_temp.id('caja'), '2025-01-03', pg_temp.id('clave_a'))::text);
select results_eq(
  $$select tipo, importe_centavos, pago_id, concepto, fecha from public.movimientos_financieros where id = pg_temp.id('mov_a')$$,
  $$select 'ingreso'::text, 6000, pg_temp.id('pago_a'), 'Pago R-' || lpad(recibo_numero::text, 6, '0') || ' · Familia Andrade', '2025-01-03'::date
    from public.pagos where id = pg_temp.id('pago_a')$$,
  'el pago en efectivo entra en caja por su importe validado, con su recibo'
);
select is(public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_a'), pg_temp.id('caja'), '2025-01-03', pg_temp.id('clave_a')), pg_temp.id('mov_a'),
  'repetir la misma clave devuelve el mismo movimiento');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_a'), pg_temp.id('caja'), '2025-01-04', pg_temp.id('clave_a'))$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave con otros datos se rechaza');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_a'), pg_temp.id('caja'), '2025-01-03', gen_random_uuid())$$,
  'P0001', 'Este pago ya está registrado en caja o banco.', 'un pago no entra dos veces');
select is((select count(*)::integer from public.movimientos_financieros where pago_id = pg_temp.id('pago_a')), 1, 'el pago A tiene un solo movimiento');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_b'), pg_temp.id('caja'), '2025-01-10', gen_random_uuid())$$,
  'P0001', 'Una transferencia se registra en una cuenta bancaria.', 'una transferencia no entra en caja');
select throws_ok($$select public.admin_registrar_pago_en_cuenta('98000000-0000-4000-8000-0000000000e1', pg_temp.id('banco'), '2025-01-12', gen_random_uuid())$$,
  'P0001', 'Solo un pago validado entra en caja o banco.', 'un comprobante en revisión no entra');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_b'), pg_temp.id('banco'), '2025-01-09', gen_random_uuid())$$,
  'P0001', 'El dinero no puede entrar antes de la fecha del pago (10/01/2025).', 'no antes de la fecha del pago');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_b'), pg_temp.id('banco'), (now() at time zone 'America/Mexico_City')::date + 1, gen_random_uuid())$$,
  'P0001', 'La fecha del movimiento no puede ser futura.', 'no en una fecha futura');
-- Se registra por error el 12 de enero; se corrige después al 10.
select pg_temp.guardar('mov_b', public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_b'), pg_temp.id('banco'), '2025-01-12', gen_random_uuid())::text);
select is((select importe_centavos from public.movimientos_financieros where id = pg_temp.id('mov_b')), 15000,
  'el pago aplicado a dos cargos entra una sola vez por MXN 150');

-- ─── Movimientos manuales ──────────────────────────────────────────────────

select pg_temp.guardar('clave_gasto', gen_random_uuid()::text);
select pg_temp.guardar('gasto', public.admin_registrar_movimiento(pg_temp.id('caja'), 'gasto', '2025-01-15', '  Compra   de conos ', 'Factura 001-15', 2500, pg_temp.id('clave_gasto'))::text);
select results_eq(
  $$select tipo, importe_centavos, concepto, referencia, registrado_por from public.movimientos_financieros where id = pg_temp.id('gasto')$$,
  $$values ('gasto'::text, -2500, 'Compra de conos'::text, 'Factura 001-15'::text, 'd0000000-0000-4000-8000-000000000001'::uuid)$$,
  'un gasto resta de la cuenta y guarda quién lo registró'
);
select is(public.admin_registrar_movimiento(pg_temp.id('caja'), 'gasto', '2025-01-15', 'Compra de conos', 'Factura 001-15', 2500, pg_temp.id('clave_gasto')),
  pg_temp.id('gasto'), 'reintentar el gasto no lo duplica');
select throws_ok($$select public.admin_registrar_movimiento(pg_temp.id('caja'), 'gasto', '2025-01-15', 'Compra de conos', null, 2600, pg_temp.id('clave_gasto'))$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la clave del gasto no sirve para otro importe');
select throws_ok($$select public.admin_registrar_movimiento(pg_temp.id('caja'), 'gasto', '2025-01-15', 'Conos', null, 0, gen_random_uuid())$$,
  'P0001', 'El importe debe ser mayor que cero y como máximo $500,000.', 'sin importe cero');
select throws_ok($$select public.admin_registrar_movimiento(pg_temp.id('caja'), 'gasto', '2025-01-15', '   ', null, 100, gen_random_uuid())$$,
  'P0001', 'Escribe el concepto.', 'el concepto es obligatorio');
select throws_ok($$select public.admin_registrar_movimiento(pg_temp.id('caja'), 'traslado', '2025-01-15', 'Depósito', null, 100, gen_random_uuid())$$,
  'P0001', 'Elige si es un ingreso o un gasto.', 'solo ingresos y gastos');
select throws_ok($$select public.admin_registrar_movimiento(pg_temp.id('caja'), 'gasto', '2025-01-15', 'Conos', null, 100, null)$$,
  'P0001', 'Falta la clave de operación. Recarga la página y vuelve a intentarlo.', 'sin clave no se registra');
-- Arbitraje registrado por error en el banco el 20 de enero.
select pg_temp.guardar('arbitraje', public.admin_registrar_movimiento(pg_temp.id('banco'), 'gasto', '2025-01-20', 'Arbitraje amistoso', null, 1800, gen_random_uuid())::text);
-- Ingreso manual en caja en febrero.
select pg_temp.guardar('rifa', public.admin_registrar_movimiento(pg_temp.id('caja'), 'ingreso', '2025-02-03', 'Rifa de camisetas', null, 4500, gen_random_uuid())::text);

-- ─── Correcciones ──────────────────────────────────────────────────────────

-- El arbitraje se pagó en efectivo: reversión en el banco y reemplazo en caja.
select pg_temp.guardar('clave_corr', gen_random_uuid()::text);
select pg_temp.guardar('rev_arbitraje', public.admin_corregir_movimiento(pg_temp.id('arbitraje'), 'Se pagó en efectivo', true,
  pg_temp.id('caja'), 'gasto', '2025-01-20', 'Arbitraje amistoso', null, 1800, pg_temp.id('clave_corr'))::text);
select results_eq(
  $$select cuenta_id, tipo, fecha, importe_centavos, revierte_id, motivo from public.movimientos_financieros where id = pg_temp.id('rev_arbitraje')$$,
  $$values (pg_temp.id('banco'), 'gasto'::text, '2025-01-20'::date, 1800, pg_temp.id('arbitraje'), 'Se pagó en efectivo'::text)$$,
  'la reversión devuelve el importe al banco en la misma fecha'
);
select results_eq(
  $$select cuenta_id, tipo, importe_centavos, reemplaza_id from public.movimientos_financieros where reemplaza_id = pg_temp.id('arbitraje')$$,
  $$values (pg_temp.id('caja'), 'gasto'::text, -1800, pg_temp.id('arbitraje'))$$,
  'el reemplazo resta de la caja y apunta al original'
);
select is((select count(*)::integer from public.movimientos_financieros where id = pg_temp.id('arbitraje')), 1, 'el original se conserva');
select is(public.admin_corregir_movimiento(pg_temp.id('arbitraje'), 'Se pagó en efectivo', true,
  pg_temp.id('caja'), 'gasto', '2025-01-20', 'Arbitraje amistoso', null, 1800, pg_temp.id('clave_corr')), pg_temp.id('rev_arbitraje'),
  'reintentar la corrección devuelve la misma reversión');
select is((select count(*)::integer from public.movimientos_financieros where revierte_id = pg_temp.id('arbitraje') or reemplaza_id = pg_temp.id('arbitraje')), 2,
  'el reintento no crea otra reversión ni otro reemplazo');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('arbitraje'), 'Se pagó en efectivo', true,
  pg_temp.id('caja'), 'gasto', '2025-01-21', 'Arbitraje amistoso', null, 1800, pg_temp.id('clave_corr'))$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la clave de la corrección no sirve para otro reemplazo');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('arbitraje'), 'Otra vez', false, null, null, null, null, null, null, gen_random_uuid())$$,
  'P0001', 'Este movimiento ya fue corregido. Recarga la página.', 'un movimiento se corrige una sola vez');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('rev_arbitraje'), 'Deshacer', false, null, null, null, null, null, null, gen_random_uuid())$$,
  'P0001', 'Una reversión no se corrige. Corrige el movimiento de reemplazo si hace falta.', 'una reversión no se corrige');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('gasto'), '  ', false, null, null, null, null, null, null, gen_random_uuid())$$,
  'P0001', 'Escribe el motivo.', 'la corrección exige motivo');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('gasto'), 'Nada cambia', true, pg_temp.id('caja'), 'gasto', '2025-01-15',
  'Compra de conos', 'Factura 001-15', 2500, gen_random_uuid())$$,
  'P0001', 'El reemplazo es igual al movimiento original. Cambia algún dato o revierte sin reemplazo.', 'un reemplazo idéntico no se registra');

-- El pago B se corrige al 10 de enero: sigue contando una sola vez.
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('mov_b'), 'Fecha de acreditación', true, pg_temp.id('banco'), 'ingreso',
  '2025-01-10', null, null, 14000, gen_random_uuid())$$,
  'P0001', 'El importe de un pago es el validado (MXN 150.00). Para otro importe hace falta revisar el pago.', 'el reemplazo de un pago conserva su importe');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('mov_b'), 'A caja', true, pg_temp.id('caja'), null,
  '2025-01-10', null, null, null, gen_random_uuid())$$,
  'P0001', 'Una transferencia se registra en una cuenta bancaria.', 'el reemplazo de un pago respeta su medio');
select lives_ok($$select public.admin_corregir_movimiento(pg_temp.id('mov_b'), 'Fecha de acreditación', true, pg_temp.id('banco'), null,
  '2025-01-10', null, null, null, gen_random_uuid())$$, 'el pago B se corrige al 10 de enero');
select results_eq(
  $$select count(*)::integer, sum(importe_centavos)::integer,
      count(*) filter (where revierte_id is null and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id))::integer
    from public.movimientos_financieros m where pago_id = pg_temp.id('pago_b')$$,
  $$values (3, 15000, 1)$$,
  'el pago B conserva tres movimientos, suma MXN 150 y uno solo vigente'
);
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_b'), pg_temp.id('banco'), '2025-01-10', gen_random_uuid())$$,
  'P0001', 'Este pago ya está registrado en caja o banco.', 'tras la corrección el pago sigue sin poder entrar otra vez');
reset role;

-- ─── Protección en la base ────────────────────────────────────────────────

select throws_ok($$update public.movimientos_financieros set importe_centavos = 1 where id = '$$ || pg_temp.id('gasto') || $$'$$,
  'P0001', 'Los movimientos de caja y banco no se modifican ni se borran. Registra una corrección.', 'un movimiento no se edita');
select throws_ok($$delete from public.movimientos_financieros where id = '$$ || pg_temp.id('gasto') || $$'$$,
  'P0001', 'Los movimientos de caja y banco no se modifican ni se borran. Registra una corrección.', 'un movimiento no se borra');
set constraints movimientos_financieros_pago_unico immediate;
select throws_ok($$insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, pago_id, registrado_por, clave_operacion)
  values ('$$ || pg_temp.id('caja') || $$', 'ingreso', '2025-01-03', 'Duplicado', 6000, '$$ || pg_temp.id('pago_a') || $$',
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid())$$,
  'P0001', 'Este pago ya está registrado en caja o banco.', 'la base rechaza un segundo movimiento del mismo pago aunque no pase por la función');
select throws_ok($$insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, registrado_por, clave_operacion)
  values ('$$ || pg_temp.id('caja') || $$', 'gasto', '2025-01-03', 'Signo incorrecto', 500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid())$$,
  '23514', null, 'un gasto no puede sumar');
set constraints movimientos_financieros_pago_unico deferred;
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, registrado_por, clave_operacion)
  values ('e4000000-0000-4000-8000-000000000001', 'ingreso', '2025-01-03', 'X', 500, 'a0000000-0000-4000-8000-000000000001', gen_random_uuid())$$,
  '42501', null, 'una familia no inserta movimientos directamente');
reset role;

-- ─── Reporte al corte ──────────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('r_0105', pg_temp.reporte('2025-01-05')::text);
select pg_temp.guardar('r_0111', pg_temp.reporte('2025-01-11')::text);
select pg_temp.guardar('r_0131', pg_temp.reporte('2025-01-31')::text);
select pg_temp.guardar('r_0228', pg_temp.reporte('2025-02-28')::text);
reset role;

create function pg_temp.r(p text) returns jsonb language sql stable as $$ select current_setting('prueba.' || p)::jsonb $$;

-- 5 de enero: solo el pago en efectivo.
select is((pg_temp.cuenta(pg_temp.r('r_0105'), pg_temp.id('caja')) ->> 'saldo')::integer, 6000, '5 ene: caja con MXN 60');
select is((pg_temp.cuenta(pg_temp.r('r_0105'), pg_temp.id('banco')) ->> 'saldo')::integer, 0, '5 ene: banco vacío');
select is((pg_temp.r('r_0105') -> 'totales' ->> 'pagos_validados')::integer, 6000, '5 ene: un pago validado al corte');
-- 11 de enero: el pago B cuenta por su reemplazo del 10, no por el original del 12.
select is((pg_temp.cuenta(pg_temp.r('r_0111'), pg_temp.id('banco')) ->> 'saldo')::integer, 15000, '11 ene: banco con el pago B una vez');
select is((pg_temp.r('r_0111') -> 'totales' ->> 'pagos_sin_registrar')::integer, 0, '11 ene: ningún pago sin registrar');

-- 31 de enero.
select results_eq(
  $$select (c ->> 'ingresos_pagos')::integer, (c ->> 'otros_ingresos')::integer, (c ->> 'gastos')::integer, (c ->> 'saldo')::integer
    from pg_temp.cuenta(pg_temp.r('r_0131'), pg_temp.id('caja')) c$$,
  $$values (6000, 0, 4300, 1700)$$,
  '31 ene: caja con el efectivo, los conos y el arbitraje corregido'
);
select results_eq(
  $$select (c ->> 'ingresos_pagos')::integer, (c ->> 'gastos')::integer, (c ->> 'saldo')::integer, (c ->> 'movimientos')::integer
    from pg_temp.cuenta(pg_temp.r('r_0131'), pg_temp.id('banco')) c$$,
  $$values (15000, 0, 15000, 5)$$,
  '31 ene: banco con la transferencia una vez y el arbitraje revertido'
);
select results_eq(
  $$select (t ->> 'pagos_validados')::integer, (t ->> 'pagos_en_caja')::integer, (t ->> 'pagos_sin_registrar')::integer,
      (t ->> 'pagos_validados_cantidad')::integer, (t ->> 'pagos_en_caja_cantidad')::integer, (t ->> 'pagos_descuadrados')::integer
    from (select pg_temp.r('r_0131') -> 'totales' t) x$$,
  $$values (21000, 21000, 0, 2, 2, 0)$$,
  '31 ene: cada pago validado aparece una vez en caja o banco'
);
select results_eq(
  $$select (t ->> 'cargos')::integer, (t ->> 'cargos_aplicado')::integer, (t ->> 'cargos_pendiente')::integer,
      (t ->> 'pagos_aplicado')::integer, (t ->> 'saldo_a_favor')::integer
    from (select pg_temp.r('r_0131') -> 'totales' t) x$$,
  $$values (12000, 12000, 0, 12000, 9000)$$,
  '31 ene: febrero aún no se cobra; lo aplicado a febrero cuenta a favor'
);
select results_eq(
  $$select (f ->> 'pagado')::integer, (f ->> 'aplicado')::integer, (f ->> 'a_favor')::integer, (f ->> 'pendiente_alumnos')::integer
    from pg_temp.familia(pg_temp.r('r_0131'), 'Familia Andrade') f$$,
  $$values (21000, 12000, 9000, 0)$$,
  '31 ene: saldo a favor de la familia Andrade'
);

-- 28 de febrero.
select results_eq(
  $$select (t ->> 'cargos')::integer, (t ->> 'cargos_aplicado')::integer, (t ->> 'cargos_pendiente')::integer,
      (t ->> 'pagos_validados')::integer, (t ->> 'pagos_aplicado')::integer, (t ->> 'saldo_a_favor')::integer
    from (select pg_temp.r('r_0228') -> 'totales' t) x$$,
  $$values (18000, 15000, 3000, 21000, 15000, 6000)$$,
  '28 feb: pago parcial de febrero y MXN 60 a favor'
);
select results_eq(
  $$select c ->> 'alumno', (c ->> 'importe_centavos')::integer, (c ->> 'aplicado')::integer, (c ->> 'pendiente')::integer
    from jsonb_array_elements(pg_temp.r('r_0228') -> 'cargos') c order by c ->> 'alumno', c ->> 'periodo_desde'$$,
  $$values ('Lucía Andrade'::text, 6000, 6000, 0), ('Mateo Andrade', 6000, 6000, 0), ('Mateo Andrade', 6000, 3000, 3000)$$,
  '28 feb: cada cargo con lo aplicado y lo pendiente'
);
select results_eq(
  $$select (c ->> 'otros_ingresos')::integer, (c ->> 'saldo')::integer from pg_temp.cuenta(pg_temp.r('r_0228'), pg_temp.id('caja')) c$$,
  $$values (4500, 6200)$$,
  '28 feb: la rifa suma a la caja'
);
select is(
  (select (pg_temp.r('r_0228') -> 'totales' ->> 'saldo_cuentas')::integer
     - coalesce(sum((c ->> 'saldo')::integer), 0)::integer
   from jsonb_array_elements(pg_temp.r('r_0228') -> 'cuentas') c),
  0, 'el total coincide con la suma de las cuentas'
);
select is(
  (select coalesce(sum((m ->> 'importe_centavos')::integer), 0)::integer
   from jsonb_array_elements(pg_temp.r('r_0228') -> 'movimientos') m
   where (m ->> 'cuenta_id')::uuid in (pg_temp.id('caja'), pg_temp.id('banco'))),
  6200 + 15000, 'la suma de los movimientos listados coincide con el saldo de las cuentas'
);
select results_eq(
  $$select m ->> 'estado', count(*)::integer from jsonb_array_elements(pg_temp.r('r_0228') -> 'movimientos') m
    where (m ->> 'cuenta_id')::uuid in (pg_temp.id('caja'), pg_temp.id('banco')) group by 1 order by 1$$,
  $$values ('reemplazo'::text, 2), ('reversion', 2), ('revertido', 2), ('vigente', 3)$$,
  'el listado distingue vigentes, revertidos, reversiones y reemplazos'
);
select is(
  (select m ->> 'registrado_por' from jsonb_array_elements(pg_temp.r('r_0228') -> 'movimientos') m where (m ->> 'id')::uuid = pg_temp.id('gasto')),
  'administracion@ejemplo.test', 'el listado indica quién registró cada movimiento'
);

-- Un pago validado sin registrar aparece en el cotejo.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('pago_c', public.admin_registrar_pago('b0000000-0000-4000-8000-0000000000f1', 9000, '2025-02-10', 'efectivo', null, gen_random_uuid())::text);
select pg_temp.guardar('r_c', pg_temp.reporte('2025-02-28')::text);
reset role;
select results_eq(
  $$select (t ->> 'pagos_validados')::integer, (t ->> 'pagos_en_caja')::integer, (t ->> 'pagos_sin_registrar')::integer, (t ->> 'pagos_sin_registrar_cantidad')::integer
    from (select pg_temp.r('r_c') -> 'totales' t) x$$,
  $$values (30000, 21000, 9000, 1)$$,
  'el pago sin registrar se ve en el cotejo y no en caja'
);
select is((pg_temp.r('r_c') -> 'pagos_sin_registrar' -> 0 ->> 'id')::uuid, pg_temp.id('pago_c'), 'el cotejo identifica el pago pendiente');

-- Fecha de corte futura.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_reporte_financiero((now() at time zone 'America/Mexico_City')::date + 1)$$, 'P0001', 'La fecha de corte no puede ser futura.', 'sin cortes futuros');

-- ─── Archivo de cuentas ────────────────────────────────────────────────────

select throws_ok($$select public.admin_archivar_cuenta_financiera(pg_temp.id('caja'))$$, 'P0001',
  'La cuenta tiene un saldo de MXN 62.00. Solo se archiva con saldo cero.', 'una cuenta con saldo no se archiva');
select pg_temp.guardar('vacia', public.admin_crear_cuenta_financiera('Caja chica T011', 'caja')::text);
select pg_temp.guardar('mov_vacia', public.admin_registrar_movimiento(pg_temp.id('vacia'), 'ingreso', '2025-03-01', 'Fondo inicial', null, 1000, gen_random_uuid())::text);
select public.admin_corregir_movimiento(pg_temp.id('mov_vacia'), 'Fondo cancelado', false, null, null, null, null, null, null, gen_random_uuid());
select lives_ok($$select public.admin_archivar_cuenta_financiera(pg_temp.id('vacia'))$$, 'una cuenta con saldo cero se archiva');
select throws_ok($$select public.admin_registrar_movimiento(pg_temp.id('vacia'), 'gasto', '2025-03-02', 'X', null, 100, gen_random_uuid())$$,
  'P0001', 'Elige una cuenta activa.', 'una cuenta archivada no recibe movimientos');
select is((pg_temp.cuenta(pg_temp.reporte('2025-03-31'), pg_temp.id('vacia')) ->> 'archivada')::boolean, true, 'la cuenta archivada sigue en el reporte');
select lives_ok($$select public.admin_restaurar_cuenta_financiera(pg_temp.id('vacia'))$$, 'la cuenta se restaura');
select throws_ok($$select public.admin_restaurar_cuenta_financiera(pg_temp.id('vacia'))$$, 'P0001', 'La cuenta ya está activa.', 'restaurar dos veces se rechaza');
reset role;

-- ─── Auditoría ─────────────────────────────────────────────────────────────

select results_eq(
  $$select accion, count(*)::integer from public.registro_cambios
    where entidad in ('movimiento_financiero', 'cuenta_financiera') and actor = 'd0000000-0000-4000-8000-000000000001'
      and (entidad_id in (pg_temp.id('caja'), pg_temp.id('banco'), pg_temp.id('vacia'))
        or entidad_id in (select id from public.movimientos_financieros where cuenta_id in (pg_temp.id('caja'), pg_temp.id('banco'), pg_temp.id('vacia'))))
    group by accion order by accion$$,
  $$values ('archivar_cuenta'::text, 1), ('corregir_movimiento', 3), ('crear_cuenta', 3), ('registrar_movimiento', 4),
    ('registrar_pago_en_cuenta', 2), ('restaurar_cuenta', 1)$$,
  'cada cambio queda registrado con su autor'
);
select is(
  (select detalle -> 'antes' ->> 'cuenta_id' from public.registro_cambios where accion = 'corregir_movimiento' and entidad_id = pg_temp.id('arbitraje'))::uuid,
  pg_temp.id('banco'), 'la corrección guarda los datos anteriores'
);

-- Una reversión no devuelve saldo a una cuenta archivada.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('caja_archivada', public.admin_crear_cuenta_financiera('Caja archivada T011', 'caja')::text);
select public.admin_registrar_movimiento(pg_temp.id('caja_archivada'), 'ingreso', '2025-03-01', 'Ingreso', null, 10000, gen_random_uuid());
select pg_temp.guardar('gasto_archivado', public.admin_registrar_movimiento(
  pg_temp.id('caja_archivada'), 'gasto', '2025-03-01', 'Gasto', null, 10000, gen_random_uuid())::text);
select public.admin_archivar_cuenta_financiera(pg_temp.id('caja_archivada'));
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('gasto_archivado'), 'Gasto duplicado',
  false, null, null, null, null, null, null, gen_random_uuid())$$,
  'P0001', 'Restaura la cuenta original antes de corregir el movimiento.', 'no se revierte un movimiento de una cuenta archivada');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('gasto_archivado'), 'Cuenta incorrecta',
  true, pg_temp.id('caja'), 'gasto', '2025-03-01', 'Gasto', null, 10000, gen_random_uuid())$$,
  'P0001', 'Restaura la cuenta original antes de corregir el movimiento.', 'un reemplazo en otra cuenta tampoco permite revertir en la archivada');
select is((select sum(importe_centavos) from public.movimientos_financieros where cuenta_id = pg_temp.id('caja_archivada')),
  0::bigint, 'la cuenta archivada conserva saldo cero');
select public.admin_restaurar_cuenta_financiera(pg_temp.id('caja_archivada'));
select lives_ok($$select public.admin_corregir_movimiento(pg_temp.id('gasto_archivado'), 'Gasto duplicado',
  false, null, null, null, null, null, null, gen_random_uuid())$$, 'restaurar permite registrar la corrección');
reset role;

select * from finish();
rollback;
