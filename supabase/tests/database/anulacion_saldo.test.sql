-- T021 (primera entrega): saldo a favor aplicado al emitir y anulación de
-- pagos validados por error. Identidades sintéticas de supabase/seed.sql y
-- datos de 2024 para no depender de otras pruebas. Todo se deshace al final.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(83);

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
create function pg_temp.pendiente(p_cargo uuid) returns integer language sql stable security definer as $$
  select c.importe_centavos - coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.cargo_id = c.id), 0)::integer
  from public.cargos c where c.id = p_cargo
$$;
create function pg_temp.disponible(p_pago uuid) returns integer language sql stable security definer as $$
  select p.importe_centavos - coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.pago_id = p.id), 0)::integer
  from public.pagos p where p.id = p_pago
$$;
create function pg_temp.emitir(p_asignacion text, p_mes date, p_clave uuid default gen_random_uuid()) returns uuid language sql as $$
  select public.admin_emitir_cargo(p_asignacion::uuid, p_mes, (p_mes + interval '1 month - 1 day')::date, p_mes + 4, null, null, p_clave)
$$;
grant execute on function pg_temp.como(text), pg_temp.id(text), pg_temp.guardar(text, text), pg_temp.pendiente(uuid),
  pg_temp.disponible(uuid), pg_temp.emitir(text, date, uuid) to anon, authenticated, service_role;

-- ─── Datos de la prueba ────────────────────────────────────────────────────
-- Plan mensual de MXN 60 en 2024 para Mateo y Lucía (Andrade) y Tomás
-- (Benítez). Tomás tendrá dos familias para probar la cuenta ambigua.
insert into public.planes (id, nombre, tipo, periodicidad, area_id)
values ('99000000-0000-4000-8000-0000000000b1', 'Plan de prueba T021', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.tarifas (plan_id, importe_centavos, vigente_desde)
values ('99000000-0000-4000-8000-0000000000b1', 6000, '2024-01-01');
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde, vigente_hasta) values
  ('99000000-0000-4000-8000-0000000000c1', 'f0000000-0000-4000-8000-000000000001', '99000000-0000-4000-8000-0000000000b1', '2024-01-01', '2024-12-31'),
  ('99000000-0000-4000-8000-0000000000c2', 'f0000000-0000-4000-8000-000000000002', '99000000-0000-4000-8000-0000000000b1', '2024-01-01', '2024-12-31'),
  ('99000000-0000-4000-8000-0000000000c3', 'f0000000-0000-4000-8000-000000000003', '99000000-0000-4000-8000-0000000000b1', '2024-01-01', '2024-12-31');

-- ─── Permisos ──────────────────────────────────────────────────────────────

set local role anon;
select throws_ok($$select public.admin_anular_pago(gen_random_uuid(), 'x', gen_random_uuid())$$, '42501', null, 'anon no anula pagos');
select throws_ok($$select public.admin_aplicar_saldo(gen_random_uuid(), gen_random_uuid())$$, '42501', null, 'anon no aplica saldo');
reset role;

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_anular_pago(gen_random_uuid(), 'x', gen_random_uuid())$$, '42501', null, 'una familia no anula pagos');
select throws_ok($$select public.admin_vista_anulacion_pago(gen_random_uuid())$$, '42501', null, 'una familia no pide la vista previa');
select throws_ok($$select public.admin_aplicar_saldo(gen_random_uuid(), gen_random_uuid())$$, '42501', null, 'una familia no aplica saldo');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_anular_pago(gen_random_uuid(), 'x', gen_random_uuid())$$, '42501', null, 'un responsable no anula pagos');
select throws_ok($$select public.admin_aplicar_saldo(gen_random_uuid(), gen_random_uuid())$$, '42501', null, 'un responsable no aplica saldo');
reset role;

-- ─── Saldo a favor al emitir ───────────────────────────────────────────────

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('banco', public.admin_crear_cuenta_financiera('Banco de prueba T021', 'banco')::text);
select pg_temp.guardar('caja', public.admin_crear_cuenta_financiera('Caja de prueba T021', 'caja')::text);

