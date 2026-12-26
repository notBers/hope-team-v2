-- T026: galería privada. Comprueba quién ve cada álbum y cada foto según la
-- audiencia aprobada al publicar y el acceso vigente, la vista previa, la
-- publicación de cambios, el retiro, el archivo y que el bucket solo se usa
-- desde el servidor. Identidades sintéticas de supabase/seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(145);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
grant execute on function pg_temp.como(text) to anon, authenticated;

-- Foto n del álbum, ya guardada por el servidor: imagen grande y miniatura.
create function pg_temp.objetos(p_album uuid, p_foto uuid, p_mime text default 'image/jpeg') returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('galeria', p_album || '/' || p_foto || '.jpg', null, jsonb_build_object('mimetype', p_mime, 'size', 300000)),
    ('galeria', p_album || '/' || p_foto || '-m.jpg', null, jsonb_build_object('mimetype', p_mime, 'size', 30000));
$$;

create function pg_temp.foto(n int) returns uuid language sql immutable as $$
  select ('97000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
grant execute on function pg_temp.foto(int) to authenticated;

create function pg_temp.registrar(p_album uuid, n int) returns uuid language sql as $$
  select public.admin_registrar_foto_album(p_album, pg_temp.foto(n), p_album || '/' || pg_temp.foto(n) || '.jpg',
    p_album || '/' || pg_temp.foto(n) || '-m.jpg', 1600, 1200, 'foto-' || n || '.jpg')
$$;
grant execute on function pg_temp.registrar(uuid, int) to authenticated;

-- Versión actual del álbum (lectura como postgres).
create function pg_temp.version(p_album uuid) returns int language sql security definer as $$
  select version from public.albumes where id = p_album
$$;
grant execute on function pg_temp.version(uuid) to authenticated;

create function pg_temp.vista_previa(p_album uuid) returns uuid[] language sql as $$
  select coalesce(array_agg(familia_id order by familia_id), '{}') from public.admin_destinatarios_album(p_album, false)
$$;
grant execute on function pg_temp.vista_previa(uuid) to authenticated;

create function pg_temp.publicar(p_album uuid) returns int language sql as $$
  select public.admin_publicar_album(p_album, pg_temp.version(p_album), pg_temp.vista_previa(p_album), true)
$$;
grant execute on function pg_temp.publicar(uuid) to authenticated;

create function pg_temp.albumes() returns setof uuid language sql as $$
  select id from public.familia_albumes(null, null, 48)
$$;
grant execute on function pg_temp.albumes() to authenticated;

\set andrade '''a0000000-0000-4000-8000-000000000001'''
\set benitez '''b0000000-0000-4000-8000-000000000001'''
\set carrera '''c0000000-0000-4000-8000-000000000002'''
\set admin '''d0000000-0000-4000-8000-000000000001'''
\set entrenador '''e1000000-0000-4000-8000-000000000001'''
\set f_andrade '''a0000000-0000-4000-8000-0000000000f1'''
\set f_benitez '''b0000000-0000-4000-8000-0000000000f1'''
\set mateo '''a0000000-0000-4000-8000-0000000000a1'''
\set tomas '''b0000000-0000-4000-8000-0000000000a1'''
\set sub12a '''e0000000-0000-4000-8000-000000000002'''
\set sub14a '''e0000000-0000-4000-8000-000000000004'''
\set grupo_mat_tomas '''f0000000-0000-4000-8000-000000000003'''
\set album '''96000000-0000-4000-8000-000000000001'''
\set album2 '''96000000-0000-4000-8000-000000000002'''
\set album3 '''96000000-0000-4000-8000-000000000003'''

select pg_temp.objetos(:album, pg_temp.foto(n)) from generate_series(1, 30) n;
select pg_temp.objetos(:album2, pg_temp.foto(n)) from generate_series(101, 102) n;
select pg_temp.objetos(:album3, pg_temp.foto(201));
select pg_temp.objetos(:album, pg_temp.foto(99), 'image/png');

-- ─── Bucket y tablas ───────────────────────────────────────────────────────

select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'galeria'$$,
  $$values (false, 5242880::bigint, array['image/jpeg'])$$,
  'el bucket es privado, admite solo JPEG y hasta 5 MiB'
);

