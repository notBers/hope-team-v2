-- Enlaces de contraseña, clientes externos, altas solo por invitación y ficha ampliada. Datos ficticios; todo se deshace.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', case p
    when 'equipo' then 'd0000000-0000-4000-8000-000000000001'
    when 'comercial' then 'd0000000-0000-4000-8000-000000000002'
    when 'general' then 'd0000000-0000-4000-8000-000000000003'
    when 'familia' then 'a0000000-0000-4000-8000-000000000001'
    when 'ruiz' then 'e1000000-0000-4000-8000-000000000001' end)::text, true);
  select null::void;
$$;
create temp table t (k text primary key, v text);
grant select, insert, update, delete on t to authenticated, anon;
create function pg_temp.v(p text) returns text language sql stable as $$ select v from t where k = p $$;
create function pg_temp.enlace(p_k text, p_usuario uuid) returns void language sql as $$
  insert into t select p_k, token from public.admin_crear_enlace_contrasena(p_usuario) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ─── Enlaces de contraseña ─────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('familia');
select throws_ok($$select * from public.admin_crear_enlace_contrasena('b0000000-0000-4000-8000-000000000001')$$, '42501', null, 'una familia no crea enlaces');
select throws_ok($$select * from public.admin_accesos()$$, '42501', null, 'ni lee los accesos');
select throws_ok($$select * from public.enlaces_contrasena$$, '42501', null, 'nadie lee la tabla de enlaces');
select pg_temp.como('ruiz');
select throws_ok($$select * from public.admin_crear_enlace_contrasena('a0000000-0000-4000-8000-000000000001')$$, '42501', null, 'un entrenador tampoco');
select pg_temp.como('comercial');
select throws_ok($$select * from public.admin_crear_enlace_contrasena('d0000000-0000-4000-8000-000000000003')$$, '42501', null, 'un área no toma la cuenta de la administración general');
select throws_ok($$select * from public.admin_crear_enlace_contrasena('d0000000-0000-4000-8000-000000000001')$$, '42501', null, 'ni la de otra área');
select throws_ok($$select * from public.admin_crear_enlace_contrasena('e1000000-0000-4000-8000-000000000001')$$, '42501', null, 'ni la de un entrenador sin llevar la academia');
select throws_ok($$select * from public.admin_crear_enlace_contrasena('00000000-0000-4000-8000-000000000000')$$, 'P0001', 'No encontramos esa cuenta.', 'rechaza una cuenta que no existe');
select lives_ok($$select pg_temp.enlace('uno', 'a0000000-0000-4000-8000-000000000001')$$, 'crea el enlace de una familia');
select lives_ok($$select pg_temp.enlace('dos', 'a0000000-0000-4000-8000-000000000001')$$, 'y otro después');
select pg_temp.como('general');
select lives_ok($$select pg_temp.enlace('admin', 'd0000000-0000-4000-8000-000000000001')$$, 'la general sí restablece a un administrador');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select estado from public.consultar_enlace_contrasena(pg_temp.v('uno'))), 'cancelado', 'el segundo enlace cancela el primero');
select is((select email from public.consultar_enlace_contrasena(pg_temp.v('uno'))), null, 'y ya no revela el correo');
select is((select estado from public.consultar_enlace_contrasena(pg_temp.v('dos'))), 'vigente', 'el segundo está vigente');
select is((select estado from public.consultar_enlace_contrasena('nada')), 'no_existe', 'uno inventado no existe');
select throws_ok($$select public.usar_enlace_contrasena(pg_temp.v('uno'), 'contrasena-nueva-1')$$, 'P0001', null, 'el cancelado no sirve');
select throws_ok($$select public.usar_enlace_contrasena(pg_temp.v('dos'), 'corta')$$, 'P0001', null, 'pide al menos ocho caracteres');
select lives_ok($$select public.usar_enlace_contrasena(pg_temp.v('dos'), 'contrasena-nueva-1')$$, 'cambia la contraseña');
select throws_ok($$select public.usar_enlace_contrasena(pg_temp.v('dos'), 'contrasena-nueva-2')$$, 'P0001', null, 'una sola vez');
reset role;
select ok((select encrypted_password = extensions.crypt('contrasena-nueva-1', encrypted_password) from auth.users where id = 'a0000000-0000-4000-8000-000000000001'), 'y queda guardada con cifrado');
select ok(not exists (select 1 from public.registro_cambios where detalle::text like '%contrasena-nueva%' or detalle::text like '%' || pg_temp.v('dos') || '%'), 'ni la contraseña ni el enlace quedan en el historial');

