-- T021: operaciones simultáneas de saldo a favor, anulación, aplicación manual
-- y registro en caja. Cada escenario confirma sus transacciones mediante
-- dblink y se limpia al final. La limpieza omite los disparadores que impiden
-- borrar movimientos: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(25);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.registro_cambios
      where alumno_id in ('96000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000a2')
        or detalle ->> 'familia_id' = '96000000-0000-4000-8000-0000000000f1'
        or entidad_id in (select id from public.pagos where familia_id = '96000000-0000-4000-8000-0000000000f1')
        or entidad_id in (select id from public.movimientos_financieros where cuenta_id = '96000000-0000-4000-8000-0000000000d1');
    delete from public.movimientos_financieros where cuenta_id = '96000000-0000-4000-8000-0000000000d1';
    delete from public.cuentas_financieras where id = '96000000-0000-4000-8000-0000000000d1';
    delete from public.aplicaciones_pago where pago_id in (select id from public.pagos where familia_id = '96000000-0000-4000-8000-0000000000f1');
    delete from public.pagos where familia_id = '96000000-0000-4000-8000-0000000000f1';
    delete from public.operaciones_saldo where cargo_id in (select id from public.cargos
      where alumno_id in ('96000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000a2'));
    delete from public.cargos where alumno_id in ('96000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000a2');
    delete from public.matricula_planes where matricula_id in ('96000000-0000-4000-8000-0000000000e1', '96000000-0000-4000-8000-0000000000e2');
    delete from public.matriculas where id in ('96000000-0000-4000-8000-0000000000e1', '96000000-0000-4000-8000-0000000000e2');
    delete from public.familia_alumnos where familia_id = '96000000-0000-4000-8000-0000000000f1';
    delete from public.alumnos where id in ('96000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000a2');
    delete from public.familias where id = '96000000-0000-4000-8000-0000000000f1';
    delete from public.tarifas where plan_id = '96000000-0000-4000-8000-0000000000b1';
    delete from public.planes where id = '96000000-0000-4000-8000-0000000000b1';
    set session_replication_role = origin;
  $sql$);
end;
$$;

-- Familia con dos alumnos, plan de MXN 60 desde enero, un banco y un pago
-- validado de MXN 60 sin aplicar: crédito para un solo cargo.
create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.familias (id, nombre) values ('96000000-0000-4000-8000-0000000000f1', 'Familia Concurrencia Saldo');
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
    select x.id, x.nombres, 'Saldo', c.id from (values
      ('96000000-0000-4000-8000-0000000000a1'::uuid, 'Ana'), ('96000000-0000-4000-8000-0000000000a2'::uuid, 'Bruno')) x (id, nombres)
    cross join public.categorias c where c.nombre = 'Prueba Juvenil';
    insert into public.familia_alumnos (familia_id, alumno_id) values
      ('96000000-0000-4000-8000-0000000000f1', '96000000-0000-4000-8000-0000000000a1'),
      ('96000000-0000-4000-8000-0000000000f1', '96000000-0000-4000-8000-0000000000a2');
    insert into public.matriculas (id, alumno_id)
    select x.id, x.alumno from (values
      ('96000000-0000-4000-8000-0000000000e1'::uuid, '96000000-0000-4000-8000-0000000000a1'::uuid),
      ('96000000-0000-4000-8000-0000000000e2'::uuid, '96000000-0000-4000-8000-0000000000a2'::uuid)) x (id, alumno);
    insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('96000000-0000-4000-8000-0000000000b1', 'Plan de concurrencia de saldo', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
    insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('96000000-0000-4000-8000-0000000000b1', 6000, '2026-01-01');
    insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde) values
      ('96000000-0000-4000-8000-0000000000c1', '96000000-0000-4000-8000-0000000000e1', '96000000-0000-4000-8000-0000000000b1', '2026-01-01'),
      ('96000000-0000-4000-8000-0000000000c2', '96000000-0000-4000-8000-0000000000e2', '96000000-0000-4000-8000-0000000000b1', '2026-01-01');
    insert into public.cuentas_financieras (id, nombre, tipo, area_id) values ('96000000-0000-4000-8000-0000000000d1', 'Banco de concurrencia de saldo', 'banco', '0a000000-0000-4000-8000-000000000001');
  $sql$);
  perform * from extensions.dblink('a', $sql$
    select public.admin_registrar_pago('96000000-0000-4000-8000-0000000000f1', 6000, '2026-01-02', 'transferencia', 'CONC-SALDO', '96000000-0000-4000-8000-000000000201')
  $sql$) as r (p uuid);
end;
$$;

create function pg_temp.pago() returns uuid language sql as $$
  select id from public.pagos where clave_operacion = '96000000-0000-4000-8000-000000000201'
$$;
create function pg_temp.cargo(p_clave text) returns uuid language sql as $$
  select id from public.cargos where clave_operacion = p_clave::uuid