set local role authenticated;
select pg_temp.como(:andrade);
select is_empty($$select 1 from storage.objects where bucket_id = 'galeria'$$, 'la familia no lista objetos del bucket');
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('galeria', %L)$$, :album || '/x.jpg'),
  '42501', null, 'la familia no sube directamente al bucket');
select pg_temp.como(:admin);
select is_empty($$select 1 from storage.objects where bucket_id = 'galeria'$$, 'ni la administración lee el bucket con la API');
reset role;
set local role anon;
select is_empty($$select 1 from storage.objects where bucket_id = 'galeria'$$, 'sin sesión no se listan objetos');
select throws_ok('select 1 from public.albumes', '42501', null, 'sin sesión no se leen álbumes');
select throws_ok('select * from public.familia_albumes(null, null, 10)', '42501', null, 'sin sesión no se consultan álbumes');
select throws_ok(format('select public.galeria_ruta_foto(%L, true)', pg_temp.foto(1)), '42501', null, 'sin sesión no se piden fotos');
reset role;

-- ─── Borrador ──────────────────────────────────────────────────────────────

set local role authenticated;
select pg_temp.como(:andrade);
select throws_ok(format($$select public.admin_guardar_album(%L, 0, 'Torneo', current_date, null)$$, :album),
  '42501', null, 'una familia no crea álbumes');
select pg_temp.como(:entrenador);
select throws_ok(format($$select public.admin_guardar_album(%L, 0, 'Torneo', current_date, null)$$, :album),
  '42501', null, 'un entrenador no crea álbumes');

select pg_temp.como(:admin);
select throws_ok(format($$select public.admin_guardar_album(%L, 0, '  ', current_date, null)$$, :album),
  'P0001', 'Escribe el título.', 'el título es obligatorio');
select throws_ok(format($$select public.admin_guardar_album(%L, 0, 'Torneo', null, null)$$, :album),
  'P0001', 'Elige la fecha del evento.', 'la fecha es obligatoria');
select is(public.admin_guardar_album(:album, 0, 'Torneo de diciembre', '2026-12-12', E'Fotos del torneo.  \r\n'), 1, 'crea el borrador');
select is(public.admin_guardar_album(:album, 0, 'Torneo de diciembre', '2026-12-12', 'Fotos del torneo.'), 1,
  'repetir el alta no crea otro álbum');
select is((select descripcion from public.albumes where id = :album), 'Fotos del torneo.', 'la descripción se guarda limpia');
select throws_ok(format($$select public.admin_guardar_album(%L, 5, 'Otro', '2026-12-12', null)$$, :album),
  'P0001', 'El álbum cambió mientras lo editabas. Recarga la página y revisa los cambios.', 'una versión vieja no sobrescribe');

select throws_ok(format($$select public.admin_publicar_album(%L, 1, '{}', true)$$, :album),
  'P0001', 'Elige quién puede ver el álbum.', 'no se publica sin audiencia');
select throws_ok(format($$select public.admin_guardar_audiencia_album(%L, 1, 'grupo', null, null)$$, :album),
  'P0001', 'Elige un grupo activo.', 'el grupo debe existir');
select throws_ok(format($$select public.admin_guardar_audiencia_album(%L, 1, 'familias', null, '{}')$$, :album),
  'P0001', 'Elige al menos una familia.', 'la lista de familias no puede ir vacía');
select is(public.admin_guardar_audiencia_album(:album, 1, 'grupo', :sub12a, null), 2, 'elige el grupo Sub 12 masculino A');

select throws_ok(format($$select public.admin_publicar_album(%L, 2, %L, true)$$, :album, array[:f_andrade]::uuid[]),
  'P0001', 'Añade al menos una foto antes de publicar.', 'no se publica un álbum vacío');

