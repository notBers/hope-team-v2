-- T019: foto privada de perfil. Comprueba quién ve cada versión, quién puede
-- cargarla, sustituirla y retirarla, y que el bucket solo se usa desde el
-- servidor. Identidades sintéticas de supabase/seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
grant execute on function pg_temp.como(text) to anon, authenticated;

-- Objeto ya subido por el servidor, con la ruta y el tipo indicados.
create function pg_temp.objeto(p_ruta text, p_mime text default 'image/jpeg') returns text language sql as $$
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('fotos-perfil', p_ruta, null, jsonb_build_object('mimetype', p_mime, 'size', 2048));
  select p_ruta;
$$;

-- Llamada del servidor con la clave privilegiada.
create function pg_temp.registrar(p_usuario uuid, p_alumno uuid, p_ruta text) returns table (id uuid, ruta_anterior text)
language sql as $$ select * from public.familia_registrar_foto(p_usuario, p_alumno, p_ruta, 480, 640) $$;

-- Mateo y Lucía (familia Andrade); Tomás (familia Benítez).
\set andrade '''a0000000-0000-4000-8000-000000000001'''
\set benitez '''b0000000-0000-4000-8000-000000000001'''
\set admin '''d0000000-0000-4000-8000-000000000001'''
\set entrenador '''e1000000-0000-4000-8000-000000000001'''
\set mateo '''a0000000-0000-4000-8000-0000000000a1'''
\set lucia '''a0000000-0000-4000-8000-0000000000a2'''
\set tomas '''b0000000-0000-4000-8000-0000000000a1'''

select pg_temp.objeto(:mateo || '/99000000-0000-4000-8000-00000000f001.jpg');
select pg_temp.objeto(:mateo || '/99000000-0000-4000-8000-00000000f002.jpg');
select pg_temp.objeto(:mateo || '/99000000-0000-4000-8000-00000000f003.jpg');
select pg_temp.objeto(:mateo || '/99000000-0000-4000-8000-00000000f004.jpg', 'image/png');
select pg_temp.objeto(:lucia || '/99000000-0000-4000-8000-00000000f005.jpg');
select pg_temp.objeto(:tomas || '/99000000-0000-4000-8000-00000000f006.jpg');

-- ─── Bucket ────────────────────────────────────────────────────────────────

select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'fotos-perfil'$$,
  $$values (false, 1048576::bigint, array['image/jpeg'])$$,
  'el bucket es privado, admite solo JPEG y hasta 1 MiB'
);

set local role authenticated;
select pg_temp.como(:andrade);
select is_empty($$select 1 from storage.objects where bucket_id = 'fotos-perfil'$$, 'la familia no lista objetos del bucket');
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('fotos-perfil', %L)$$, :mateo || '/99000000-0000-4000-8000-00000000f0ff.jpg'),
  '42501', null, 'la familia no sube directamente al bucket');
select is_empty($$update storage.objects set metadata = '{}' where bucket_id = 'fotos-perfil' returning 1$$, 'la familia no modifica objetos del bucket');
select pg_temp.como(:admin);
select is_empty($$select 1 from storage.objects where bucket_id = 'fotos-perfil'$$, 'ni la administración lee el bucket con la API');
reset role;
set local role anon;
select is_empty($$select 1 from storage.objects where bucket_id = 'fotos-perfil'$$, 'sin sesión no se listan objetos');
select throws_ok('select 1 from public.fotos_perfil', '42501', null, 'sin sesión no se leen fotos');
reset role;

