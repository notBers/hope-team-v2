-- T004: operaciones simultáneas sobre una invitación o un documento.
-- Dos aceptaciones del mismo enlace crean una sola cuenta. Una revisión y una
-- sustitución simultáneas no dejan aprobada una versión sustituida ni sustituida
-- una versión aprobada. Cada escenario confirma con dblink y se limpia al final.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(21);

-- dblink exige autenticación por contraseña: se conecta por la dirección de red
-- del servidor (scram), no por localhost (trust). Base local de prueba.
select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
select extensions.dblink_exec('limpieza', $sql$set storage.allow_delete_query = 'true'$sql$);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    delete from public.registro_cambios where entidad = 'invitacion' and detalle ->> 'email' = 'concurrencia@ejemplo.test';
    delete from public.registro_cambios where entidad_id = '99000000-0000-4000-8000-0000000d0c01';
    delete from public.familia_miembros where user_id in (select id from auth.users where email = 'concurrencia@ejemplo.test');
    delete from public.invitaciones where email = 'concurrencia@ejemplo.test';
    delete from auth.identities where user_id in (select id from auth.users where email = 'concurrencia@ejemplo.test');
    delete from auth.users where email = 'concurrencia@ejemplo.test';
    delete from public.documento_versiones where documento_id = '99000000-0000-4000-8000-0000000d0c01';
    delete from public.documentos where id = '99000000-0000-4000-8000-0000000d0c01';
    delete from storage.objects where bucket_id = 'documentos-familias' and name like 'a0000000-0000-4000-8000-0000000000a1/99000000-%';
  $sql$);
end;
$$;

-- Documento de Mateo con la versión 1 pendiente y un segundo archivo ya subido.
create function pg_temp.preparar_documento() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into storage.objects (bucket_id, name, owner_id, metadata) values
      ('documentos-familias', 'a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-0000000f0001.pdf', 'a0000000-0000-4000-8000-000000000001', '{"mimetype":"application/pdf","size":10}'),
      ('documentos-familias', 'a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-0000000f0002.pdf', 'a0000000-0000-4000-8000-000000000001', '{"mimetype":"application/pdf","size":20}');
    insert into public.documentos (id, alumno_id, tipo_id)
    select '99000000-0000-4000-8000-0000000d0c01', 'a0000000-0000-4000-8000-0000000000a1', id
    from public.tipos_documento where nombre = 'Identificación oficial';
    insert into public.documento_versiones (id, documento_id, numero, ruta, nombre_original, tipo_mime, tamano_bytes, subido_por)
    values ('99000000-0000-4000-8000-0000000e0001', '99000000-0000-4000-8000-0000000d0c01', 1,
      'a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-0000000f0001.pdf', 'v1.pdf', 'application/pdf', 10,
      'a0000000-0000-4000-8000-000000000001');
  $sql$);
end;
$$;

create function pg_temp.preparar_invitacion() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
  insert into public.invitaciones (familia_id, email, token_hash, creado_por, caduca_en)
  select 'c0000000-0000-4000-8000-0000000000f1', 'concurrencia@ejemplo.test', privado.hash_token('enlace-de-concurrencia'),
    'd0000000-0000-4000-8000-000000000001', now() + interval '1 day'
$sql$);
end;
$$;

-- Escenario 1: dos aceptaciones simultáneas del mismo enlace.
select pg_temp.preparar_invitacion();
select extensions.dblink_exec(c, 'set role anon') from unnest(array['a', 'b']) as c;
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select public.aceptar_invitacion('enlace-de-concurrencia', 'clave-segura-uno')$sql$) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select public.aceptar_invitacion('enlace-de-concurrencia', 'clave-segura-dos')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda aceptación espera a la primera');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'la segunda aceptación no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'ya no es válida', 'la segunda aceptación se rechaza');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from auth.users where email = 'concurrencia@ejemplo.test'), 1, 'el enlace crea una sola cuenta');
select ok(
  (select encrypted_password = extensions.crypt('clave-segura-uno', encrypted_password) from auth.users where email = 'concurrencia@ejemplo.test'),
  'la cuenta conserva la contraseña de la aceptación que terminó'
);
select extensions.dblink_exec(c, 'reset role') from unnest(array['a', 'b']) as c;

-- Pausa el reenvío justo después de tomar el bloqueo de familia.
-- La aceptación debe esperar sin bloquear la invitación que el reenvío necesita.
select pg_temp.preparar_invitacion();
select extensions.dblink_exec('b', 'set role anon');
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select id::text from public.familias
  where id = 'c0000000-0000-4000-8000-0000000000f1' for update$sql$) as r (x text);
