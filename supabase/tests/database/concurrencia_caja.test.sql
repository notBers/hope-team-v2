-- T011: operaciones simultáneas sobre caja y banco. Cada escenario confirma
-- sus transacciones mediante dblink y se limpia al final. La limpieza omite los
-- disparadores que impiden borrar movimientos: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(19);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.registro_cambios
      where entidad_id in (select id from public.movimientos_financieros where cuenta_id::text like '99000000-%')
        or entidad_id::text like '99000000-%'
        or detalle ->> 'familia_id' = '99000000-0000-4000-8000-0000000000f1';
    delete from public.movimientos_financieros where cuenta_id::text like '99000000-%';
    delete from public.cuentas_financieras where id::text like '99000000-%';
    delete from public.pagos where familia_id = '99000000-0000-4000-8000-0000000000f1';
    delete from public.familias where id = '99000000-0000-4000-8000-0000000000f1';
    set session_replication_role = origin;
  $sql$);
end;
$$;

-- Familia con un pago en efectivo de MXN 60 y otro por transferencia de MXN
-- 100, ambos validados; una caja, un banco y una caja vacía.
create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.familias (id, nombre) values ('99000000-0000-4000-8000-0000000000f1', 'Familia Concurrencia Caja');
    insert into public.cuentas_financieras (id, nombre, tipo, area_id) values
      ('99000000-0000-4000-8000-0000000000c1', 'Caja concurrencia', 'caja', '0a000000-0000-4000-8000-000000000001'),
      ('99000000-0000-4000-8000-0000000000c2', 'Banco concurrencia', 'banco', '0a000000-0000-4000-8000-000000000001'),
      ('99000000-0000-4000-8000-0000000000c3', 'Caja vacía concurrencia', 'caja', '0a000000-0000-4000-8000-000000000001');
  $sql$);
  perform * from extensions.dblink('a', $sql$
    select public.admin_registrar_pago('99000000-0000-4000-8000-0000000000f1', 6000, '2025-03-03', 'efectivo', null, '99000000-0000-4000-8000-000000000201'),
      public.admin_registrar_pago('99000000-0000-4000-8000-0000000000f1', 10000, '2025-03-04', 'transferencia', null, '99000000-0000-4000-8000-000000000202')
  $sql$) as r (p1 uuid, p2 uuid);
end;
$$;

create function pg_temp.pago(p_clave text) returns uuid language sql as $$
  select id from public.pagos where clave_operacion = p_clave::uuid
$$;

-- Movimientos sin revertir y neto de un pago en caja o banco.
create function pg_temp.en_caja(p_pago uuid) returns table (vigentes integer, neto integer) language sql as $$
  select count(*) filter (where m.revierte_id is null
      and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id))::integer,
    coalesce(sum(m.importe_centavos), 0)::integer
  from public.movimientos_financieros m where m.pago_id = p_pago
$$;

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
-- Desde T027 D estas dos funciones son internas. Las sesiones de la prueba
-- las llaman directamente: se concede el permiso confirmado y se retira al final.
select extensions.dblink_exec('limpieza', $sql$grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated$sql$);
select extensions.dblink_exec(c, $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
from unnest(array['a', 'b']) as c;

-- Escenario 1: dos personas registran el mismo pago a la vez con claves distintas.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_registrar_pago_en_cuenta(%L, '99000000-0000-4000-8000-0000000000c1', '2025-03-03', gen_random_uuid())$sql$,
  pg_temp.pago('99000000-0000-4000-8000-000000000201'))) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_registrar_pago_en_cuenta(%L, '99000000-0000-4000-8000-0000000000c1', '2025-03-03', gen_random_uuid())$sql$,
  pg_temp.pago('99000000-0000-4000-8000-000000000201')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo registro del pago espera al primero');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'el segundo registro no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Este pago ya está registrado en caja o banco', 'el segundo registro ve el pago en caja');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select results_eq($$select * from pg_temp.en_caja(pg_temp.pago('99000000-0000-4000-8000-000000000201'))$$, $$values (1, 6000)$$,
  'el pago cuenta una sola vez');

-- Escenario 2: doble envío del mismo formulario (misma clave).
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_registrar_pago_en_cuenta(%L, '99000000-0000-4000-8000-0000000000c2', '2025-03-04', '99000000-0000-4000-8000-000000000301')$sql$,
  pg_temp.pago('99000000-0000-4000-8000-000000000202'))) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_registrar_pago_en_cuenta(%L, '99000000-0000-4000-8000-0000000000c2', '2025-03-04', '99000000-0000-4000-8000-000000000301')$sql$,
  pg_temp.pago('99000000-0000-4000-8000-000000000202')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el doble envío espera al primero');
