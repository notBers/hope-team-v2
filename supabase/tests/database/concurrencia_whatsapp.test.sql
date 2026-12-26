-- T025: operaciones simultáneas sobre la cola de WhatsApp. Cada escenario
-- confirma sus transacciones mediante dblink. Usa números +599… con una
-- tarifa propia y una fecha de 2031 para que el libro de presupuesto empiece
-- vacío. La limpieza omite los disparadores que impiden borrar: solo la usa
-- esta prueba.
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
    delete from public.wa_intentos where envio_id in (select id from public.wa_envios where telefono like '+599%');
    delete from public.wa_estados where wamid like 'wamid.conc.%';
    delete from public.wa_envios where telefono like '+599%';
    delete from public.wa_presupuesto where mes >= '2031-01-01';
    delete from public.wa_tarifas where prefijo = '+599';
    set session_replication_role = origin;
    update public.wa_configuracion set alerta_centavos = 1500, tope_centavos = 2500, pausada = false, pausa_motivo = null where id;
  $sql$);
end;
$$;

select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$
  insert into public.wa_tarifas (mercado, prefijo, categoria, micros, vigente_desde, fuente_url, verificada_en, nota)
  values ('Prueba de concurrencia', '+599', 'service', 11300, '2031-01-01', 'https://business.whatsapp.com/products/platform-pricing', '2026-12-20', 'Dato de prueba');
  do $do$ begin
    perform public.servicio_wa_respuesta('whatsapp:consultas:conc-' || n || ':+5999000000' || n || ':0', '+5999000000' || n, null, null,
      jsonb_build_object('tipo', 'texto', 'texto', 'Prueba ' || n), '2031-03-10 15:00+00')
    from generate_series(1, 2) n;
  end $do$;
$sql$);

-- Escenario 1: dos procesos toman a la vez y se reparten los envíos. El
-- segundo espera a que el primero confirme la reserva del mes.
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
create temporary table toma_a as
  select * from extensions.dblink('a', $sql$select envio_id from public.servicio_wa_tomar(1, '2031-03-10 15:00:01+00') where telefono like '+599%'$sql$) as r (envio_id uuid);
select extensions.dblink_send_query('b', $sql$select envio_id from public.servicio_wa_tomar(10, '2031-03-10 15:00:01+00') where telefono like '+599%'$sql$);
select pg_sleep(0.3);
select extensions.dblink_exec('a', 'commit');
create temporary table toma_b as
  select * from extensions.dblink_get_result('b') as r (envio_id uuid);
select * from extensions.dblink_get_result('b') as r (envio_id uuid);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from toma_a), 1, 'el primer proceso toma un envío');
select is((select count(*)::int from toma_b), 1, 'el segundo toma el otro sin repetirlo');
select isnt((select envio_id from toma_a), (select envio_id from toma_b), 'cada envío lo toma un solo proceso');
select is((select reservado_micros from public.wa_presupuesto where mes = '2031-03-01' and simulado), 22600::bigint,
  'las dos reservas se suman en el libro sin perder ninguna');

-- Escenario 2: dos tomas con presupuesto para un solo mensaje.
select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$
  insert into public.wa_tarifas (mercado, prefijo, categoria, micros, vigente_desde, fuente_url, verificada_en, nota)
  values ('Prueba de concurrencia', '+599', 'service', 11300, '2031-01-01', 'https://business.whatsapp.com/products/platform-pricing', '2026-12-20', 'Dato de prueba');
  update public.wa_configuracion set alerta_centavos = 1, tope_centavos = 2 where id;
  do $do$ begin
    perform public.servicio_wa_respuesta('whatsapp:consultas:conc-' || n || ':+5999000000' || n || ':0', '+5999000000' || n, null, null,
      jsonb_build_object('tipo', 'texto', 'texto', 'Prueba ' || n), '2031-03-10 15:00+00')
    from generate_series(1, 2) n;
  end $do$;
$sql$);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select count(*)::int from public.servicio_wa_tomar(1, '2031-03-10 15:00:01+00') where telefono like '+599%'$sql$) as r (n integer);
select extensions.dblink_send_query('b', $sql$select count(*)::int from public.servicio_wa_tomar(10, '2031-03-10 15:00:01+00') where telefono like '+599%'$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda reserva espera al libro del mes');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select n from extensions.dblink_get_result('b') as r (n integer)$$, $$values (0)$$, 'y no reserva: el tope ya no alcanza');
select * from extensions.dblink_get_result('b') as r (n integer);
select extensions.dblink_exec('b', 'commit');
select results_eq($$select estado, count(*)::int from public.wa_envios where telefono like '+599%' group by estado order by estado$$,
  $$values ('enviando'::text, 1), ('omitido', 1)$$, 'sale uno y el otro queda omitido');
select is((select reservado_micros from public.wa_presupuesto where mes = '2031-03-01' and simulado), 11300::bigint, 'el libro nunca supera el tope');

-- Escenario 3: el mismo estado del webhook llega dos veces a la vez.
select extensions.dblink_exec('limpieza', $sql$
  update public.wa_envios set wamid = 'wamid.conc.1', estado = 'aceptado' where telefono like '+599%' and estado = 'enviando';
$sql$);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.servicio_wa_estado('wamid.conc.1', 'delivered', '2031-03-10 15:00:05+00', null, true, 'service', null)$sql$) as r (s text);
select extensions.dblink_send_query('b', $sql$select public.servicio_wa_estado('wamid.conc.1', 'delivered', '2031-03-10 15:00:05+00', null, true, 'service', null)$sql$);
select pg_sleep(0.3);
select extensions.dblink_exec('a', 'commit');
select results_eq($$select s from extensions.dblink_get_result('b') as r (s text)$$, $$values ('duplicado'::text)$$, 'el reenvío simultáneo se descarta');
select * from extensions.dblink_get_result('b') as r (s text);
select extensions.dblink_exec('b', 'commit');
select results_eq($$select estado, reserva_estado from public.wa_envios where wamid = 'wamid.conc.1'$$, $$values ('entregado'::text, 'consumida'::text)$$,
  'el envío se entrega una vez y consume su reserva una vez');

-- Escenario 4: dos procesos del webhook registran la misma entrada a la vez.
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.servicio_wa_entrada('wamid.conc.entrada', '+59990000009', 'text', 'saldo', null, now())$sql$) as r (nueva boolean);
select extensions.dblink_send_query('b', $sql$select public.servicio_wa_entrada('wamid.conc.entrada', '+59990000009', 'text', 'saldo', null, now())$sql$);
select pg_sleep(0.3);
select extensions.dblink_exec('a', 'commit');
select results_eq($$select nueva from extensions.dblink_get_result('b') as r (nueva boolean)$$, $$values (false)$$,
  'solo un proceso responde a una entrada repetida');
select * from extensions.dblink_get_result('b') as r (nueva boolean);
select extensions.dblink_exec('b', 'commit');
select extensions.dblink_exec('limpieza', $sql$
  set session_replication_role = replica;
  delete from public.wa_entradas where wamid = 'wamid.conc.entrada';
  set session_replication_role = origin;
$sql$);

select pg_temp.limpiar();
select extensions.dblink_disconnect(c) from unnest(array['limpieza', 'a', 'b']) as c;
select * from finish();
rollback;