-- P1: transferencia de MXN 100 el 2 de enero, en el banco el 3.
select pg_temp.guardar('p1', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 10000, '2024-01-02', 'transferencia', 'T021-P1', gen_random_uuid())::text);
select pg_temp.guardar('mov_p1', public.admin_registrar_pago_en_cuenta(pg_temp.id('p1'), pg_temp.id('banco'), '2024-01-03', gen_random_uuid())::text);
select pg_temp.guardar('recibo_p1', (select recibo_numero::text from public.pagos where id = pg_temp.id('p1')));

select pg_temp.guardar('clave_mateo_ene', gen_random_uuid()::text);
select pg_temp.guardar('mateo_ene', pg_temp.emitir('99000000-0000-4000-8000-0000000000c1', '2024-01-01', pg_temp.id('clave_mateo_ene'))::text);
select results_eq(
  $$select pago_id, importe_centavos, origen from public.aplicaciones_pago where cargo_id = pg_temp.id('mateo_ene')$$,
  $$values (pg_temp.id('p1'), 6000, 'automatica'::text)$$,
  'el cargo nuevo se cubre con el saldo a favor de la familia'
);
select results_eq(
  $$select estado, aplicado_centavos, pendiente_centavos, familia_id from public.operaciones_saldo where cargo_id = pg_temp.id('mateo_ene')$$,
  $$values ('aplicado'::text, 6000, 0, 'a0000000-0000-4000-8000-0000000000f1'::uuid)$$,
  'la operación de saldo queda registrada como aplicada'
);
select is(pg_temp.emitir('99000000-0000-4000-8000-0000000000c1', '2024-01-01', pg_temp.id('clave_mateo_ene')), pg_temp.id('mateo_ene'),
  'repetir la emisión devuelve el mismo cargo');
select is((select count(*)::int from public.aplicaciones_pago where cargo_id = pg_temp.id('mateo_ene')), 1,
  'repetir la emisión no vuelve a aplicar saldo');
select is((select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('p1')), 1,
  'aplicar saldo no registra otro ingreso en el banco');
select is((select count(*)::int from public.registro_cambios where entidad_id in (select id from public.aplicaciones_pago where cargo_id = pg_temp.id('mateo_ene'))
  and accion = 'aplicar_saldo'), 1, 'la aplicación automática queda en el registro de cambios');

select pg_temp.guardar('mateo_feb', pg_temp.emitir('99000000-0000-4000-8000-0000000000c1', '2024-02-01')::text);
select results_eq(
  $$select estado, aplicado_centavos, pendiente_centavos from public.operaciones_saldo where cargo_id = pg_temp.id('mateo_feb')$$,
  $$values ('parcial'::text, 4000, 2000)$$,
  'con saldo parcial se aplica lo que alcanza y queda el resto pendiente'
);
select is(pg_temp.pendiente(pg_temp.id('mateo_feb')), 2000, 'febrero queda con MXN 20 pendientes');
select is(pg_temp.disponible(pg_temp.id('p1')), 0, 'el pago P1 queda aplicado por completo');

select pg_temp.guardar('mateo_mar', pg_temp.emitir('99000000-0000-4000-8000-0000000000c1', '2024-03-01')::text);
select results_eq(
  $$select estado, aplicado_centavos, pendiente_centavos from public.operaciones_saldo where cargo_id = pg_temp.id('mateo_mar')$$,
  $$values ('sin_saldo'::text, 0, 6000)$$,
  'sin saldo libre el cargo queda pendiente completo'
);

-- Orden de fuentes: el pago más antiguo por fecha de pago, aunque se haya
-- registrado después. P3 (1 de enero, MXN 50) antes que P2 (5 de enero, MXN 30).
select pg_temp.guardar('p2', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 3000, '2024-01-05', 'efectivo', null, gen_random_uuid())::text);
select pg_temp.guardar('p3', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 5000, '2024-01-01', 'transferencia', 'T021-P3', gen_random_uuid())::text);
select pg_temp.guardar('lucia_ene', pg_temp.emitir('99000000-0000-4000-8000-0000000000c2', '2024-01-01')::text);
select results_eq(
  $$select pago_id, importe_centavos from public.aplicaciones_pago where cargo_id = pg_temp.id('lucia_ene') order by importe_centavos desc$$,
  $$values (pg_temp.id('p3'), 5000), (pg_temp.id('p2'), 1000)$$,
  'el saldo se toma primero del pago más antiguo y después del siguiente'
);
select is(pg_temp.disponible(pg_temp.id('p2')), 2000, 'P2 conserva MXN 20 a favor');