select extensions.dblink_exec('a', 'commit');
select results_eq(
  $$select x from extensions.dblink_get_result('b') as r (x uuid)$$,
  $$select id from public.movimientos_financieros where clave_operacion = '99000000-0000-4000-8000-000000000301'$$,
  'el doble envío devuelve el movimiento ya registrado'
);
select * from extensions.dblink_get_result('b') as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select results_eq($$select * from pg_temp.en_caja(pg_temp.pago('99000000-0000-4000-8000-000000000202'))$$, $$values (1, 10000)$$,
  'la transferencia entra una sola vez');

-- Escenario 3: dos correcciones simultáneas del mismo gasto.
select pg_temp.preparar();
select extensions.dblink_exec('limpieza', $sql$
  select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', false);
  set role authenticated;
  select public.admin_registrar_movimiento('99000000-0000-4000-8000-0000000000c1', 'gasto', '2025-03-05', 'Balones', null, 3000, '99000000-0000-4000-8000-000000000401');
  reset role;
$sql$);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_corregir_movimiento((select id from public.movimientos_financieros where clave_operacion = '99000000-0000-4000-8000-000000000401'),
  'Importe equivocado', true, '99000000-0000-4000-8000-0000000000c1', 'gasto', '2025-03-05', 'Balones', null, 3200, gen_random_uuid())$sql$) as r (x uuid);
select extensions.dblink_send_query('b', $sql$select public.admin_corregir_movimiento((select id from public.movimientos_financieros where clave_operacion = '99000000-0000-4000-8000-000000000401'),
  'No era de la caja', false, null, null, null, null, null, null, gen_random_uuid())$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda corrección espera a la primera');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'la segunda corrección no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Este movimiento ya fue corregido', 'la segunda corrección ve la primera');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select count(*)::integer, sum(importe_centavos)::integer from public.movimientos_financieros where cuenta_id = '99000000-0000-4000-8000-0000000000c1'$$,
  $$values (3, -3200)$$,
  'queda una reversión y un reemplazo: la caja resta MXN 32'
);

-- Escenario 4: se corrige la cuenta de un pago mientras otra persona lo vuelve a registrar.
select pg_temp.preparar();
select * from extensions.dblink('limpieza', format($sql$
  select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', false);
  set role authenticated;
  select public.admin_registrar_pago_en_cuenta(%L, '99000000-0000-4000-8000-0000000000c1', '2025-03-03', '99000000-0000-4000-8000-000000000501')::text;
$sql$, pg_temp.pago('99000000-0000-4000-8000-000000000201'))) as r (x text);
select extensions.dblink_exec('limpieza', 'reset role');
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_corregir_movimiento((select id from public.movimientos_financieros where clave_operacion = '99000000-0000-4000-8000-000000000501'),
  'Fue a la caja vacía', true, '99000000-0000-4000-8000-0000000000c3', null, '2025-03-03', null, null, null, gen_random_uuid())$sql$) as r (x uuid);
select extensions.dblink_send_query('b', format($sql$select public.admin_registrar_pago_en_cuenta(%L, '99000000-0000-4000-8000-0000000000c1', '2025-03-03', gen_random_uuid())$sql$,
  pg_temp.pago('99000000-0000-4000-8000-000000000201')));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el nuevo registro espera a la corrección del pago');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'el nuevo registro no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Este pago ya está registrado en caja o banco', 'el nuevo registro ve el reemplazo');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select results_eq($$select * from pg_temp.en_caja(pg_temp.pago('99000000-0000-4000-8000-000000000201'))$$, $$values (1, 6000)$$,
  'tras la corrección el pago sigue contando una sola vez');

-- Escenario 5: archivar una caja mientras se registra su primer ingreso.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_registrar_movimiento('99000000-0000-4000-8000-0000000000c3', 'ingreso', '2025-03-06', 'Fondo inicial', null, 2000, gen_random_uuid())$sql$) as r (x uuid);
select extensions.dblink_send_query('b', $sql$select public.admin_archivar_cuenta_financiera('99000000-0000-4000-8000-0000000000c3')::text$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el archivo espera al movimiento en curso');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'el archivo no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Solo se archiva con saldo cero', 'el archivo ve el saldo nuevo');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is((select archivado_en from public.cuentas_financieras where id = '99000000-0000-4000-8000-0000000000c3'), null,
  'no queda archivada una cuenta con dinero');

select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$revoke execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) from authenticated$sql$);
select extensions.dblink_disconnect(c) from unnest(array['limpieza', 'a', 'b']) as c;

select * from finish();
rollback;
