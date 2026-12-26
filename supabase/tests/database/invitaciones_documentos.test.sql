-- T004: invitaciones de un solo uso con caducidad y documentos privados.
-- Comprueba la base y las políticas de Storage con las identidades de la API.
begin;
create extension if not exists pgtap with schema extensions;
select plan(72);

-- Identidades sintéticas de supabase/seed.sql.
create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.objeto(p_alumno text) returns text language sql as $$
  select p_alumno || '/' || gen_random_uuid()::text || '.pdf'
$$;
grant execute on function pg_temp.como(text), pg_temp.objeto(text) to anon, authenticated;

-- El servidor registra objetos previamente validados.
create function pg_temp.registrar(alumno uuid, tipo uuid, ruta text, nombre text) returns uuid
language sql security definer as $$
  select public.familia_registrar_documento(auth.uid(), alumno, tipo, ruta, nombre)
$$;
grant execute on function pg_temp.registrar(uuid, uuid, text, text) to authenticated;

-- ─── Invitaciones ──────────────────────────────────────────────────────────

-- Sin sesión ni rol administrativo no se invita ni se leen invitaciones.
set local role anon;
select throws_ok('select * from public.invitaciones', '42501', null, 'anon no lee invitaciones');
select throws_ok($$select * from public.admin_invitar_representante('a0000000-0000-4000-8000-0000000000f1', 'x@ejemplo.test')$$,
  '42501', null, 'anon no puede invitar');
reset role;

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select * from public.admin_invitar_representante('a0000000-0000-4000-8000-0000000000f1', 'x@ejemplo.test')$$,
  '42501', null, 'una familia no puede invitar');
select is_empty('select 1 from public.invitaciones', 'una familia no ve invitaciones');
select throws_ok($$select public.admin_representantes_familia('a0000000-0000-4000-8000-0000000000f1')$$,
  '42501', null, 'una familia no lista representantes');
reset role;

-- La administración invita a un segundo representante de la familia Andrade.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.token', token, true)
from public.admin_invitar_representante('a0000000-0000-4000-8000-0000000000f1', '  Segunda.Andrade@Ejemplo.TEST ');
select ok(current_setting('prueba.token') ~ '^[A-Za-z0-9_-]{43}$', 'el enlace es un secreto de 256 bits en base64url');
select results_eq(
  $$select email, round(extract(epoch from caduca_en - creado_en) / 86400)::int from public.invitaciones$$,
  $$values ('segunda.andrade@ejemplo.test'::text, 7)$$,
  'la invitación guarda el correo normalizado y caduca en siete días'
);
select throws_ok('select token_hash from public.invitaciones', '42501', null, 'ni la administración lee el hash del enlace');
select throws_ok($$select * from public.admin_invitar_representante('a0000000-0000-4000-8000-0000000000f1', 'familia.benitez@ejemplo.test')$$,
  'P0001', 'Ese correo ya tiene una cuenta en la plataforma. Esta versión solo invita a correos nuevos.',
  'no invita a un correo que ya tiene cuenta');
select throws_ok($$select * from public.admin_invitar_representante('a0000000-0000-4000-8000-0000000000f1', 'nombre@')$$,
  'P0001', 'Escribe una dirección de correo completa.', 'rechaza un correo incompleto');
select throws_ok($$select * from public.admin_invitar_representante('a0000000-0000-4000-8000-0000000000ff', 'otra@ejemplo.test')$$,
  'P0001', 'Elige una familia activa.', 'rechaza una familia inexistente');
reset role;

-- El enlace se consulta sin sesión y solo describe una invitación vigente.
set local role anon;
select results_eq(
  $$select estado, familia, email from public.consultar_invitacion(current_setting('prueba.token'))$$,
  $$values ('vigente'::text, 'Familia Andrade'::text, 'segunda.andrade@ejemplo.test'::text)$$,
  'el enlace vigente muestra familia y correo'
);
select results_eq(
  $$select estado, familia from public.consultar_invitacion('enlace-inventado')$$,
  $$values ('no_existe'::text, null::text)$$,
  'un enlace inventado no revela datos'
);
select throws_ok($$select public.aceptar_invitacion(current_setting('prueba.token'), 'corta')$$,
  'P0001', 'Usa una contraseña de al menos 8 caracteres.', 'exige una contraseña de 8 caracteres');