-- Fotos.
select throws_ok(format($$select pg_temp.registrar(%L, 99)$$, :album),
  'P0001', 'No encontramos la foto subida. Vuelve a intentarlo.', 'el objeto debe ser JPEG');
select throws_ok(format($$select public.admin_registrar_foto_album(%L, %L, %L, %L, 10, 10, null)$$,
  :album, pg_temp.foto(1), :album2 || '/' || pg_temp.foto(1) || '.jpg', :album2 || '/' || pg_temp.foto(1) || '-m.jpg'),
  'P0001', 'La foto no corresponde a ese álbum.', 'la ruta debe ser la del álbum');
select is(pg_temp.registrar(:album, n), pg_temp.foto(n), 'registra la foto ' || n) from generate_series(1, 30) n;
select is(pg_temp.registrar(:album, 1), pg_temp.foto(1), 'repetir el registro no duplica la foto');
select is((select count(*)::int from public.galeria_fotos where album_id = :album), 30, 'el álbum tiene 30 fotos');
select is((select portada_id from public.albumes where id = :album), pg_temp.foto(1), 'la primera foto es la portada');
select is(public.galeria_ruta_foto(pg_temp.foto(1), true), :album || '/' || pg_temp.foto(1) || '-m.jpg',
  'la administración ve la miniatura del borrador');

-- Antes de publicar nadie más lo ve.
select pg_temp.como(:andrade);
select is_empty('select pg_temp.albumes()', 'la familia no ve un borrador');
select is(public.galeria_ruta_foto(pg_temp.foto(1), false), null, 'la familia no recibe una foto del borrador');
select is_empty($$select 1 from public.albumes$$, 'la familia no lee la tabla de álbumes');
select is_empty($$select 1 from public.galeria_fotos$$, 'la familia no lee la tabla de fotos');

-- ─── Vista previa y publicación ────────────────────────────────────────────

select pg_temp.como(:admin);
select results_eq(format('select familia, alumnos, representantes, acceso_vigente from public.admin_destinatarios_album(%L, false)', :album),
  $$values ('Familia Andrade'::text, 'Mateo Andrade'::text, 1, true)$$, 'la vista previa muestra la familia y el alumno del grupo');
select throws_ok(format($$select public.admin_publicar_album(%L, %s, %L, false)$$, :album, pg_temp.version(:album), array[:f_andrade]::uuid[]),
  'P0001', 'Confirma que las fotos cuentan con la autorización de uso de imagen.', 'publicar exige confirmar la autorización de imagen');
select throws_ok(format($$select public.admin_publicar_album(%L, %s, %L, true)$$, :album, pg_temp.version(:album), array[:f_benitez]::uuid[]),
  'P0001', 'Las familias cambiaron después de la vista previa (ahora son 1). Revísalas antes de publicar.',
  'no se publica si la audiencia no es la de la vista previa');
select throws_ok(format($$select public.admin_publicar_album(%L, 2, %L, true)$$, :album, array[:f_andrade]::uuid[]),
  'P0001', 'El álbum cambió mientras lo editabas. Recarga la página y revisa los cambios.', 'no se publica una versión anterior');
select throws_ok(format($$select public.admin_guardar_audiencia_album(%L, null, 'academia', null, null)$$, :album),
  'P0001', 'Revisa la versión del álbum.', 'cambiar la audiencia requiere versión');
select throws_ok(format($$select public.admin_publicar_album(%L, null, %L, true)$$, :album, array[:f_andrade]::uuid[]),
  'P0001', 'Revisa la versión del álbum.', 'publicar requiere la versión revisada');

-- Simula un alta justo después de validar las familias, antes de guardarlas.
reset role;
create function pg_temp.alta_durante_publicacion() returns trigger language plpgsql as $$
begin
  update public.asignaciones_grupo set vigente_hasta = now()
    where matricula_id = 'f0000000-0000-4000-8000-000000000003';
  insert into public.asignaciones_grupo (matricula_id, grupo_id)
    values ('f0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000002');
  return new;