$$;

-- Lo aplicado nunca supera lo validado ni el importe de los cargos, y un pago
-- anulado no conserva aplicaciones netas.
create function pg_temp.inconsistencias() returns integer language sql as $$
  select (
    select count(*) from public.pagos p
    where p.familia_id = '96000000-0000-4000-8000-0000000000f1'
      and ((select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.pago_id = p.id) > coalesce(p.importe_centavos, 0)
        or (p.estado = 'anulado' and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.pago_id = p.id) <> 0))
  )::int + (
    select count(*) from public.cargos c
    where c.alumno_id in ('96000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000a2')
      and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id) not between 0 and c.importe_centavos
  )::int
$$;

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
-- Desde T027 D estas dos funciones son internas. Las sesiones de la prueba
-- las llaman directamente: se concede el permiso confirmado y se retira al final.
select extensions.dblink_exec('limpieza', $sql$grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated$sql$);
select extensions.dblink_exec(c, $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
from unnest(array['a', 'b']) as c;

-- Escenario 1: dos cargos de la misma familia emitidos a la vez con un solo crédito.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '96000000-0000-4000-8000-000000000301')$sql$) as r (x uuid);
select extensions.dblink_send_query('b', $sql$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c2', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '96000000-0000-4000-8000-000000000302')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda emisión espera al crédito bloqueado');
select extensions.dblink_exec('a', 'commit');
select * from extensions.dblink_get_result('b') as r (x uuid);
select * from extensions.dblink_get_result('b') as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select estado, aplicado_centavos from public.operaciones_saldo
    where cargo_id in (pg_temp.cargo('96000000-0000-4000-8000-000000000301'), pg_temp.cargo('96000000-0000-4000-8000-000000000302'))
    order by aplicado_centavos desc$$,
  $$values ('aplicado'::text, 6000), ('sin_saldo'::text, 0)$$,
  'el crédito cubre un solo cargo y el otro queda pendiente'
);
select is(pg_temp.inconsistencias(), 0, 'el crédito no se consume dos veces');

-- Escenario 2: doble envío del mismo reintento de saldo. Ana toma el crédito,
-- Bruno queda pendiente y llega un pago nuevo.
select pg_temp.preparar();
select * from extensions.dblink('a', $sql$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '96000000-0000-4000-8000-000000000310')$sql$) as r (x uuid);
select * from extensions.dblink('a', $sql$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c2', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '96000000-0000-4000-8000-000000000311')$sql$) as r (x uuid);
select * from extensions.dblink('a', $sql$select public.admin_registrar_pago('96000000-0000-4000-8000-0000000000f1', 6000, '2026-01-09', 'efectivo', 'CONC-2', gen_random_uuid())$sql$) as r (x uuid);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_aplicar_saldo(%L, '96000000-0000-4000-8000-000000000401')$sql$,
  pg_temp.cargo('96000000-0000-4000-8000-000000000311'))) as r (x jsonb);
select extensions.dblink_send_query('b', format($sql$select public.admin_aplicar_saldo(%L, '96000000-0000-4000-8000-000000000401')$sql$,
  pg_temp.cargo('96000000-0000-4000-8000-000000000311')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo reintento espera al primero');
select extensions.dblink_exec('a', 'commit');
select is((select x ->> 'estado' from extensions.dblink_get_result('b') as r (x jsonb)), 'aplicado',
  'el segundo reintento devuelve el resultado del primero');
select * from extensions.dblink_get_result('b') as r (x jsonb);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.aplicaciones_pago where cargo_id = pg_temp.cargo('96000000-0000-4000-8000-000000000311')), 1,
  'el doble clic deja una sola aplicación');

-- Escenario 3: emisión con saldo y anulación del pago a la vez (emisión primero).
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '96000000-0000-4000-8000-000000000321')$sql$) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_anular_pago(%L, 'Validado por error', gen_random_uuid())$sql$, pg_temp.pago()));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la anulación espera a la emisión que usa el crédito');
select extensions.dblink_exec('a', 'commit');
select is((select (x ->> 'reabierto_centavos')::int from extensions.dblink_get_result('b') as r (x jsonb)), 6000,
  'la anulación ve y compensa la aplicación automática');
select * from extensions.dblink_get_result('b') as r (x jsonb);
select extensions.dblink_exec('b', 'commit');
select is((select importe_centavos - coalesce((select sum(importe_centavos) from public.aplicaciones_pago where cargo_id = c.id), 0)::int
  from public.cargos c where c.id = pg_temp.cargo('96000000-0000-4000-8000-000000000321')), 6000, 'el cargo vuelve a quedar pendiente');
select is(pg_temp.inconsistencias(), 0, 'no queda crédito de un pago anulado aplicado');