select is(public.aceptar_invitacion(current_setting('prueba.token'), 'clave-segura-2026'), 'segunda.andrade@ejemplo.test',
  'aceptar crea la cuenta y devuelve el correo');
select throws_ok($$select public.aceptar_invitacion(current_setting('prueba.token'), 'clave-segura-2026')$$,
  'P0001', 'Esta invitación ya no es válida. Pide a la administración del club que te envíe otra.',
  'la invitación es de un solo uso');
select results_eq(
  $$select estado, familia from public.consultar_invitacion(current_setting('prueba.token'))$$,
  $$values ('usada'::text, null::text)$$,
  'una invitación usada no vuelve a mostrar datos'
);
reset role;

select set_config('prueba.segunda', (select id::text from auth.users where email = 'segunda.andrade@ejemplo.test'), true);
select ok(
  (select encrypted_password like '$2a$10$%' and email_confirmed_at is not null from auth.users where email = 'segunda.andrade@ejemplo.test'),
  'la cuenta guarda la contraseña con bcrypt y el correo confirmado'
);
select is((select count(*)::int from auth.identities where user_id = current_setting('prueba.segunda')::uuid and provider = 'email'), 1,
  'la cuenta tiene identidad de correo para iniciar sesión');
select ok(
  (select usada_por = current_setting('prueba.segunda')::uuid from public.invitaciones where email = 'segunda.andrade@ejemplo.test'),
  'la invitación registra quién la usó'
);

-- La nueva representante ve la familia y sus dos alumnos, y nada ajeno.
set local role authenticated;
select pg_temp.como(current_setting('prueba.segunda'));
select results_eq('select nombre from public.familias', $$values ('Familia Andrade'::text)$$, 'la representante invitada ve su familia');
select results_eq('select nombres from public.alumnos order by nombres', $$values ('Lucía'::text), ('Mateo'::text)$$,
  'la representante invitada ve los dos alumnos de la familia');
reset role;

-- Caducidad: una invitación vencida no se acepta ni crea cuenta.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.caducada', token, true)
from public.admin_invitar_representante('b0000000-0000-4000-8000-0000000000f1', 'caducada@ejemplo.test');
reset role;
update public.invitaciones set creado_en = now() - interval '8 days', caduca_en = now() - interval '1 day'
where email = 'caducada@ejemplo.test';
set local role anon;
select results_eq(
  $$select estado, familia, email from public.consultar_invitacion(current_setting('prueba.caducada'))$$,
  $$values ('caducada'::text, null::text, null::text)$$,
  'una invitación vencida se informa sin datos'
);
select throws_ok($$select public.aceptar_invitacion(current_setting('prueba.caducada'), 'clave-segura-2026')$$,
  'P0001', 'Esta invitación ya no es válida. Pide a la administración del club que te envíe otra.',
  'una invitación vencida no se acepta');
reset role;
select is_empty($$select 1 from auth.users where email = 'caducada@ejemplo.test'$$, 'una invitación vencida no crea cuenta');

-- Reenvío: la invitación nueva cancela la anterior del mismo correo.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.primera', token, true)
from public.admin_invitar_representante('b0000000-0000-4000-8000-0000000000f1', 'reenvio@ejemplo.test');
select set_config('prueba.reenviada', token, true)
from public.admin_invitar_representante('b0000000-0000-4000-8000-0000000000f1', 'reenvio@ejemplo.test');
select results_eq(
  $$select count(*) filter (where cancelada_en is null)::int, count(*)::int from public.invitaciones where email = 'reenvio@ejemplo.test'$$,
  $$values (1, 2)$$,
  'reenviar deja una sola invitación pendiente y conserva la anterior'
);
select lives_ok(
  $$select public.admin_cancelar_invitacion((select id from public.invitaciones where email = 'reenvio@ejemplo.test' and cancelada_en is null))$$,
  'la administración cancela la invitación pendiente'
);
select throws_ok(
  $$select public.admin_cancelar_invitacion((select id from public.invitaciones where email = 'segunda.andrade@ejemplo.test'))$$,
  'P0001', 'La invitación no existe o ya no está vigente.', 'no se cancela una invitación usada'
);
select results_eq(
  $$select email from public.admin_representantes_familia('a0000000-0000-4000-8000-0000000000f1')$$,
  $$values ('familia.andrade@ejemplo.test'::text), ('segunda.andrade@ejemplo.test'::text)$$,
  'la administración ve los representantes de la familia'
);
reset role;
set local role anon;
select results_eq(
  $$select estado from public.consultar_invitacion(current_setting('prueba.primera'))
    union all select estado from public.consultar_invitacion(current_setting('prueba.reenviada'))$$,
  $$values ('cancelada'::text), ('cancelada'::text)$$,
  'las invitaciones reemplazadas o canceladas dejan de servir'
);
reset role;
select results_eq(
  $$select accion from public.registro_cambios where entidad = 'invitacion' order by id$$,
  $$values ('invitar'::text), ('aceptar_invitacion'::text), ('invitar'::text), ('invitar'::text), ('invitar'::text), ('cancelar_invitacion'::text)$$,
  'cada invitación, aceptación y cancelación queda registrada'
);

