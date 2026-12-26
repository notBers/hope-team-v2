-- T006: operaciones simultáneas sobre pagos y cargos. Cada escenario confirma
-- sus transacciones mediante dblink y se limpia al final. La limpieza omite los
-- disparadores que impiden borrar movimientos: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(23);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.registro_cambios
      where alumno_id = '97000000-0000-4000-8000-0000000000a1'
        or detalle ->> 'familia_id' = '97000000-0000-4000-8000-0000000000f1';
    delete from public.aplicaciones_pago where pago_id in (select id from public.pagos where familia_id = '97000000-0000-4000-8000-0000000000f1');
    delete from public.pagos where familia_id = '97000000-0000-4000-8000-0000000000f1';
    delete from public.operaciones_saldo where cargo_id in (select id from public.cargos where alumno_id = '97000000-0000-4000-8000-0000000000a1');
    delete from public.cargos where alumno_id = '97000000-0000-4000-8000-0000000000a1';
    delete from public.matricula_planes where matricula_id = '97000000-0000-4000-8000-0000000000e1';
    delete from public.matriculas where id = '97000000-0000-4000-8000-0000000000e1';
    delete from public.familia_alumnos where familia_id = '97000000-0000-4000-8000-0000000000f1';
    delete from public.familia_miembros where familia_id = '97000000-0000-4000-8000-0000000000f1';
    delete from public.alumnos where id = '97000000-0000-4000-8000-0000000000a1';
    delete from public.familias where id = '97000000-0000-4000-8000-0000000000f1';
    delete from public.tarifas where plan_id = '97000000-0000-4000-8000-0000000000b1';
    delete from public.planes where id = '97000000-0000-4000-8000-0000000000b1';
    delete from storage.objects where bucket_id = 'comprobantes-pagos' and name like '97000000-0000-4000-8000-0000000000f1/%';
    set session_replication_role = origin;
  $sql$);
end;
$$;

-- Familia con un alumno, plan de MXN 60 desde enero, cargos de enero y
-- febrero y un pago validado de MXN 100. Carrera es su representante.
create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.familias (id, nombre) values ('97000000-0000-4000-8000-0000000000f1', 'Familia Concurrencia');
    insert into public.familia_miembros (familia_id, user_id) values ('97000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000002');
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
    select '97000000-0000-4000-8000-0000000000a1', 'Concurrencia', 'Pagos', id from public.categorias where nombre = 'Prueba Juvenil';
    insert into public.familia_alumnos (familia_id, alumno_id) values ('97000000-0000-4000-8000-0000000000f1', '97000000-0000-4000-8000-0000000000a1');
    insert into public.matriculas (id, alumno_id)
    select '97000000-0000-4000-8000-0000000000e1', '97000000-0000-4000-8000-0000000000a1';
    insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('97000000-0000-4000-8000-0000000000b1', 'Plan de concurrencia de pagos', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
    insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('97000000-0000-4000-8000-0000000000b1', 6000, '2026-01-01');
    insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
    values ('97000000-0000-4000-8000-0000000000c1', '97000000-0000-4000-8000-0000000000e1', '97000000-0000-4000-8000-0000000000b1', '2026-01-01');
  $sql$);
  perform * from extensions.dblink('a', $sql$
    select public.admin_emitir_cargo('97000000-0000-4000-8000-0000000000c1', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '97000000-0000-4000-8000-000000000101'),
      public.admin_emitir_cargo('97000000-0000-4000-8000-0000000000c1', '2026-02-01', '2026-02-28', '2026-02-05', null, null, '97000000-0000-4000-8000-000000000102'),
      public.admin_registrar_pago('97000000-0000-4000-8000-0000000000f1', 10000, '2026-01-02', 'transferencia', null, '97000000-0000-4000-8000-000000000201'),
      public.admin_registrar_pago('97000000-0000-4000-8000-0000000000f1', 6000, '2026-01-03', 'efectivo', null, '97000000-0000-4000-8000-000000000202')
  $sql$) as r (c1 uuid, c2 uuid, p1 uuid, p2 uuid);
end;
$$;

create function pg_temp.cargo(p_clave text) returns uuid language sql as $$
  select id from public.cargos where clave_operacion = p_clave::uuid