-- Escenario 4: anulación primero y emisión después.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_anular_pago(%L, 'Validado por error', gen_random_uuid())$sql$, pg_temp.pago())) as r (x jsonb);
select extensions.dblink_send_query('b', $sql$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '96000000-0000-4000-8000-000000000331')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la emisión espera a la anulación del crédito');
select extensions.dblink_exec('a', 'commit');
select * from extensions.dblink_get_result('b') as r (x uuid);
select * from extensions.dblink_get_result('b') as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select is((select estado from public.operaciones_saldo where cargo_id = pg_temp.cargo('96000000-0000-4000-8000-000000000331')), 'sin_saldo',
  'la emisión no usa el crédito del pago anulado');
select is(pg_temp.inconsistencias(), 0, 'sin aplicaciones de un pago anulado');

-- Escenario 5: registro en caja y anulación a la vez (registro primero).
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_registrar_pago_en_cuenta(%L, '96000000-0000-4000-8000-0000000000d1', '2026-01-03', gen_random_uuid())$sql$, pg_temp.pago())) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_anular_pago(%L, 'Validado por error', gen_random_uuid())$sql$, pg_temp.pago()));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la anulación espera al registro en el banco');
select extensions.dblink_exec('a', 'commit');
select is((select x ->> 'caja_estado' from extensions.dblink_get_result('b') as r (x jsonb)), 'vigente', 'la anulación ve el ingreso recién registrado');
select * from extensions.dblink_get_result('b') as r (x jsonb);
select extensions.dblink_exec('b', 'commit');
select is((select sum(importe_centavos)::int from public.movimientos_financieros where cuenta_id = '96000000-0000-4000-8000-0000000000d1'), 0,
  'el ingreso se revierte y el banco queda en cero');

-- Escenario 6: anulación primero y registro en caja después.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_anular_pago(%L, 'Validado por error', gen_random_uuid())$sql$, pg_temp.pago())) as r (x jsonb);
select extensions.dblink_send_query('b', format($sql$select public.admin_registrar_pago_en_cuenta(%L, '96000000-0000-4000-8000-0000000000d1', '2026-01-03', gen_random_uuid())$sql$, pg_temp.pago()));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el registro en el banco espera a la anulación');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'el registro no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Solo un pago validado entra en caja o banco', 'el registro ve el pago anulado');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'commit');

-- Escenario 7: dos anulaciones a la vez con la misma clave y con claves distintas.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_anular_pago(%L, 'Doble', '96000000-0000-4000-8000-000000000501')$sql$, pg_temp.pago())) as r (x jsonb);
select extensions.dblink_send_query('b', format($sql$select public.admin_anular_pago(%L, 'Doble', '96000000-0000-4000-8000-000000000501')$sql$, pg_temp.pago()));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda anulación espera a la primera');
select extensions.dblink_exec('a', 'commit');
select is((select x ->> 'motivo' from extensions.dblink_get_result('b') as r (x jsonb)), 'Doble', 'con la misma clave devuelve la anulación ya hecha');
select * from extensions.dblink_get_result('b') as r (x jsonb);
select extensions.dblink_exec('b', 'commit');

-- Escenario 8: aplicación manual y anulación a la vez (aplicación primero).
select pg_temp.preparar();
select * from extensions.dblink('a', $sql$select public.admin_emitir_cargo('96000000-0000-4000-8000-0000000000c2', '2025-12-01', '2025-12-31', '2025-12-05', 6000, 'Antes del plan', '96000000-0000-4000-8000-000000000341')$sql$) as r (x uuid);
-- El cargo de diciembre ya tomó el crédito: se libera para aplicarlo a mano.
select * from extensions.dblink('a', format($sql$select public.admin_corregir_aplicacion(id, 'Liberar', gen_random_uuid()) from public.aplicaciones_pago where cargo_id = %L$sql$,
  pg_temp.cargo('96000000-0000-4000-8000-000000000341'))) as r (x uuid);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_aplicar_pago(%L, %L, 2500, gen_random_uuid())$sql$,
  pg_temp.pago(), pg_temp.cargo('96000000-0000-4000-8000-000000000341'))) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_anular_pago(%L, 'Validado por error', gen_random_uuid())$sql$, pg_temp.pago()));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la anulación espera a la aplicación manual');
select extensions.dblink_exec('a', 'commit');
select is((select (x ->> 'reabierto_centavos')::int from extensions.dblink_get_result('b') as r (x jsonb)), 2500,
  'la anulación compensa la aplicación manual recién hecha');
select * from extensions.dblink_get_result('b') as r (x jsonb);
select extensions.dblink_exec('b', 'commit');
select is(pg_temp.inconsistencias(), 0, 'el pago anulado queda sin aplicaciones netas');

select pg_temp.limpiar();
select is((select count(*)::int from public.familias where id = '96000000-0000-4000-8000-0000000000f1'), 0, 'la prueba no deja datos');

select extensions.dblink_exec('limpieza', $sql$revoke execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) from authenticated$sql$);
select * from finish();
rollback;