select extensions.dblink_exec('a', $sql$set local role authenticated; set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select public.aceptar_invitacion('enlace-de-concurrencia', 'clave-segura-dos')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la aceptación espera al bloqueo de familia del reenvío');
select * from extensions.dblink('a', $sql$select invitacion_id::text from public.admin_invitar_representante(
  'c0000000-0000-4000-8000-0000000000f1', 'concurrencia@ejemplo.test')$sql$) as r (x text);
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'no se acepta el enlace reemplazado');
select matches(extensions.dblink_error_message('b'), 'ya no es válida', 'el enlace anterior queda cancelado');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.invitaciones where email = 'concurrencia@ejemplo.test' and cancelada_en is null),
  1, 'queda una única invitación pendiente');

-- Aceptación primero: el reenvío espera a la familia y encuentra la cuenta creada.
select pg_temp.preparar_invitacion();
select extensions.dblink_exec('b', 'begin');
select * from extensions.dblink('b', $sql$select public.aceptar_invitacion('enlace-de-concurrencia', 'clave-segura-uno')$sql$) as r (x text);
select extensions.dblink_exec('a', $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$);
select extensions.dblink_exec('a', 'begin');
select extensions.dblink_send_query('a', $sql$select invitacion_id::text from public.admin_invitar_representante(
  'c0000000-0000-4000-8000-0000000000f1', 'concurrencia@ejemplo.test')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'el reenvío espera a la aceptación');
select extensions.dblink_exec('b', 'commit');
select is_empty($$select * from extensions.dblink_get_result('a', false) as r (x text)$$, 'no se crea otra invitación');
select matches(extensions.dblink_error_message('a'), 'ya tiene una cuenta', 'el reenvío detecta la cuenta recién aceptada');
select * from extensions.dblink_get_result('a', false) as r (x text);
select extensions.dblink_exec('a', 'commit');
select is((select count(*)::int from public.invitaciones where email = 'concurrencia@ejemplo.test' and usada_en is null),
  0, 'no quedan invitaciones pendientes');
select extensions.dblink_exec(c, 'reset role') from unnest(array['a', 'b']) as c;

-- Escenario 2: la familia sustituye mientras la administración aprueba.
select pg_temp.preparar_documento();
select extensions.dblink_exec('a', 'set role service_role');
select extensions.dblink_exec('b', $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$);
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select public.familia_registrar_documento('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000a1',
  (select tipo_id from public.documentos where id = '99000000-0000-4000-8000-0000000d0c01'),
  'a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-0000000f0002.pdf', 'v2.pdf')$sql$) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select public.admin_revisar_documento('99000000-0000-4000-8000-0000000e0001', true)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la aprobación espera a la sustitución en curso');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'la aprobación no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'revisado o sustituido', 'no se aprueba la versión sustituida');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select numero, estado, revisado_en is null from public.documento_versiones where documento_id = '99000000-0000-4000-8000-0000000d0c01' order by numero$$,
  $$values (1, 'sustituida'::text, true), (2, 'pendiente'::text, true)$$,
  'la versión 2 queda pendiente y la 1 sustituida sin aprobar (sustitución primero)'
);

-- Escenario 3: la administración aprueba mientras la familia sustituye.
select pg_temp.preparar_documento();
select extensions.dblink_exec('b', 'begin');
select * from extensions.dblink('b', $sql$select public.admin_revisar_documento('99000000-0000-4000-8000-0000000e0001', true)$sql$) as r (x text);
select extensions.dblink_exec('a', 'begin');
select extensions.dblink_send_query('a', $sql$select public.familia_registrar_documento('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000a1',
  (select tipo_id from public.documentos where id = '99000000-0000-4000-8000-0000000d0c01'),
  'a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-0000000f0002.pdf', 'v2.pdf')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'la sustitución espera a la aprobación en curso');
select extensions.dblink_exec('b', 'commit');
select is_empty($$select * from extensions.dblink_get_result('a', false) as r (x text)$$, 'la sustitución no termina con éxito');
select matches(extensions.dblink_error_message('a'), 'ya está aprobado', 'no se sustituye la versión aprobada');
select * from extensions.dblink_get_result('a', false) as r (x text);
select extensions.dblink_exec('a', 'commit');
select results_eq(
  $$select numero, estado from public.documento_versiones where documento_id = '99000000-0000-4000-8000-0000000d0c01'$$,
  $$values (1, 'aprobada'::text)$$,
  'la versión aprobada sigue vigente (aprobación primero)'
);

select pg_temp.limpiar();
select * from finish();
rollback;