-- Créditos de otra familia no se usan.
select pg_temp.guardar('p4', public.admin_registrar_pago('b0000000-0000-4000-8000-0000000000f1', 8000, '2024-01-02', 'efectivo', null, gen_random_uuid())::text);
select is(pg_temp.disponible(pg_temp.id('p4')), 8000, 'el pago de Benítez no se usó para cargos de Andrade');

-- Cuenta ambigua: Tomás también en la familia Carrera.
reset role;
insert into public.familia_alumnos (familia_id, alumno_id) values ('c0000000-0000-4000-8000-0000000000f1', 'b0000000-0000-4000-8000-0000000000a1');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('tomas_ene', pg_temp.emitir('99000000-0000-4000-8000-0000000000c3', '2024-01-01')::text);
select results_eq(
  $$select estado, aplicado_centavos, pendiente_centavos, familia_id from public.operaciones_saldo where cargo_id = pg_temp.id('tomas_ene')$$,
  $$values ('revision'::text, 0, 6000, null::uuid)$$,
  'con dos familias vigentes el cargo pasa a revisión'
);
select is((select count(*)::int from public.aplicaciones_pago where cargo_id = pg_temp.id('tomas_ene')), 0,
  'con la cuenta ambigua no se aplica ningún pago');
select is((select count(*)::int from public.registro_cambios where entidad_id = pg_temp.id('tomas_ene') and accion = 'saldo_en_revision'), 1,
  'la revisión queda en el registro de cambios');
select pg_temp.guardar('clave_tomas', gen_random_uuid()::text);
select is(public.admin_aplicar_saldo(pg_temp.id('tomas_ene'), pg_temp.id('clave_tomas')) ->> 'estado', 'revision',
  'el reintento sigue en revisión mientras la cuenta sea ambigua');
select throws_ok($$select public.admin_aplicar_saldo(pg_temp.id('mateo_mar'), pg_temp.id('clave_tomas'))$$, 'P0001',
  'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la clave de un reintento no sirve para otro cargo');
reset role;
update public.familia_alumnos set revocado_en = now()
where familia_id = 'c0000000-0000-4000-8000-0000000000f1' and alumno_id = 'b0000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select is(public.admin_aplicar_saldo(pg_temp.id('tomas_ene'), pg_temp.id('clave_tomas')) ->> 'estado', 'revision',
  'repetir la misma clave devuelve el resultado ya registrado');
select pg_temp.guardar('clave_tomas2', gen_random_uuid()::text);
select results_eq(
  $$select x ->> 'estado', (x ->> 'aplicado_centavos')::int, (x ->> 'pendiente_centavos')::int
    from (select public.admin_aplicar_saldo(pg_temp.id('tomas_ene'), pg_temp.id('clave_tomas2')) as x) r$$,
  $$values ('aplicado'::text, 6000, 0)$$,
  'resuelta la familia, el reintento aplica el saldo de Benítez'
);
select is(public.admin_aplicar_saldo(pg_temp.id('tomas_ene'), pg_temp.id('clave_tomas2')) ->> 'estado', 'aplicado',
  'el reintento con la misma clave no aplica dos veces');
select is(pg_temp.disponible(pg_temp.id('p4')), 2000, 'Benítez conserva MXN 20 a favor');
select is(public.admin_aplicar_saldo(pg_temp.id('tomas_ene'), gen_random_uuid()) ->> 'estado', 'pagado',
  'un cargo ya cubierto no recibe más saldo');