-- Una familia archivada invalida su invitación pendiente.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.carrera', token, true)
from public.admin_invitar_representante('c0000000-0000-4000-8000-0000000000f1', 'carrera.dos@ejemplo.test');
reset role;
update public.familias set archivado_en = now() where id = 'c0000000-0000-4000-8000-0000000000f1';
set local role anon;
select throws_ok($$select public.aceptar_invitacion(current_setting('prueba.carrera'), 'clave-segura-2026')$$,
  'P0001', 'Esta invitación ya no es válida. Pide a la administración del club que te envíe otra.',
  'la invitación de una familia archivada no se acepta');
reset role;
update public.familias set archivado_en = null where id = 'c0000000-0000-4000-8000-0000000000f1';

-- ─── Documentos y Storage ──────────────────────────────────────────────────

-- Sin sesión: ni metadatos ni archivos.
set local role anon;
select throws_ok('select * from public.documentos', '42501', null, 'anon no lee documentos');
select throws_ok('select * from public.documento_versiones', '42501', null, 'anon no lee versiones');
select throws_ok($$select public.familia_registrar_documento(null, null, null, null, null)$$, '42501', null, 'anon no registra documentos');
select throws_ok(
  $$insert into storage.objects (bucket_id, name, metadata) values ('documentos-familias', pg_temp.objeto('a0000000-0000-4000-8000-0000000000a2'), '{}')$$,
  '42501', null, 'anon no sube archivos'
);
reset role;
select ok((select not public from storage.buckets where id = 'documentos-familias'), 'el bucket de documentos es privado');
select is((select count(*)::int from public.tipos_documento), 3, 'hay tres tipos de documento iniciales');

-- Andrade sube un documento para Lucía.
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select set_config('prueba.v1', pg_temp.objeto('a0000000-0000-4000-8000-0000000000a2'), true);
select throws_ok(
  $$select public.familia_registrar_documento(auth.uid(), null, null, null, null)$$,
  '42501', null, 'la familia no registra por la API'
);
reset role;
insert into storage.objects (bucket_id, name, metadata) values
    ('documentos-familias', current_setting('prueba.v1'), '{"mimetype":"application/pdf","size":2048}');
set local role authenticated;
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('documentos-familias', pg_temp.objeto('b0000000-0000-4000-8000-0000000000a1'), 'a0000000-0000-4000-8000-000000000001', '{}')$$,
  '42501', null, 'Andrade no sube archivos a la carpeta de un alumno ajeno'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('documentos-familias', 'a0000000-0000-4000-8000-0000000000a2/../b0000000-0000-4000-8000-0000000000a1/x.pdf', 'a0000000-0000-4000-8000-000000000001', '{}')$$,
  '42501', null, 'una ruta fuera del formato se rechaza'
);
select set_config('prueba.tipo', (select id::text from public.tipos_documento where nombre = 'Certificado médico'), true);
select set_config('prueba.version1', pg_temp.registrar(
  'a0000000-0000-4000-8000-0000000000a2', current_setting('prueba.tipo')::uuid, current_setting('prueba.v1'), 'certificado.pdf')::text, true);
