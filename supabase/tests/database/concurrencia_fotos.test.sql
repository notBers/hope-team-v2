-- T019: dos cargas simultáneas de la foto del mismo alumno, y una carga
-- mientras la familia la retira. El bloqueo del alumno ordena las operaciones:
-- siempre queda como máximo una foto vigente y cada objeto reemplazado se
-- devuelve una vez para eliminarlo. Cada escenario confirma con dblink.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(10);

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
select extensions.dblink_exec('limpieza', $sql$set storage.allow_delete_query = 'true'$sql$);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    delete from public.registro_cambios where entidad = 'foto' and alumno_id = 'a0000000-0000-4000-8000-0000000000a1';
    delete from public.fotos_perfil where alumno_id = 'a0000000-0000-4000-8000-0000000000a1';
    delete from storage.objects where bucket_id = 'fotos-perfil' and name like 'a0000000-0000-4000-8000-0000000000a1/99000000-%';
  $sql$);
end;
$$;

create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into storage.objects (bucket_id, name, metadata)
    select 'fotos-perfil', 'a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-00000000c00' || n || '.jpg',
      '{"mimetype":"image/jpeg","size":2048}'
    from generate_series(1, 3) n;
  $sql$);
end;
$$;

-- Registro desde el servidor de la foto n de Mateo por la familia Andrade.
create function pg_temp.carga(n int) returns text language sql as $$
  select format($q$select coalesce(ruta_anterior, '-') from public.familia_registrar_foto('a0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-00000000c00%s.jpg', 480, 640)$q$, n)
$$;

-- Escenario 1: dos cargas simultáneas sobre una foto vigente.
select pg_temp.preparar();
select extensions.dblink_exec(c, 'set role service_role') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', pg_temp.carga(1)) as r (x text);
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', pg_temp.carga(2)) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', pg_temp.carga(3));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda carga espera a la primera');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select x from extensions.dblink_get_result('b', false) as r (x text)$$,
  $$values ('a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-00000000c002.jpg'::text)$$,
  'la segunda carga sustituye la que terminó primero');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select right(ruta, 8), estado from public.fotos_perfil where alumno_id = 'a0000000-0000-4000-8000-0000000000a1' order by ruta$$,
  $$values ('c001.jpg'::text, 'sustituida'::text), ('c002.jpg', 'sustituida'), ('c003.jpg', 'vigente')$$,
  'queda vigente la última carga y las demás sustituidas');
select is((select count(*)::int from public.registro_cambios where entidad = 'foto' and alumno_id = 'a0000000-0000-4000-8000-0000000000a1'
  and detalle ->> 'sustituye' is not null), 2, 'cada sustitución queda registrada una vez');

-- Escenario 2: la familia retira mientras otra pestaña carga una foto nueva.
select pg_temp.preparar();
select * from extensions.dblink('a', pg_temp.carga(1)) as r (x text);
select extensions.dblink_exec('b', $sql$reset role; set role authenticated; set request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$);
select extensions.dblink_exec('b', 'begin');
select results_eq($$select x from extensions.dblink('b', 'select public.familia_retirar_foto(''a0000000-0000-4000-8000-0000000000a1'')') as r (x text)$$,
  $$values ('a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-00000000c001.jpg'::text)$$, 'el retiro toma la foto vigente');
select extensions.dblink_exec('a', 'begin');
select extensions.dblink_send_query('a', pg_temp.carga(2));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'la carga espera al retiro');
select extensions.dblink_exec('b', 'commit');
select results_eq($$select x from extensions.dblink_get_result('a', false) as r (x text)$$, $$values ('-'::text)$$,
  'la carga posterior no recibe la foto retirada para eliminarla otra vez');
select * from extensions.dblink_get_result('a', false) as r (x text);
select extensions.dblink_exec('a', 'commit');
select results_eq(
  $$select right(ruta, 8), estado from public.fotos_perfil where alumno_id = 'a0000000-0000-4000-8000-0000000000a1' order by ruta$$,
  $$values ('c001.jpg'::text, 'retirada'::text), ('c002.jpg', 'vigente')$$,
  'la foto cargada después del retiro queda vigente');

-- Escenario 3: retiro de la administración y de la familia a la vez.
select extensions.dblink_exec('a', $sql$reset role; set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$);
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select public.admin_retirar_foto('a0000000-0000-4000-8000-0000000000a1', 'Moderación')$sql$) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select coalesce(public.familia_retirar_foto('a0000000-0000-4000-8000-0000000000a1'), '-')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo retiro espera al primero');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select x from extensions.dblink_get_result('b', false) as r (x text)$$, $$values ('-'::text)$$,
  'el segundo retiro no encuentra foto vigente');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select extensions.dblink_exec(c, 'reset role') from unnest(array['a', 'b']) as c;

select pg_temp.limpiar();
select * from finish();
rollback;