-- Un cargo anulado no recibe saldo.
select pg_temp.guardar('mateo_abr', public.admin_emitir_cargo('99000000-0000-4000-8000-0000000000c1', '2024-04-01', '2024-04-30', '2024-04-05', null, null, gen_random_uuid())::text);
select is(pg_temp.pendiente(pg_temp.id('mateo_abr')), 4000, 'abril toma los MXN 20 libres de P2');
select public.admin_corregir_aplicacion(id, 'Prueba', gen_random_uuid()) from public.aplicaciones_pago where cargo_id = pg_temp.id('mateo_abr');
select public.admin_anular_cargo(pg_temp.id('mateo_abr'), 'Prueba');
select throws_ok($$select public.admin_aplicar_saldo(pg_temp.id('mateo_abr'), gen_random_uuid())$$, 'P0001', 'El cargo está anulado.',
  'un cargo anulado no recibe saldo');

-- La familia no ve las operaciones de saldo, sí sus aplicaciones.
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.operaciones_saldo), 0, 'la familia no lee las operaciones de saldo');
select is((select count(*)::int from public.aplicaciones_pago where cargo_id = pg_temp.id('mateo_ene') and origen = 'automatica'), 1,
  'la familia ve la aplicación automática de su cargo');
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.aplicaciones_pago where cargo_id = pg_temp.id('mateo_ene')), 0,
  'otra familia no ve las aplicaciones de Andrade');

-- ─── Anulación: vista previa ───────────────────────────────────────────────

select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('vista', public.admin_vista_anulacion_pago(pg_temp.id('p1'))::text);
select results_eq(
  $$select jsonb_array_length(v -> 'aplicaciones'), (v ->> 'reabierto_centavos')::int, v ->> 'caja_estado',
      (v -> 'caja' ->> 'importe_centavos')::int, (v ->> 'saldo_a_favor_centavos')::int
    from (select current_setting('prueba.vista')::jsonb as v) x$$,
  $$values (2, 10000, 'vigente'::text, 10000, 0)$$,
  'la vista previa muestra dos aplicaciones a reabrir y el ingreso del banco'
);
select is((select (e ->> 'cargo_pendiente_despues')::int from jsonb_array_elements(current_setting('prueba.vista')::jsonb -> 'aplicaciones') e
  where (e ->> 'cargo_id')::uuid = pg_temp.id('mateo_feb')), 6000, 'la vista previa indica cómo queda cada cargo');
select is((select count(*)::int from public.aplicaciones_pago where pago_id = pg_temp.id('p1') and importe_centavos < 0), 0,
  'la vista previa no cambia nada');
select throws_ok($$select public.admin_anular_pago(pg_temp.id('p1'), '   ', gen_random_uuid())$$, 'P0001', null, 'la anulación exige motivo');
select throws_ok($$select public.admin_anular_pago(pg_temp.id('p1'), 'Sin clave', null)$$, 'P0001',
  'Falta la clave de operación. Recarga la página y vuelve a intentarlo.', 'la anulación exige clave');

-- ─── Anulación de un pago aplicado a dos cargos y registrado en el banco ───

select pg_temp.guardar('clave_anular_p1', gen_random_uuid()::text);
select pg_temp.guardar('res_p1', public.admin_anular_pago(pg_temp.id('p1'), 'Transferencia validada a la familia equivocada', pg_temp.id('clave_anular_p1'))::text);
select results_eq(
  $$select estado, recibo_numero, importe_centavos, motivo_anulacion, anulado_por, anulado_en is not null, ruta is null
    from public.pagos where id = pg_temp.id('p1')$$,
  $$values ('anulado'::text, current_setting('prueba.recibo_p1')::int, 10000, 'Transferencia validada a la familia equivocada'::text,
    'd0000000-0000-4000-8000-000000000001'::uuid, true, true)$$,
  'el pago queda anulado con su recibo, importe, motivo y actor'
);
select results_eq(
  $$select a.importe_centavos, a.origen, a.corrige_id is not null from public.aplicaciones_pago a
    where a.pago_id = pg_temp.id('p1') and a.importe_centavos < 0 order by a.importe_centavos$$,
  $$values (-6000, 'anulacion'::text, true), (-4000, 'anulacion'::text, true)$$,
  'cada aplicación vigente recibe su compensación'
);
select is(pg_temp.pendiente(pg_temp.id('mateo_ene')), 6000, 'enero de Mateo vuelve a quedar pendiente');
select is(pg_temp.pendiente(pg_temp.id('mateo_feb')), 6000, 'febrero de Mateo vuelve a quedar pendiente completo');
select is((select count(*)::int from public.aplicaciones_pago where cargo_id in (pg_temp.id('mateo_ene'), pg_temp.id('mateo_feb')) and pago_id <> pg_temp.id('p1')), 0,
  'la anulación no reasigna otros fondos a los cargos reabiertos');