end;
$$;
create trigger alta_durante_publicacion after insert on public.album_publicaciones
  for each row execute function pg_temp.alta_durante_publicacion();
set local role authenticated;
select is(pg_temp.publicar(:album), 1, 'publica para una familia');
select is((select array_agg(familia_id) from public.album_destinatarios
  where publicacion_id = (select publicacion_id from public.albumes where id = :album)),
  array[:f_andrade]::uuid[], 'el alta entre validación y escritura no amplía la audiencia');
reset role;
drop trigger alta_durante_publicacion on public.album_publicaciones;
delete from public.asignaciones_grupo where matricula_id = :grupo_mat_tomas and grupo_id = :sub12a;
update public.asignaciones_grupo set vigente_hasta = null where matricula_id = :grupo_mat_tomas;
set local role authenticated;
select is(public.admin_publicar_album(:album, pg_temp.version(:album) - 1, array[:f_andrade]::uuid[], true), 1,
  'repetir la publicación no crea otra');
select is((select count(*)::int from public.album_publicaciones where album_id = :album), 1, 'queda una sola publicación');
select results_eq($$select cambios_sin_publicar, pendientes from public.admin_albumes('publicado', null, null, 24)$$,
  $$values (false, 0)$$, 'recién publicado no tiene cambios pendientes');
select results_eq(format($$select accion, audiencia_nombre, familias, fotos, autorizacion_confirmada from public.album_publicaciones where album_id = %L$$, :album),
  $$values ('publicar'::text, 'Grupo Sub 12 masculino A'::text, 1, 30, true)$$, 'la publicación guarda audiencia, totales y la confirmación');

-- Quién lo ve.
select pg_temp.como(:andrade);
select results_eq('select pg_temp.albumes()', format('values (%L::uuid)', :album), 'la familia del grupo ve el álbum');
select results_eq($$select titulo, fotos, portada_id = pg_temp.foto(1) from public.familia_albumes(null, null, 12)$$,
  $$values ('Torneo de diciembre'::text, 30, true)$$, 'con título, número de fotos y portada');
select is(public.galeria_ruta_foto(pg_temp.foto(2), false), :album || '/' || pg_temp.foto(2) || '.jpg', 'recibe la imagen grande');
select is(public.galeria_ruta_foto(pg_temp.foto(2), true), :album || '/' || pg_temp.foto(2) || '-m.jpg', 'y la miniatura');
select pg_temp.como(:benitez);
select is_empty('select pg_temp.albumes()', 'una familia de otro grupo no ve el álbum');
select is(public.galeria_ruta_foto(pg_temp.foto(2), false), null, 'ni recibe la foto por su identificador');
select is_empty(format('select 1 from public.familia_fotos_album(%L, null, 24)', :album), 'ni lista sus fotos');
select is_empty(format('select 1 from public.familia_foto_album(%L)', pg_temp.foto(2)), 'ni abre una foto');
select pg_temp.como(:carrera);
select is_empty('select pg_temp.albumes()', 'una familia sin alumnos no ve el álbum');
select pg_temp.como(:entrenador);
select is_empty('select pg_temp.albumes()', 'un entrenador no ve álbumes');
select is(public.galeria_ruta_foto(pg_temp.foto(2), true), null, 'ni recibe miniaturas');

-- Páginas y recorrido.
select pg_temp.como(:andrade);
select is((select count(*)::int from public.familia_fotos_album(:album, null, 24)), 24, 'la primera página trae 24 fotos');
select results_eq(format('select id from public.familia_fotos_album(%L, (select max(orden) from public.familia_fotos_album(%L, null, 24)), 24)', :album, :album),
  $$select pg_temp.foto(n) from generate_series(25, 30) n$$, 'la segunda página sigue sin huecos ni repetidas');
select results_eq(format('select posicion, total, anterior, siguiente from public.familia_foto_album(%L)', pg_temp.foto(2)),
  $$values (2::bigint, 30::bigint, pg_temp.foto(1), pg_temp.foto(3))$$, 'una foto conoce su posición y sus vecinas');

