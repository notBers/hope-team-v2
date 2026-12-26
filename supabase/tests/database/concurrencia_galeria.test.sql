-- T026: operaciones simultáneas sobre un álbum. El bloqueo del álbum ordena
-- publicación, carga y retiro de fotos: una publicación doble deja una sola
-- publicación, y una foto retirada mientras se publica no queda visible.
-- Cada escenario confirma con dblink.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(8);

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
select extensions.dblink_exec('limpieza', $sql$set storage.allow_delete_query = 'true'$sql$);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    update public.albumes set portada_id = null, publicacion_id = null, estado = 'borrador' where id = '96000000-0000-4000-8000-0000000000c1';
    delete from public.album_destinatarios where publicacion_id in (select id from public.album_publicaciones where album_id = '96000000-0000-4000-8000-0000000000c1');
    delete from public.album_publicaciones where album_id = '96000000-0000-4000-8000-0000000000c1';
    delete from public.galeria_fotos where album_id = '96000000-0000-4000-8000-0000000000c1';
    delete from public.album_familias where album_id = '96000000-0000-4000-8000-0000000000c1';
    delete from public.registro_cambios where entidad = 'album' and entidad_id = '96000000-0000-4000-8000-0000000000c1';
    delete from public.albumes where id = '96000000-0000-4000-8000-0000000000c1';
    delete from storage.objects where bucket_id = 'galeria' and name like '96000000-0000-4000-8000-0000000000c1/%';
  $sql$);
end;
$$;

-- Álbum del grupo Sub 12 masculino A con dos fotos, sin publicar.
create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into storage.objects (bucket_id, name, metadata)
    select 'galeria', '96000000-0000-4000-8000-0000000000c1/97000000-0000-4000-8000-00000000c00' || n || s,
      '{"mimetype":"image/jpeg","size":2048}'
    from generate_series(1, 3) n, unnest(array['.jpg', '-m.jpg']) s;
    set role authenticated;
    set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
    select public.admin_guardar_album('96000000-0000-4000-8000-0000000000c1', 0, 'Concurrencia', '2026-12-01', null);
    select public.admin_guardar_audiencia_album('96000000-0000-4000-8000-0000000000c1', 1, 'grupo', 'e0000000-0000-4000-8000-000000000002', null);
    select public.admin_registrar_foto_album('96000000-0000-4000-8000-0000000000c1', ('97000000-0000-4000-8000-00000000c00' || n)::uuid,
      '96000000-0000-4000-8000-0000000000c1/97000000-0000-4000-8000-00000000c00' || n || '.jpg',
      '96000000-0000-4000-8000-0000000000c1/97000000-0000-4000-8000-00000000c00' || n || '-m.jpg', 100, 100, null)
    from generate_series(1, 2) n;
    reset role;
  $sql$);
end;
$$;

create function pg_temp.publicar() returns text language sql as $$
  select $q$select public.admin_publicar_album('96000000-0000-4000-8000-0000000000c1', 4,
    array['a0000000-0000-4000-8000-0000000000f1']::uuid[], true)::text$q$
$$;

select extensions.dblink_exec(c, $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
from unnest(array['a', 'b']) as c;

-- Escenario 1: dos publicaciones simultáneas de la misma versión.
select pg_temp.preparar();
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', pg_temp.publicar()) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', pg_temp.publicar());
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda publicación espera a la primera');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select x from extensions.dblink_get_result('b', false) as r (x text)$$, $$values ('1'::text)$$,
  'la segunda se reconoce como reintento');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.album_publicaciones where album_id = '96000000-0000-4000-8000-0000000000c1'), 1,
  'queda una sola publicación');

-- Escenario 2: se retira una foto mientras se publica.
select pg_temp.preparar();
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', pg_temp.publicar()) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $q$select array_length(public.admin_retirar_foto_album('97000000-0000-4000-8000-00000000c002', 'Prueba'), 1)::text$q$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el retiro espera a la publicación');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select x from extensions.dblink_get_result('b', false) as r (x text)$$, $$values ('2'::text)$$,
  'el retiro devuelve los dos objetos');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select results_eq($$select id::text, estado from public.galeria_fotos where album_id = '96000000-0000-4000-8000-0000000000c1' order by orden$$,
  $$values ('97000000-0000-4000-8000-00000000c001'::text, 'activa'::text), ('97000000-0000-4000-8000-00000000c002', 'retirada')$$,
  'la foto queda retirada después de publicar');

-- Escenario 3: una carga mientras se publica queda pendiente de la siguiente publicación.
select pg_temp.preparar();
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', pg_temp.publicar()) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $q$select public.admin_registrar_foto_album('96000000-0000-4000-8000-0000000000c1',
  '97000000-0000-4000-8000-00000000c003', '96000000-0000-4000-8000-0000000000c1/97000000-0000-4000-8000-00000000c003.jpg',
  '96000000-0000-4000-8000-0000000000c1/97000000-0000-4000-8000-00000000c003-m.jpg', 100, 100, null)::text$q$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la carga espera a la publicación');
select extensions.dblink_exec('a', 'commit');
select * from extensions.dblink_get_result('b', false) as r (x text);
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select results_eq($$select publicada from public.galeria_fotos where album_id = '96000000-0000-4000-8000-0000000000c1' order by orden$$,
  $$values (true), (true), (false)$$, 'la foto cargada durante la publicación queda pendiente');

select pg_temp.limpiar();
select extensions.dblink_disconnect(c) from unnest(array['limpieza', 'a', 'b']) as c;
select * from finish();
rollback;
