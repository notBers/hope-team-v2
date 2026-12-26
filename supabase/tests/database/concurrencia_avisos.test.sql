-- T010: operaciones simultáneas sobre avisos y la cola de envíos. Cada
-- escenario confirma sus transacciones mediante dblink y se limpia al final.
-- La limpieza omite los disparadores que impiden borrar: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(11);

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.envio_intentos where envio_id in (select id from public.envios where aviso_id::text like '9b000000-%');
    delete from public.cola_eventos where envio_id in (select id from public.envios where aviso_id::text like '9b000000-%');
    delete from public.envios where aviso_id::text like '9b000000-%';
    delete from public.aviso_destinatarios where aviso_id::text like '9b000000-%';
    delete from public.avisos where id::text like '9b000000-%';
    set session_replication_role = origin;
    update public.cola_envios set pausada = false, motivo = null where id;
  $sql$);
end;
$$;

create function pg_temp.como(p_conexion text) returns void language sql as $$
  select extensions.dblink_exec(p_conexion,
    $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
$$;

-- Aparta los envíos pendientes de otras pruebas para que no entren en el reparto.
select extensions.dblink_exec('limpieza', $sql$
  create temporary table apartados as
    select id, proximo_intento from public.envios where estado = 'pendiente';
  update public.envios set proximo_intento = now() + interval '1 year' where id in (select id from apartados);
$sql$);
select pg_temp.limpiar();
select pg_temp.como(c) from unnest(array['a', 'b']) as c;

-- Un borrador para toda la academia, creado y confirmado como administración.
select * from extensions.dblink('a', $sql$
  select public.admin_guardar_aviso('9b000000-0000-4000-8000-000000000001', 0, 'Concurrencia', 'Texto de prueba', 'academia', null)
$sql$) as r (version integer);

-- Escenario 1: doble publicación simultánea (doble clic o reintento de red).
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_publicar_aviso('9b000000-0000-4000-8000-000000000001', 1, array['a0000000-0000-4000-8000-0000000000f1'::uuid, 'b0000000-0000-4000-8000-0000000000f1'::uuid])$sql$) as r (n integer);
select extensions.dblink_send_query('b', $sql$select public.admin_publicar_aviso('9b000000-0000-4000-8000-000000000001', 1, array['a0000000-0000-4000-8000-0000000000f1'::uuid, 'b0000000-0000-4000-8000-0000000000f1'::uuid])$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda publicación espera a la primera');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select n from extensions.dblink_get_result('b') as r (n integer)$$, $$values (2)$$,
  'y devuelve el mismo resultado');
select * from extensions.dblink_get_result('b') as r (n integer);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.envios where aviso_id = '9b000000-0000-4000-8000-000000000001'), 2,
  'la doble publicación deja un envío por familia');

-- Escenario 2: dos procesos toman envíos a la vez y se los reparten.
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
create temporary table toma_a as
  select * from extensions.dblink('a', $sql$select envio_id, intento from public.admin_tomar_envios(1)$sql$) as r (envio_id uuid, intento integer);
create temporary table toma_b as
  select * from extensions.dblink('b', $sql$select envio_id, intento from public.admin_tomar_envios(10)$sql$) as r (envio_id uuid, intento integer);
select is((select count(*)::int from toma_a), 1, 'el primer proceso toma un envío');
select is((select count(*)::int from toma_b), 1, 'el segundo toma el otro sin esperar ni repetir');
select isnt((select envio_id from toma_a), (select envio_id from toma_b), 'cada envío lo toma un solo proceso');
select extensions.dblink_exec(c, 'commit') from unnest(array['a', 'b']) as c;
select is((select count(*)::int from public.envio_intentos where envio_id in (select envio_id from toma_a union all select envio_id from toma_b)), 2,
  'cada envío tiene un solo intento abierto');

-- Escenario 3: dos cierres simultáneos del mismo intento con resultados distintos.
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.admin_completar_envio(%L, 1, true, null)$sql$,
  (select envio_id from toma_a))) as r (estado text);
select extensions.dblink_send_query('b', format($sql$select public.admin_completar_envio(%L, 1, false, 'Fallo simulado')$sql$,
  (select envio_id from toma_a)));
select pg_sleep(0.3);
select extensions.dblink_exec('a', 'commit');
select throws_ok($$select * from extensions.dblink_get_result('b') as r (estado text)$$, null, null,
  'el segundo cierre del mismo intento se rechaza');
select * from extensions.dblink_get_result('b', false) as r (estado text);
select extensions.dblink_exec('b', 'rollback');
select results_eq(format($$select estado, intentos from public.envios where id = %L$$, (select envio_id from toma_a)),
  $$values ('enviado'::text, 1)$$, 'el envío queda entregado una sola vez');

-- Escenario 4: pausar mientras otro proceso toma envíos. La pausa espera a la
-- toma en curso; después de la pausa nadie toma nada.
select * from extensions.dblink('a', $sql$
  select public.admin_completar_envio(e.id, 1, false, 'Fallo simulado') from public.envios e
  where e.aviso_id = '9b000000-0000-4000-8000-000000000001' and e.estado = 'en_curso'
$sql$) as r (estado text);
select extensions.dblink_exec('limpieza', $sql$
  update public.envios set proximo_intento = now() where aviso_id = '9b000000-0000-4000-8000-000000000001' and estado = 'pendiente'
$sql$);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select count(*) from public.admin_tomar_envios(10)$sql$) as r (n bigint);
select extensions.dblink_send_query('b', $sql$select public.admin_pausar_cola(true, 'Pausa de prueba')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la pausa espera a la toma en curso');
select extensions.dblink_exec('a', 'rollback');
select * from extensions.dblink_get_result('b') as r (pausada boolean);
select * from extensions.dblink_get_result('b') as r (pausada boolean);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from extensions.dblink('a', $sql$select envio_id from public.admin_tomar_envios(10)$sql$) as r (envio_id uuid)), 0,
  'después de la pausa no se toma ningún envío');

select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$
  update public.envios e set proximo_intento = a.proximo_intento from apartados a where e.id = a.id and e.estado = 'pendiente';
$sql$);
select extensions.dblink_disconnect(c) from unnest(array['limpieza', 'a', 'b']) as c;

select * from finish();
rollback;