-- ─── Cambios después de publicar ───────────────────────────────────────────

reset role;
select pg_temp.objetos(:album, pg_temp.foto(31));
set local role authenticated;
select pg_temp.como(:admin);
select is(pg_temp.registrar(:album, 31), pg_temp.foto(31), 'añade una foto al álbum publicado');
select ok(public.admin_elegir_portada_album(:album, pg_temp.foto(31)) > 0, 'elige la foto nueva como portada');
select ok(public.admin_guardar_album(:album, pg_temp.version(:album), 'Torneo de diciembre (final)', '2026-12-12', 'Fotos del torneo.')
  = pg_temp.version(:album), 'corrige el título y devuelve la versión nueva');
select results_eq($$select cambios_sin_publicar, pendientes from public.admin_albumes('publicado', null, null, 24)$$,
  $$values (true, 1)$$, 'el listado señala los cambios sin publicar');
select pg_temp.como(:andrade);
select results_eq($$select titulo, fotos, portada_id = pg_temp.foto(1) from public.familia_albumes(null, null, 12)$$,
  $$values ('Torneo de diciembre'::text, 30, true)$$, 'la familia sigue viendo lo publicado');
select is(public.galeria_ruta_foto(pg_temp.foto(31), true), null, 'la foto nueva no se sirve antes de publicarla');
select pg_temp.como(:admin);
select is(pg_temp.publicar(:album), 1, 'publica los cambios');
select pg_temp.como(:andrade);
select results_eq($$select titulo, fotos, portada_id = pg_temp.foto(31) from public.familia_albumes(null, null, 12)$$,
  $$values ('Torneo de diciembre (final)'::text, 31, true)$$, 'la familia ve el título, la foto y la portada nuevos');

-- Retiro de una foto: deja de servirse en el momento.
select pg_temp.como(:andrade);
select throws_ok(format($$select public.admin_retirar_foto_album(%L, 'x')$$, pg_temp.foto(31)), '42501', null, 'una familia no retira fotos');
select pg_temp.como(:admin);
select throws_ok(format($$select public.admin_retirar_foto_album(%L, ' ')$$, pg_temp.foto(31)),
  'P0001', 'Escribe el motivo del retiro.', 'retirar una foto exige motivo');
select is(public.admin_retirar_foto_album(pg_temp.foto(31), 'Lo pidió la familia'),
  array[:album || '/' || pg_temp.foto(31) || '.jpg', :album || '/' || pg_temp.foto(31) || '-m.jpg'], 'devuelve los objetos para eliminarlos');
select is(public.admin_retirar_foto_album(pg_temp.foto(31), 'Lo pidió la familia'), null, 'retirarla otra vez no devuelve nada');
select is((select portada_id from public.albumes where id = :album), pg_temp.foto(1), 'la portada vuelve a la primera foto');
select is(public.galeria_ruta_foto(pg_temp.foto(31), true), null, 'la administración tampoco recibe la foto retirada');
select pg_temp.como(:andrade);
select is(public.galeria_ruta_foto(pg_temp.foto(31), false), null, 'la familia ya no recibe la foto retirada');
select results_eq($$select fotos, portada_id = pg_temp.foto(1) from public.familia_albumes(null, null, 12)$$,
  $$values (30, true)$$, 'el álbum muestra 30 fotos y otra portada sin volver a publicar');

-- ─── Acceso vigente ────────────────────────────────────────────────────────

-- Vínculo familia-alumno revocado.
reset role;
update public.familia_alumnos set revocado_en = now() where alumno_id = :mateo and familia_id = :f_andrade;
set local role authenticated;
select pg_temp.como(:andrade);
select is_empty('select pg_temp.albumes()', 'con el vínculo del alumno revocado la familia deja de ver el álbum');
select is(public.galeria_ruta_foto(pg_temp.foto(2), true), null, 'ni la miniatura por URL directa');
reset role;
update public.familia_alumnos set revocado_en = null where alumno_id = :mateo and familia_id = :f_andrade;