select results_eq(
  $$select r.cuenta_id, r.fecha, r.importe_centavos, r.revierte_id, r.motivo like 'Pago R-% anulado: Transferencia validada a la familia equivocada'
    from public.movimientos_financieros r where r.pago_id = pg_temp.id('p1') and r.revierte_id is not null$$,
  $$values (pg_temp.id('banco'), '2024-01-03'::date, -10000, pg_temp.id('mov_p1'), true)$$,
  'el ingreso del banco se revierte en la misma cuenta y fecha, con el motivo'
);
select is((select sum(importe_centavos)::int from public.movimientos_financieros where cuenta_id = pg_temp.id('banco')), 0,
  'el banco ya no cuenta el pago anulado');
select is((select count(*)::int from public.registro_cambios where entidad_id = pg_temp.id('p1') and accion = 'anular_pago'), 1,
  'la anulación queda en el registro de cambios');
select is(public.admin_anular_pago(pg_temp.id('p1'), 'Transferencia validada a la familia equivocada', pg_temp.id('clave_anular_p1')),
  current_setting('prueba.res_p1')::jsonb, 'repetir la anulación con la misma clave devuelve el mismo resultado');
select is((select count(*)::int from public.aplicaciones_pago where pago_id = pg_temp.id('p1')), 4, 'el reintento no compensa dos veces');
select throws_ok($$select public.admin_anular_pago(pg_temp.id('p1'), 'Otro motivo', pg_temp.id('clave_anular_p1'))$$, 'P0001',
  'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave con otro motivo se rechaza');
select throws_ok($$select public.admin_anular_pago(pg_temp.id('p1'), 'Otra vez', gen_random_uuid())$$, 'P0001',
  'El pago ya está anulado. Recarga la página.', 'un pago no se anula dos veces');
select throws_ok($$select public.admin_anular_pago(pg_temp.id('p3'), 'Otra', pg_temp.id('clave_anular_p1'))$$, 'P0001',
  'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la clave de una anulación no sirve para otro pago');

-- Un pago anulado no se aplica, no entra en caja ni recibe saldo.
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('p1'), pg_temp.id('mateo_mar'), 100, gen_random_uuid())$$, 'P0001',
  'Valida el pago antes de aplicarlo.', 'un pago anulado no se aplica');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('p1'), pg_temp.id('banco'), '2024-01-03', gen_random_uuid())$$, 'P0001',
  'Solo un pago validado entra en caja o banco.', 'un pago anulado no vuelve al banco');
select throws_ok($$select public.admin_corregir_movimiento(pg_temp.id('mov_p1'), 'Reemplazo', true, pg_temp.id('banco'), null, '2024-01-04', null, null, null, gen_random_uuid())$$,
  'P0001', 'Este movimiento ya fue corregido. Recarga la página.', 'el ingreso revertido no se reemplaza');
select throws_ok($$select public.admin_validar_pago(pg_temp.id('p1'), 10000)$$, 'P0001', 'El pago ya fue revisado. Recarga la página.',
  'un pago anulado no se vuelve a validar');
reset role;
select throws_ok($$insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, pago_id, registrado_por, clave_operacion)
  values (current_setting('prueba.banco')::uuid, 'ingreso', '2024-01-04', 'Directo', 10000, current_setting('prueba.p1')::uuid,
    'd0000000-0000-4000-8000-000000000001', gen_random_uuid())$$, 'P0001', 'Solo un pago validado entra en caja o banco.',
  'la base rechaza un ingreso directo de un pago anulado');
select throws_ok($$insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
  values (current_setting('prueba.p1')::uuid, current_setting('prueba.mateo_mar')::uuid, 100, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid())$$,
  'P0001', 'Solo se aplica un pago validado.', 'la base rechaza una aplicación directa de un pago anulado');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
