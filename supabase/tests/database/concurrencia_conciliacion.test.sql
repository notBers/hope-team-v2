-- T020: dos operadores registran o validan a la vez el mismo abono con claves
-- distintas. La familia se bloquea y el segundo ve el primero como
-- coincidencia. Las transacciones se confirman con dblink y se limpian.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(9);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.registro_cambios where detalle ->> 'familia_id' = '20210000-0000-4000-8000-0000000000f1';
    delete from public.pagos_confirmaciones where pago_id in (select id from public.pagos where familia_id = '20210000-0000-4000-8000-0000000000f1');
    delete from public.pagos where familia_id = '20210000-0000-4000-8000-0000000000f1';
    delete from public.familias where id = '20210000-0000-4000-8000-0000000000f1';
    set session_replication_role = origin;
  $sql$);
end;
$$;

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
-- Desde T027 D estas dos funciones son internas. Las sesiones de la prueba
-- las llaman directamente: se concede el permiso confirmado y se retira al final.
select extensions.dblink_exec('limpieza', $sql$grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated$sql$);
select extensions.dblink_exec(c, $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
from unnest(array['a', 'b']) as c;

select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$insert into public.familias (id, nombre) values ('20210000-0000-4000-8000-0000000000f1', 'Familia Concurrencia Conciliación')$sql$);

-- Escenario 1: el mismo abono registrado por dos operadores con claves distintas.
select set_config('prueba.recibo', (select valor::text from privado.contadores where clave = 'recibo'), true);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_registrar_pago('20210000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-77', '20210000-0000-4000-8000-000000000001')$sql$) as r (x uuid);
select extensions.dblink_send_query('b', $sql$select public.admin_registrar_pago('20210000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'trf 77', '20210000-0000-4000-8000-000000000002')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo registro espera a que el primero decida');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'el segundo registro no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Hay un pago parecido de esta familia', 'el segundo operador ve el pago recién registrado');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'rollback');
select results_eq(
  $$select count(*)::int, sum(importe_centavos)::int from public.pagos where familia_id = '20210000-0000-4000-8000-0000000000f1'$$,
  $$values (1, 6000)$$,
  'queda un solo pago de MXN 60'
);
select is((select valor from privado.contadores where clave = 'recibo'), current_setting('prueba.recibo')::int + 1,
  'el intento detenido no consume número de recibo');

-- Escenario 2: el segundo operador confirma con motivo; se registra después del primero.
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_registrar_pago('20210000-0000-4000-8000-0000000000f1', 4000, '2026-11-03', 'transferencia', null, '20210000-0000-4000-8000-000000000003')$sql$) as r (x uuid);
select extensions.dblink_send_query('b', $sql$select public.admin_registrar_pago('20210000-0000-4000-8000-0000000000f1', 4000, '2026-11-03', 'transferencia', null, '20210000-0000-4000-8000-000000000004', 'Dos hermanos pagaron por separado.')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la confirmación también espera');
select extensions.dblink_exec('a', 'commit');
select isnt((select x from extensions.dblink_get_result('b') as r (x uuid)), null, 'el pago confirmado se registra');
select * from extensions.dblink_get_result('b') as r (x uuid);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select k.coincide_con from public.pagos p join public.pagos_confirmaciones k on k.pago_id = p.id
    where p.clave_operacion = '20210000-0000-4000-8000-000000000004'$$,
  $$select array[id] from public.pagos where clave_operacion = '20210000-0000-4000-8000-000000000003'$$,
  'la confirmación enlaza el pago que el otro operador acababa de registrar'
);

-- Escenario 3: la misma clave enviada dos veces a la vez sigue devolviendo el mismo pago.
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_registrar_pago('20210000-0000-4000-8000-0000000000f1', 1500, '2026-11-04', 'efectivo', null, '20210000-0000-4000-8000-000000000005')$sql$) as r (x uuid);
select extensions.dblink_send_query('b', $sql$select public.admin_registrar_pago('20210000-0000-4000-8000-0000000000f1', 1500, '2026-11-04', 'efectivo', null, '20210000-0000-4000-8000-000000000005')$sql$);
select extensions.dblink_exec('a', 'commit');
select results_eq(
  $$select x from extensions.dblink_get_result('b') as r (x uuid)$$,
  $$select id from public.pagos where clave_operacion = '20210000-0000-4000-8000-000000000005'$$,
  'el doble clic devuelve el pago ya registrado'
);
select * from extensions.dblink_get_result('b') as r (x uuid);
select extensions.dblink_exec('b', 'commit');

select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$revoke execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) from authenticated$sql$);
select extensions.dblink_disconnect(c) from unnest(array['limpieza', 'a', 'b']) as c;
select * from finish();
rollback;