-- ─── Clientes externos ─────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('comercial');
insert into t values ('externo', public.admin_crear_familia(gen_random_uuid(), 'Cliente de prueba')::text);
select lives_ok($$select public.admin_guardar_contacto_cuenta(pg_temp.v('externo')::uuid, ' Cliente@Correo.test ', '55 0000 0001', true)$$, 'Ursu marca a un cliente externo');
select is((select correo || '|' || externa from public.familias where id = pg_temp.v('externo')::uuid), 'cliente@correo.test|true', 'con su correo normalizado');
select is((select estado from public.admin_accesos() where id = pg_temp.v('externo')::uuid), 'sin_invitar', 'y aparece por invitar');
select throws_ok($$select public.admin_guardar_contacto_cuenta((select familia_id from public.familia_miembros where user_id = 'a0000000-0000-4000-8000-000000000001' limit 1), null, null, true)$$, 'P0001', null, 'una cuenta con alumnos no es externa');
select pg_temp.como('familia');
select throws_ok($$select public.admin_guardar_contacto_cuenta(pg_temp.v('externo')::uuid, null, null, false)$$, '42501', null, 'una familia no cambia contactos');

-- ─── Altas y tarea diaria ──────────────────────────────────────────────────
reset role;
select set_config('request.jwt.claims', '', true);
select is(has_function_privilege('authenticated', 'privado.tarea_diaria()', 'execute'), false, 'nadie con sesión ejecuta la tarea diaria');
select is(has_function_privilege('anon', 'privado.tarea_diaria()', 'execute'), false, 'ni sin sesión');
select ok(exists (select 1 from pg_trigger where tgname = 'altas_solo_por_invitacion' and tgenabled = 'O'), 'el registro público está cerrado');

-- ─── Ficha ampliada ────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('equipo');
select lives_ok($$select public.admin_guardar_datos_alumno('a0000000-0000-4000-8000-0000000000a1', '{"apodo":"Teo","fecha_nacimiento":"2014-05-01","fecha_ingreso":"2024-01-15","padre":"Papá","madre":"Mamá","emergencia_telefono":"55 0000 0001 / 55 0000 0002","poliza":"P-1","hospital":"Centro","alergias":"Ninguna"}')$$, 'guarda la ficha completa');
select throws_ok($$select public.admin_guardar_datos_alumno('a0000000-0000-4000-8000-0000000000a1', '{"fecha_nacimiento":"2014-05-01","fecha_ingreso":"2014-05-01"}')$$, 'P0001', 'Revisa la fecha de ingreso.', 'nadie entra al equipo el día en que nace');
select is((select tiene_alertas from (select pg_temp.como('ruiz')) c, public.entrenador_alumnos() where id = 'a0000000-0000-4000-8000-0000000000a1'), false, '«Ninguna» no es una alerta médica');
select pg_temp.como('familia');
select lives_ok($$select public.familia_guardar_datos_alumno('a0000000-0000-4000-8000-0000000000a1', '{"apodo":"Mat","fecha_nacimiento":"2014-05-01","fecha_ingreso":"2020-01-01","alergias":"Nuez"}')$$, 'la familia actualiza la ficha');
select is((select apodo || '|' || fecha_ingreso from public.alumno_datos where alumno_id = 'a0000000-0000-4000-8000-0000000000a1'), 'Mat|2024-01-15', 'pero no la fecha de ingreso');
select pg_temp.como('ruiz');
select is((select tiene_alertas from public.entrenador_alumnos() where id = 'a0000000-0000-4000-8000-0000000000a1'), true, 'una alergia sí avisa al entrenador');
select * from finish();
rollback;