-- Solo quedan los MXN 20 libres de P2: los MXN 100 de P1 ya no cuentan.
select results_eq(
  $$select x ->> 'estado', (x ->> 'aplicado_centavos')::int, (x -> 'detalle' -> 0 ->> 'pago_id')::uuid
    from (select public.admin_aplicar_saldo(pg_temp.id('mateo_mar'), gen_random_uuid()) as x) r$$,
  $$values ('parcial'::text, 2000, pg_temp.id('p2'))$$,
  'el pago anulado no cuenta como saldo a favor'
);

-- ─── Anulación sin ingreso en caja ─────────────────────────────────────────
-- P2 (efectivo) nunca se registró en caja y tiene MXN 10 aplicados a Lucía.
select pg_temp.guardar('vista_p2', public.admin_vista_anulacion_pago(pg_temp.id('p2'))::text);
select is(current_setting('prueba.vista_p2')::jsonb ->> 'caja_estado', 'sin_registrar', 'la vista previa indica que no está en caja');
select pg_temp.guardar('res_p2', public.admin_anular_pago(pg_temp.id('p2'), 'Efectivo nunca recibido', gen_random_uuid())::text);
select is((select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('p2')), 0,
  'sin ingreso registrado no se crea ningún movimiento');
select is(current_setting('prueba.res_p2')::jsonb ->> 'caja_estado', 'sin_registrar', 'el resultado deja constancia de que no estaba en caja');
select is(pg_temp.pendiente(pg_temp.id('lucia_ene')), 1000, 'Lucía vuelve a deber los MXN 10 que cubría P2');

-- ─── Anulación con el ingreso ya revertido ─────────────────────────────────
select pg_temp.guardar('p5', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 2500, '2024-01-20', 'efectivo', 'T021-P5', gen_random_uuid())::text);
select pg_temp.guardar('mov_p5', public.admin_registrar_pago_en_cuenta(pg_temp.id('p5'), pg_temp.id('caja'), '2024-01-20', gen_random_uuid())::text);
select public.admin_corregir_movimiento(pg_temp.id('mov_p5'), 'No llegó a la caja', false, null, null, null, null, null, null, gen_random_uuid());
select is(public.admin_vista_anulacion_pago(pg_temp.id('p5')) ->> 'caja_estado', 'revertido', 'la vista previa reconoce el ingreso ya revertido');
select is(public.admin_anular_pago(pg_temp.id('p5'), 'Recibo emitido por error', gen_random_uuid()) ->> 'caja_estado', 'revertido',
  'la anulación deja constancia del ingreso ya revertido');
select is((select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('p5')), 2,
  'un ingreso ya revertido no se revierte otra vez');

-- ─── Fallo a mitad: cuenta archivada ───────────────────────────────────────
select pg_temp.guardar('banco2', public.admin_crear_cuenta_financiera('Banco archivable T021', 'banco')::text);
select pg_temp.guardar('p6', public.admin_registrar_pago('a0000000-0000-4000-8000-0000000000f1', 2000, '2024-02-02', 'transferencia', 'T021-P6', gen_random_uuid())::text);
select public.admin_registrar_pago_en_cuenta(pg_temp.id('p6'), pg_temp.id('banco2'), '2024-02-02', gen_random_uuid());
select public.admin_aplicar_pago(pg_temp.id('p6'), pg_temp.id('mateo_mar'), 2000, gen_random_uuid());
select public.admin_registrar_movimiento(pg_temp.id('banco2'), 'gasto', '2024-02-03', 'Retiro', null, 2000, gen_random_uuid());
select public.admin_archivar_cuenta_financiera(pg_temp.id('banco2'));
select throws_ok($$select public.admin_anular_pago(pg_temp.id('p6'), 'Error', gen_random_uuid())$$, 'P0001',
  'El ingreso del pago está en una cuenta archivada. Restáurala antes de anular el pago.', 'con la cuenta archivada la anulación se detiene');
select results_eq(
  $$select (select estado from public.pagos where id = pg_temp.id('p6')), pg_temp.pendiente(pg_temp.id('mateo_mar')),
      (select count(*)::int from public.aplicaciones_pago where pago_id = pg_temp.id('p6'))$$,
  $$values ('validado'::text, 4000, 1)$$,
  'si un paso falla no se compensa nada ni cambia el pago'
);