-- Membresía del representante revocada.
update public.familia_miembros set revocado_en = now() where user_id = :andrade;
set local role authenticated;
select pg_temp.como(:andrade);
select is(public.galeria_ruta_foto(pg_temp.foto(2), false), null, 'un representante revocado no recibe la foto');
reset role;
update public.familia_miembros set revocado_en = null where user_id = :andrade;

-- Cambio de grupo: Mateo pasa al grupo B.
update public.asignaciones_grupo set vigente_hasta = now() where matricula_id = 'f0000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.como(:andrade);
select is_empty('select pg_temp.albumes()', 'si el alumno deja el grupo la familia deja de ver el álbum');
reset role;
update public.asignaciones_grupo set vigente_hasta = null where matricula_id = 'f0000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.como(:andrade);
select results_eq('select pg_temp.albumes()', format('values (%L::uuid)', :album), 'al recuperar el acceso lo vuelve a ver');

-- Quien entra al grupo después de publicar espera a la siguiente publicación.
reset role;
update public.asignaciones_grupo set vigente_hasta = now() where matricula_id = :grupo_mat_tomas;
insert into public.asignaciones_grupo (matricula_id, grupo_id) values (:grupo_mat_tomas, :sub12a);
set local role authenticated;
select pg_temp.como(:benitez);
select is_empty('select pg_temp.albumes()', 'una familia que entra al grupo después no ve el álbum publicado antes');
select pg_temp.como(:admin);
select results_eq(format('select familia, acceso_vigente from public.admin_destinatarios_album(%L, true)', :album),
  $$values ('Familia Andrade'::text, true)$$, 'la audiencia guardada sigue siendo la publicada');
select is(cardinality(pg_temp.vista_previa(:album)), 2, 'la vista previa ya la incluye');
select is(pg_temp.publicar(:album), 2, 'al volver a publicar entra en la audiencia');
select pg_temp.como(:benitez);
select results_eq('select pg_temp.albumes()', format('values (%L::uuid)', :album), 'y la familia nueva lo ve');
reset role;
delete from public.asignaciones_grupo where matricula_id = :grupo_mat_tomas and grupo_id = :sub12a;
update public.asignaciones_grupo set vigente_hasta = null where matricula_id = :grupo_mat_tomas;
set local role authenticated;
select pg_temp.como(:benitez);
select is_empty('select pg_temp.albumes()', 'al volver a su grupo deja de verlo');

-- ─── Familias elegidas y toda la academia ──────────────────────────────────

select pg_temp.como(:admin);
select is(public.admin_guardar_album(:album2, 0, 'Entrega de uniformes', '2026-11-20', null), 1, 'crea un segundo álbum');
select ok(public.admin_guardar_audiencia_album(:album2, 1, 'familias', null, array[:f_benitez]::uuid[]) = 2, 'lo dirige solo a la familia Benítez');
select pg_temp.registrar(:album2, 101);
select is(pg_temp.publicar(:album2), 1, 'publica para una familia elegida');
select pg_temp.como(:benitez);
select results_eq('select pg_temp.albumes()', format('values (%L::uuid)', :album2), 'la familia elegida lo ve');
select pg_temp.como(:andrade);
select results_eq('select pg_temp.albumes()', format('values (%L::uuid)', :album), 'otra familia no lo ve');
select is(public.galeria_ruta_foto(pg_temp.foto(101), true), null, 'ni recibe su miniatura');

select pg_temp.como(:admin);
select is(public.admin_guardar_album(:album3, 0, 'Inauguración', '2026-10-01', null), 1, 'crea un tercer álbum');
select ok(public.admin_guardar_audiencia_album(:album3, 1, 'academia', null, null) = 2, 'lo dirige a toda la academia');
select pg_temp.registrar(:album3, 201);
select is(pg_temp.publicar(:album3), 2, 'llega a las familias con alumnos matriculados');
select pg_temp.como(:carrera);
select is_empty('select pg_temp.albumes()', 'la familia sin alumnos no lo ve');
select pg_temp.como(:benitez);
select results_eq('select pg_temp.albumes()', format('values (%L::uuid), (%L::uuid)', :album2, :album3), 'la familia Benítez ve sus dos álbumes');
select results_eq($$select id from public.familia_albumes(null, null, 1)$$, format('values (%L::uuid)', :album2), 'el listado familiar pagina por fecha');
select results_eq(format($$select id from public.familia_albumes('2026-11-20', %L, 1)$$, :album2), format('values (%L::uuid)', :album3),
  'la página siguiente continúa desde el cursor');