select results_eq(
  $$select numero, estado, tipo_mime, tamano_bytes, nombre_original from public.documento_versiones$$,
  $$values (1, 'pendiente'::text, 'application/pdf'::text, 2048::bigint, 'certificado.pdf'::text)$$,
  'la versión 1 queda pendiente con los datos del archivo'
);
select throws_ok(
  $$select pg_temp.registrar('a0000000-0000-4000-8000-0000000000a2', current_setting('prueba.tipo')::uuid, current_setting('prueba.v1'), 'otra.pdf')$$,
  'P0001', 'Ese archivo ya está registrado.', 'un archivo no se registra dos veces'
);
select throws_ok(
  $$select pg_temp.registrar('a0000000-0000-4000-8000-0000000000a1', current_setting('prueba.tipo')::uuid, current_setting('prueba.v1'), 'otra.pdf')$$,
  'P0001', 'El archivo no corresponde a ese alumno.', 'un archivo no se registra para otro alumno'
);
select throws_ok(
  $$select pg_temp.registrar('a0000000-0000-4000-8000-0000000000a2', current_setting('prueba.tipo')::uuid, pg_temp.objeto('a0000000-0000-4000-8000-0000000000a2'), 'x.pdf')$$,
  'P0001', 'No encontramos el archivo subido. Vuelve a intentarlo.', 'no se registra un archivo que no existe'
);
select throws_ok(
  $$select public.admin_revisar_documento(current_setting('prueba.version1')::uuid, true)$$,
  '42501', null, 'una familia no puede aprobar documentos'
);
reset role;

-- La segunda representante de Andrade ve el documento y el archivo.
set local role authenticated;
select pg_temp.como(current_setting('prueba.segunda'));
select is((select count(*)::int from public.documento_versiones), 1, 'otra representante de la familia ve la versión');
select is((select count(*)::int from storage.objects where bucket_id = 'documentos-familias'), 0, 'una representante no lee archivos directamente en Storage');
reset role;

-- Benítez no ve metadatos ni archivo, ni puede apropiarse del archivo.
set local role authenticated;
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is_empty('select 1 from public.documentos', 'Benítez no ve documentos de Andrade');
select is_empty('select 1 from public.documento_versiones', 'Benítez no ve versiones de Andrade');
select is_empty($$select 1 from storage.objects where bucket_id = 'documentos-familias'$$, 'Benítez no ve archivos de Andrade');
select throws_ok(
  $$select pg_temp.registrar('a0000000-0000-4000-8000-0000000000a2', current_setting('prueba.tipo')::uuid, current_setting('prueba.v1'), 'robo.pdf')$$,
  '42501', 'No puedes subir documentos para ese alumno.', 'Benítez no registra documentos de un alumno ajeno'
);
reset role;
set local role anon;
select is_empty($$select 1 from storage.objects where bucket_id = 'documentos-familias'$$, 'anon no ve archivos');
reset role;

-- La administración pide una corrección.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from storage.objects where bucket_id = 'documentos-familias'), 0, 'la administración no lee archivos directamente en Storage');
select throws_ok($$select public.admin_revisar_documento(current_setting('prueba.version1')::uuid, false, '  ')$$,
  'P0001', 'Escribe qué debe corregir la familia.', 'pedir una corrección exige explicarla');
select lives_ok($$select public.admin_revisar_documento(current_setting('prueba.version1')::uuid, false, 'La fecha no se lee.')$$,
  'la administración pide una corrección');
select throws_ok($$select public.admin_revisar_documento(current_setting('prueba.version1')::uuid, true)$$,
  'P0001', 'Este documento ya fue revisado o sustituido. Recarga la página.', 'una versión revisada no se vuelve a revisar');
reset role;

-- Andrade ve la observación y sustituye el archivo; el historial se conserva.
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select results_eq($$select estado, observacion from public.documento_versiones$$,
  $$values ('observada'::text, 'La fecha no se lee.'::text)$$, 'la familia ve la corrección pedida');
select set_config('prueba.v2', pg_temp.objeto('a0000000-0000-4000-8000-0000000000a2'), true);
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('documentos-familias', current_setting('prueba.v2'), 'a0000000-0000-4000-8000-000000000001', '{"mimetype":"image/png","size":4096}');
set local role authenticated;
select set_config('prueba.version2', pg_temp.registrar(
  'a0000000-0000-4000-8000-0000000000a2', current_setting('prueba.tipo')::uuid, current_setting('prueba.v2'), 'certificado-nuevo.png')::text, true);