-- ─── Estados que no se anulan ──────────────────────────────────────────────
reset role;
insert into public.pagos (id, familia_id, origen, medio, importe_declarado_centavos, fecha_pago, estado, registrado_por, clave_operacion, area_id)
values ('99000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-0000000000f1', 'administracion', 'transferencia', 4000, '2024-01-12',
  'en_revision', 'a0000000-0000-4000-8000-000000000001', gen_random_uuid(), '0a000000-0000-4000-8000-000000000001');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_anular_pago('99000000-0000-4000-8000-0000000000e1', 'Error', gen_random_uuid())$$, 'P0001',
  'Solo se anula un pago validado. Un comprobante en revisión se observa.', 'un comprobante en revisión no se anula');
select throws_ok($$select public.admin_vista_anulacion_pago('99000000-0000-4000-8000-0000000000e1')$$, 'P0001',
  'Solo se anula un pago validado.', 'tampoco tiene vista previa de anulación');
select throws_ok($$select public.admin_anular_pago(gen_random_uuid(), 'Error', gen_random_uuid())$$, 'P0001', 'No existe ese pago.',
  'un pago inexistente se rechaza');

-- ─── Reporte, saldos y conciliación ────────────────────────────────────────
select pg_temp.guardar('reporte', public.admin_reporte_financiero('2024-01-31')::text);
select is((select count(*)::int from jsonb_array_elements(current_setting('prueba.reporte')::jsonb -> 'pagos_anulados') e
  where (e ->> 'id')::uuid in (pg_temp.id('p1'), pg_temp.id('p2'), pg_temp.id('p5'))), 3, 'el reporte lista los pagos anulados hasta el corte');
select is((select e ->> 'motivo' from jsonb_array_elements(current_setting('prueba.reporte')::jsonb -> 'pagos_anulados') e
  where (e ->> 'id')::uuid = pg_temp.id('p1')), 'Transferencia validada a la familia equivocada', 'con su motivo');
select is((select count(*)::int from jsonb_array_elements(current_setting('prueba.reporte')::jsonb -> 'pagos_sin_registrar') e
  where (e ->> 'id')::uuid in (pg_temp.id('p1'), pg_temp.id('p2'), pg_temp.id('p5'))), 0, 'un pago anulado no queda pendiente de registrar');
select is((current_setting('prueba.reporte')::jsonb -> 'totales' ->> 'pagos_descuadrados')::int, 0, 'el cotejo de caja sigue cuadrando');
select is((select (c ->> 'saldo')::int from jsonb_array_elements(current_setting('prueba.reporte')::jsonb -> 'cuentas') c
  where (c ->> 'id')::uuid = pg_temp.id('banco')), 0, 'el banco al corte no cuenta el pago anulado');
select is((select (e ->> 'estado') from jsonb_array_elements(current_setting('prueba.reporte')::jsonb -> 'movimientos') e
  where (e ->> 'id')::uuid = pg_temp.id('mov_p1')), 'revertido', 'el reporte conserva el ingreso original como revertido');
select is((select count(*)::int from public.saldos_familias('2024-12-31') s
  join public.pagos p on p.familia_id = s.familia_id where p.id = pg_temp.id('p1') and s.pagado >= 10000 + 5000 + 2000), 0,
  'el saldo de la familia no incluye el pago anulado');
select is((select count(*)::int from public.admin_posibles_duplicados() d
  where pg_temp.id('p1') in (d.pago_id, d.coincide_con)), 0, 'un pago anulado no aparece como posible repetido');

-- La familia ve su pago anulado con el recibo.
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select results_eq(
  $$select estado, recibo_numero from public.pagos where id = pg_temp.id('p1')$$,
  $$values ('anulado'::text, current_setting('prueba.recibo_p1')::int)$$,
  'la familia ve el pago anulado con su número de recibo'
);
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.pagos where id = pg_temp.id('p1')), 0, 'otra familia no ve el pago anulado');
reset role;

-- La numeración de recibos no se reutiliza.
select is((select count(*)::int from public.pagos where recibo_numero = current_setting('prueba.recibo_p1')::int), 1,
  'el número de recibo del pago anulado no se reutiliza');

select * from finish();
rollback;