$$;
create function pg_temp.pago(p_clave text) returns uuid language sql as $$
  select id from public.pagos where clave_operacion = p_clave::uuid
$$;

-- Lo aplicado nunca supera lo validado ni el importe de los cargos.
create function pg_temp.sobreaplicado() returns integer language sql as $$
  select (
    select count(*) from public.pagos p
    where p.familia_id = '97000000-0000-4000-8000-0000000000f1'
      and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.pago_id = p.id) > coalesce(p.importe_centavos, 0)
  )::int + (
    select count(*) from public.cargos c
    where c.alumno_id = '97000000-0000-4000-8000-0000000000a1'
      and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id) > c.importe_centavos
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

-- Escenario 1: doble envío del registro de un pago con la misma clave.
select pg_temp.preparar();
select set_config('prueba.recibo', (select valor::text from privado.contadores where clave = 'recibo'), true);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_registrar_pago('97000000-0000-4000-8000-0000000000f1', 2500, '2026-01-04', 'transferencia', 'DOBLE', '97000000-0000-4000-8000-000000000301')$sql$) as r (x uuid);
select extensions.dblink_send_query('b', $sql$select public.admin_registrar_pago('97000000-0000-4000-8000-0000000000f1', 2500, '2026-01-04', 'transferencia', 'DOBLE', '97000000-0000-4000-8000-000000000301')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo envío del pago espera al primero');
select extensions.dblink_exec('a', 'commit');
select results_eq(
  $$select x from extensions.dblink_get_result('b') as r (x uuid)$$,
  $$select pg_temp.pago('97000000-0000-4000-8000-000000000301')$$,
  'el segundo envío devuelve el pago ya registrado'
);
select * from extensions.dblink_get_result('b') as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.pagos where clave_operacion = '97000000-0000-4000-8000-000000000301'), 1,
  'dos intentos simultáneos con la misma clave registran un solo pago');
select is((select valor from privado.contadores where clave = 'recibo'), current_setting('prueba.recibo')::int + 1,
  'el intento repetido no consume un número de recibo');

-- Escenario 2: doble envío de la misma aplicación.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_aplicar_pago(%L, %L, 6000, '97000000-0000-4000-8000-000000000401')$sql$,
  pg_temp.pago('97000000-0000-4000-8000-000000000201'), pg_temp.cargo('97000000-0000-4000-8000-000000000101'))) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_aplicar_pago(%L, %L, 6000, '97000000-0000-4000-8000-000000000401')$sql$,
  pg_temp.pago('97000000-0000-4000-8000-000000000201'), pg_temp.cargo('97000000-0000-4000-8000-000000000101')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda aplicación espera a la primera');
select extensions.dblink_exec('a', 'commit');
select results_eq(
  $$select x from extensions.dblink_get_result('b') as r (x uuid)$$,
  $$select id from public.aplicaciones_pago where clave_operacion = '97000000-0000-4000-8000-000000000401'$$,
  'la segunda aplicación devuelve la ya registrada'
);
select * from extensions.dblink_get_result('b') as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select count(*)::int, sum(importe_centavos)::int from public.aplicaciones_pago where pago_id = pg_temp.pago('97000000-0000-4000-8000-000000000201')$$,
  $$values (1, 6000)$$,
  'el doble clic deja una sola aplicación de MXN 60'
);

-- Escenario 3: el mismo crédito aplicado a dos cargos a la vez con claves distintas.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_aplicar_pago(%L, %L, 6000, gen_random_uuid())$sql$,
  pg_temp.pago('97000000-0000-4000-8000-000000000201'), pg_temp.cargo('97000000-0000-4000-8000-000000000101'))) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_aplicar_pago(%L, %L, 6000, gen_random_uuid())$sql$,
  pg_temp.pago('97000000-0000-4000-8000-000000000201'), pg_temp.cargo('97000000-0000-4000-8000-000000000102')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la aplicación al segundo cargo espera a la primera');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'la segunda aplicación no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'El pago solo tiene \$40\.00 disponibles', 'la segunda aplicación ve los MXN 40 restantes');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select is(pg_temp.sobreaplicado(), 0, 'el crédito no se aplica dos veces');