select results_eq(
  $$select numero, estado, observacion from public.documento_versiones order by numero$$,
  $$values (1, 'sustituida'::text, 'La fecha no se lee.'::text), (2, 'pendiente'::text, null::text)$$,
  'sustituir crea la versión 2 y conserva la 1 con su observación'
);
select is((select count(*)::int from storage.objects where bucket_id = 'documentos-familias'), 0, 'los archivos guardados no se exponen por Storage');
update storage.objects set name = name || 'x' where bucket_id = 'documentos-familias';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'documentos-familias' and name !~ 'x$'), 2,
  'la familia no modifica archivos subidos');
reset role;

-- La sustitución no se puede revisar como si fuera la versión anterior.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_revisar_documento(current_setting('prueba.version1')::uuid, true)$$,
  'P0001', 'Este documento ya fue revisado o sustituido. Recarga la página.', 'una versión sustituida no se aprueba');
select lives_ok($$select public.admin_revisar_documento(current_setting('prueba.version2')::uuid, true)$$,
  'la administración aprueba la versión 2');
select results_eq(
  $$select accion from public.registro_cambios where entidad = 'documento' order by id$$,
  $$values ('subir_documento'::text), ('observar_documento'::text), ('sustituir_documento'::text), ('aprobar_documento'::text)$$,
  'subida, observación, sustitución y aprobación quedan registradas'
);
reset role;

-- Un documento aprobado no se sustituye desde la familia.
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select set_config('prueba.v3', pg_temp.objeto('a0000000-0000-4000-8000-0000000000a2'), true);
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('documentos-familias', current_setting('prueba.v3'), 'a0000000-0000-4000-8000-000000000001', '{"mimetype":"application/pdf","size":10}');
set local role authenticated;
select throws_ok(
  $$select pg_temp.registrar('a0000000-0000-4000-8000-0000000000a2', current_setting('prueba.tipo')::uuid, current_setting('prueba.v3'), 'x.pdf')$$,
  'P0001', 'Este documento ya está aprobado. Si necesitas cambiarlo, avisa a la administración.',
  'un documento aprobado no se sustituye'
);
reset role;

-- Revocar el vínculo con Lucía corta metadatos, archivos y nuevas subidas.
update public.familia_alumnos set revocado_en = now()
where familia_id = 'a0000000-0000-4000-8000-0000000000f1' and alumno_id = 'a0000000-0000-4000-8000-0000000000a2';
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is_empty('select 1 from public.documento_versiones', 'sin vínculo vigente la familia no ve versiones');
select is_empty($$select 1 from storage.objects where bucket_id = 'documentos-familias'$$, 'sin vínculo vigente la familia no ve archivos');
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('documentos-familias', pg_temp.objeto('a0000000-0000-4000-8000-0000000000a2'), 'a0000000-0000-4000-8000-000000000001', '{}')$$,
  '42501', null, 'sin vínculo vigente la familia no sube archivos'
);
reset role;
update public.familia_alumnos set revocado_en = null
where familia_id = 'a0000000-0000-4000-8000-0000000000f1' and alumno_id = 'a0000000-0000-4000-8000-0000000000a2';

-- Archivar al alumno también corta el acceso de la familia.
update public.alumnos set archivado_en = now() where id = 'a0000000-0000-4000-8000-0000000000a2';
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is_empty('select 1 from public.documentos', 'un alumno archivado oculta sus documentos');
select is_empty($$select 1 from storage.objects where bucket_id = 'documentos-familias'$$, 'un alumno archivado oculta sus archivos');
reset role;
update public.alumnos set archivado_en = null where id = 'a0000000-0000-4000-8000-0000000000a2';

-- Una membresía revocada pierde el acceso aunque el vínculo del alumno siga.
update public.familia_miembros set revocado_en = now() where user_id = current_setting('prueba.segunda')::uuid;
set local role authenticated;
select pg_temp.como(current_setting('prueba.segunda'));
select is_empty('select 1 from public.documento_versiones', 'una representante revocada no ve versiones');
select is_empty($$select 1 from storage.objects where bucket_id = 'documentos-familias'$$, 'una representante revocada no ve archivos');
reset role;

select * from finish();
rollback;