-- ─── Retiro y archivo ──────────────────────────────────────────────────────

select pg_temp.como(:admin);
select throws_ok(format($$select public.admin_archivar_album(%L, true)$$, :album2), 'P0001', 'Retira el álbum antes de archivarlo.',
  'un álbum publicado no se archiva');
select throws_ok(format($$select public.admin_retirar_album(%L, '')$$, :album2), 'P0001', 'Escribe el motivo del retiro.', 'retirar exige motivo');
select lives_ok(format($$select public.admin_retirar_album(%L, 'Error de audiencia')$$, :album2), 'retira el álbum');
select pg_temp.como(:benitez);
select results_eq('select pg_temp.albumes()', format('values (%L::uuid)', :album3), 'la familia deja de ver el álbum retirado');
select is(public.galeria_ruta_foto(pg_temp.foto(101), false), null, 'ni recibe su foto por URL directa');
select pg_temp.como(:admin);
select is(public.galeria_ruta_foto(pg_temp.foto(101), true), :album2 || '/' || pg_temp.foto(101) || '-m.jpg', 'la administración conserva las fotos');
select lives_ok(format($$select public.admin_archivar_album(%L, true)$$, :album2), 'archiva el álbum retirado');
select throws_ok(format($$select public.admin_guardar_album(%L, %s, 'Otro título', '2026-11-20', null)$$, :album2, pg_temp.version(:album2)),
  'P0001', 'El álbum está archivado. Restáuralo antes de modificarlo.', 'un álbum archivado no se edita');
select throws_ok(format($$select pg_temp.registrar(%L, 102)$$, :album2), 'P0001', 'El álbum está archivado. Restáuralo antes de modificarlo.',
  'ni recibe fotos');
select results_eq($$select id from public.admin_albumes('archivados', null, null, 24)$$, format('values (%L::uuid)', :album2), 'aparece en archivados');
select lives_ok(format($$select public.admin_archivar_album(%L, false)$$, :album2), 'lo restaura');
select is(pg_temp.publicar(:album2), 1, 'y lo vuelve a publicar con otra vista previa');
select results_eq(format($$select accion from public.album_publicaciones where album_id = %L order by album_version$$, :album2),
  $$values ('publicar'::text), ('retirar'), ('publicar')$$, 'cada publicación y retiro queda en el historial');

-- ─── Historial y listado ───────────────────────────────────────────────────

select results_eq(format($$select accion, count(*)::int from public.registro_cambios where entidad = 'album' and entidad_id = %L group by accion order by accion$$, :album),
  $$values ('crear_album'::text, 1), ('editar_album', 1), ('elegir_audiencia', 1), ('elegir_portada', 1), ('publicar_album', 1),
    ('publicar_cambios', 2), ('retirar_foto', 1), ('subir_foto', 31)$$, 'el historial registra cada cambio una vez');
select results_eq($$select estado, count(*)::int from public.admin_albumes('activos', null, null, 24) group by estado$$,
  $$values ('publicado'::text, 3)$$, 'el listado administrativo muestra los tres álbumes');
select pg_temp.como(:andrade);
select throws_ok($$select * from public.admin_albumes('activos', null, null, 24)$$, '42501', null, 'una familia no usa el listado administrativo');
select throws_ok(format('select * from public.admin_destinatarios_album(%L, false)', :album), '42501', null, 'ni ve los destinatarios');
select is_empty($$select 1 from public.album_destinatarios$$, 'ni lee la audiencia guardada');
reset role;

select * from finish();
rollback;