-- ─── Carga ─────────────────────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como(:andrade);
select throws_ok(
  format($$select public.familia_registrar_foto(%L, %L, %L, 480, 640)$$, :andrade, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f001.jpg'),
  '42501', null, 'la familia no registra fotos sin pasar por el servidor');
select ok((select public.familia_puede_cambiar_foto(:mateo)), 'la familia puede cambiar la foto de su alumno');
select ok(not (select public.familia_puede_cambiar_foto(:tomas)), 'la familia no puede cambiar la foto de un alumno ajeno');
reset role;

set local role service_role;
select throws_ok(format($$select * from pg_temp.registrar(%L, %L, %L)$$, :benitez, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f001.jpg'),
  '42501', 'No puedes cambiar la foto de ese alumno.', 'otra familia no carga la foto de un alumno ajeno');
select throws_ok(format($$select * from pg_temp.registrar(%L, %L, %L)$$, :andrade, :lucia, :mateo || '/99000000-0000-4000-8000-00000000f001.jpg'),
  'P0001', 'La foto no corresponde a ese alumno.', 'la ruta debe ser la del alumno');
select throws_ok(format($$select * from pg_temp.registrar(%L, %L, %L)$$, :andrade, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f0aa.jpg'),
  'P0001', 'No encontramos la foto subida. Vuelve a intentarlo.', 'el objeto debe existir');
select throws_ok(format($$select * from pg_temp.registrar(%L, %L, %L)$$, :andrade, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f004.jpg'),
  'P0001', 'La foto no tiene el formato esperado.', 'solo se registra el JPEG normalizado');
select throws_ok(format($$select * from pg_temp.registrar(%L, %L, %L)$$, :andrade, :mateo, '../' || :mateo || '/x.jpg'),
  'P0001', 'La foto no corresponde a ese alumno.', 'rechaza rutas con otra forma');

select results_eq(
  format($$select ruta_anterior from pg_temp.registrar(%L, %L, %L)$$, :andrade, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f001.jpg'),
  $$values (null::text)$$, 'la primera carga no sustituye nada');
select set_config('prueba.v1', (select id::text from public.fotos_perfil where ruta like '%f001.jpg'), true);
select throws_ok(format($$select * from pg_temp.registrar(%L, %L, %L)$$, :andrade, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f001.jpg'),
  'P0001', 'Esa foto ya está registrada.', 'un objeto no se registra dos veces');
reset role;

-- ─── Lectura ───────────────────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como(:andrade);
select results_eq($$select id::text from public.fotos_perfil$$, $$select current_setting('prueba.v1')$$, 'la familia ve la foto vigente de su alumno');
select pg_temp.como(:benitez);
select is_empty($$select 1 from public.fotos_perfil$$, 'otra familia no ve la foto');
select is_empty(format($$select 1 from public.fotos_perfil where id = %L$$, current_setting('prueba.v1')), 'otra familia no la ve ni por su identificador');
select pg_temp.como(:entrenador);
select is_empty($$select 1 from public.fotos_perfil$$, 'los entrenadores no ven fotos');
select pg_temp.como(:admin);
select results_eq($$select id::text, estado from public.fotos_perfil$$, $$select current_setting('prueba.v1'), 'vigente'::text$$, 'la administración ve la foto');
select throws_ok($$insert into public.fotos_perfil (alumno_id, ruta, ancho, alto, tamano_bytes, subida_por)
  values ('a0000000-0000-4000-8000-0000000000a1', 'x', 1, 1, 1, 'd0000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'nadie escribe la tabla directamente');
select throws_ok($$update public.fotos_perfil set estado = 'retirada'$$, '42501', null, 'nadie cambia el estado directamente');
reset role;

-- ─── Sustitución ───────────────────────────────────────────────────────────

set local role service_role;
select results_eq(
  format($$select ruta_anterior from pg_temp.registrar(%L, %L, %L)$$, :andrade, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f002.jpg'),
  format($$values (%L::text)$$, :mateo || '/99000000-0000-4000-8000-00000000f001.jpg'),
  'la sustitución devuelve el objeto anterior para eliminarlo');
reset role;
select set_config('prueba.v2', (select id::text from public.fotos_perfil where ruta like '%f002.jpg'), true);
select results_eq(
  $$select estado, cerrada_por::text from public.fotos_perfil where id = current_setting('prueba.v1')::uuid$$,
  $$values ('sustituida'::text, 'a0000000-0000-4000-8000-000000000001'::text)$$, 'la versión anterior queda sustituida');
select is((select count(*)::int from public.fotos_perfil where alumno_id = 'a0000000-0000-4000-8000-0000000000a1' and estado = 'vigente'), 1,
  'queda una sola foto vigente');

set local role authenticated;
select pg_temp.como(:andrade);
select is_empty(format($$select 1 from public.fotos_perfil where id = %L$$, current_setting('prueba.v1')), 'la familia ya no ve la versión sustituida');
select results_eq($$select id::text from public.fotos_perfil$$, $$select current_setting('prueba.v2')$$, 'la familia ve solo la nueva');
select pg_temp.como(:admin);
select is_empty(format($$select 1 from public.fotos_perfil where id = %L and estado = 'vigente'$$, current_setting('prueba.v1')),
  'la versión sustituida no cuenta como vigente para la administración');
reset role;

-- ─── Retiro por la familia ─────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como(:benitez);
select throws_ok(format($$select public.familia_retirar_foto(%L)$$, :mateo), '42501', null, 'otra familia no retira la foto');
select pg_temp.como(:admin);
select throws_ok(format($$select public.familia_retirar_foto(%L)$$, :mateo), '42501', null, 'la administración usa su propio retiro');
select pg_temp.como(:andrade);
select is(public.familia_retirar_foto(:mateo), :mateo || '/99000000-0000-4000-8000-00000000f002.jpg', 'la familia retira la foto y recibe el objeto a eliminar');
select is_empty($$select 1 from public.fotos_perfil$$, 'la familia ya no ve fotos de Mateo');
select is(public.familia_retirar_foto(:mateo), null, 'retirar sin foto vigente no cambia nada');
reset role;
select results_eq(
  $$select estado, motivo from public.fotos_perfil where id = current_setting('prueba.v2')::uuid$$,
  $$values ('retirada'::text, null::text)$$, 'la versión queda retirada');

-- ─── Retiro por la administración ──────────────────────────────────────────

set local role service_role;
select * from pg_temp.registrar(:andrade, :mateo, :mateo || '/99000000-0000-4000-8000-00000000f003.jpg');
reset role;
set local role authenticated;
select pg_temp.como(:andrade);
select throws_ok(format($$select public.admin_retirar_foto(%L, 'motivo')$$, :mateo), '42501', null, 'la familia no usa el retiro administrativo');
select pg_temp.como(:admin);
select throws_ok(format($$select public.admin_retirar_foto(%L, '   ')$$, :mateo), 'P0001', 'Escribe el motivo del retiro.', 'el retiro administrativo pide motivo');
select throws_ok(format($$select public.admin_retirar_foto(%L, 'x')$$, 'a0000000-0000-4000-8000-0000000000ff'), 'P0001', 'No existe ese alumno.',
  'rechaza un alumno inexistente');
select is(public.admin_retirar_foto(:mateo, '  Pedido   de la familia '), :mateo || '/99000000-0000-4000-8000-00000000f003.jpg',
  'la administración retira la foto con motivo');
reset role;
select results_eq(
  $$select estado, motivo, cerrada_por::text from public.fotos_perfil where ruta like '%f003.jpg'$$,
  $$values ('retirada'::text, 'Pedido de la familia'::text, 'd0000000-0000-4000-8000-000000000001'::text)$$, 'el retiro guarda motivo y autor');
select results_eq(
  $$select accion, actor::text, detalle ->> 'por', detalle ->> 'motivo' from public.registro_cambios
    where entidad = 'foto' and alumno_id = 'a0000000-0000-4000-8000-0000000000a1' order by id$$,
  $$values ('subir_foto'::text, 'a0000000-0000-4000-8000-000000000001'::text, null::text, null::text),
           ('sustituir_foto', 'a0000000-0000-4000-8000-000000000001', null, null),
           ('retirar_foto', 'a0000000-0000-4000-8000-000000000001', 'familia', null),
           ('subir_foto', 'a0000000-0000-4000-8000-000000000001', null, null),
           ('retirar_foto', 'd0000000-0000-4000-8000-000000000001', 'administración', 'Pedido de la familia')$$,
  'cada carga, sustitución y retiro queda en el historial con su autor');
select is((select count(*)::int from public.fotos_perfil where alumno_id = 'a0000000-0000-4000-8000-0000000000a1'), 3, 'las versiones no se borran');

-- ─── Vínculo revocado y alumno archivado ───────────────────────────────────

set local role service_role;
select * from pg_temp.registrar(:andrade, :lucia, :lucia || '/99000000-0000-4000-8000-00000000f005.jpg');
select * from pg_temp.registrar(:benitez, :tomas, :tomas || '/99000000-0000-4000-8000-00000000f006.jpg');
reset role;
update public.familia_alumnos set revocado_en = now() - interval '1 second'
where familia_id = 'a0000000-0000-4000-8000-0000000000f1' and alumno_id = 'a0000000-0000-4000-8000-0000000000a2';
set local role authenticated;
select pg_temp.como(:andrade);
select is_empty($$select 1 from public.fotos_perfil$$, 'con el vínculo revocado la familia deja de ver la foto');
select ok(not (select public.familia_puede_cambiar_foto(:lucia)), 'con el vínculo revocado no puede cambiarla');
select throws_ok(format($$select public.familia_retirar_foto(%L)$$, :lucia), '42501', null, 'con el vínculo revocado no puede retirarla');
select pg_temp.como(:admin);
select is((select count(*)::int from public.fotos_perfil where alumno_id = 'a0000000-0000-4000-8000-0000000000a2' and estado = 'vigente'), 1,
  'la administración sigue viendo la foto vigente');
reset role;
set local role service_role;
select throws_ok(format($$select * from pg_temp.registrar(%L, %L, %L)$$, :andrade, :lucia, :lucia || '/99000000-0000-4000-8000-00000000f005.jpg'),
  '42501', 'No puedes cambiar la foto de ese alumno.', 'con el vínculo revocado el servidor no registra la carga');
reset role;

update public.alumnos set archivado_en = now() where id = 'b0000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select pg_temp.como(:benitez);
select is_empty($$select 1 from public.fotos_perfil$$, 'la familia no ve la foto de un alumno archivado');
reset role;

select * from finish();
rollback;