-- Escenario 4: dos pagos distintos aplicados a la vez al mismo cargo.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_aplicar_pago(%L, %L, 6000, gen_random_uuid())$sql$,
  pg_temp.pago('97000000-0000-4000-8000-000000000201'), pg_temp.cargo('97000000-0000-4000-8000-000000000101'))) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_aplicar_pago(%L, %L, 6000, gen_random_uuid())$sql$,
  pg_temp.pago('97000000-0000-4000-8000-000000000202'), pg_temp.cargo('97000000-0000-4000-8000-000000000101')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo pago espera al cargo bloqueado');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'el segundo pago no se aplica');
select matches(extensions.dblink_error_message('b'), 'El cargo ya está pagado', 'el segundo pago ve el cargo pagado');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select is(pg_temp.sobreaplicado(), 0, 'el cargo no se paga dos veces');

-- Escenario 5: anular un cargo mientras se le aplica un pago.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_aplicar_pago(%L, %L, 3000, gen_random_uuid())$sql$,
  pg_temp.pago('97000000-0000-4000-8000-000000000201'), pg_temp.cargo('97000000-0000-4000-8000-000000000101'))) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_anular_cargo(%L, 'Error')$sql$, pg_temp.cargo('97000000-0000-4000-8000-000000000101')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la anulación espera a la aplicación en curso');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'la anulación no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'El cargo tiene pagos aplicados', 'la anulación ve el pago aplicado');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is(
  (select count(*)::int from public.cargos c join public.aplicaciones_pago a on a.cargo_id = c.id
   where c.alumno_id = '97000000-0000-4000-8000-0000000000a1' and c.anulado_en is not null),
  0, 'no queda un cargo anulado con pagos aplicados'
);

-- Escenario 6: la familia envía dos veces el mismo comprobante a la vez.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'reset role') from unnest(array['a', 'b']) as c;
select extensions.dblink_exec(c, 'set role service_role') from unnest(array['a', 'b']) as c;
select extensions.dblink_exec('limpieza', $sql$
  insert into storage.objects (bucket_id, name, metadata) values
    ('comprobantes-pagos', '97000000-0000-4000-8000-0000000000f1/97000000-0000-4000-8000-000000000501.pdf', '{"mimetype":"application/pdf","size":1024}'),
    ('comprobantes-pagos', '97000000-0000-4000-8000-0000000000f1/97000000-0000-4000-8000-000000000502.pdf', '{"mimetype":"application/pdf","size":1024}')
$sql$);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select pago_id, nuevo from public.familia_registrar_comprobante('c0000000-0000-4000-8000-000000000002',
  '97000000-0000-4000-8000-0000000000f1', '97000000-0000-4000-8000-0000000000f1/97000000-0000-4000-8000-000000000501.pdf', 'a.pdf', 4000, '2026-01-05', null,
  '97000000-0000-4000-8000-000000000601', repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$sql$) as r (x uuid, nuevo boolean);
select extensions.dblink_send_query('b', $sql$select pago_id, nuevo from public.familia_registrar_comprobante('c0000000-0000-4000-8000-000000000002',
  '97000000-0000-4000-8000-0000000000f1', '97000000-0000-4000-8000-0000000000f1/97000000-0000-4000-8000-000000000502.pdf', 'a.pdf', 4000, '2026-01-05', null,
  '97000000-0000-4000-8000-000000000601', repeat('a', 64), '0a000000-0000-4000-8000-000000000001')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo comprobante espera al primero');
select extensions.dblink_exec('a', 'commit');
select results_eq(
  $$select x, nuevo from extensions.dblink_get_result('b') as r (x uuid, nuevo boolean)$$,
  $$select pg_temp.pago('97000000-0000-4000-8000-000000000601'), false$$,
  'el segundo comprobante devuelve el pago ya registrado'
);
select * from extensions.dblink_get_result('b') as r (x uuid, nuevo boolean);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.pagos where clave_operacion = '97000000-0000-4000-8000-000000000601'), 1,
  'el doble envío del comprobante registra un solo pago');

select pg_temp.limpiar();
select is((select count(*)::int from public.familias where id = '97000000-0000-4000-8000-0000000000f1'), 0, 'la prueba no deja datos');

select extensions.dblink_exec('limpieza', $sql$revoke execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) from authenticated$sql$);
select * from finish();
rollback;
