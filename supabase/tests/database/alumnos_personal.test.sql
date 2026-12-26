-- Expediente del alumno, lista del entrenador, estados y pausas en la emisión,
-- e invitaciones y permisos del personal. Datos ficticios; todo se deshace.
begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', case p
    when 'equipo' then 'd0000000-0000-4000-8000-000000000001'
    when 'comercial' then 'd0000000-0000-4000-8000-000000000002'
    when 'general' then 'd0000000-0000-4000-8000-000000000003'
    when 'ambas' then 'd0000000-0000-4000-8000-000000000004'
    when 'familia' then 'a0000000-0000-4000-8000-000000000001'
    when 'ajena' then 'b0000000-0000-4000-8000-000000000001'
    when 'ruiz' then 'e1000000-0000-4000-8000-000000000001'
    when 'vega' then 'e1000000-0000-4000-8000-000000000002'
    when 'mecanico' then 'e6000000-0000-4000-8000-000000000001' end)::text, true);
  select null::void;
$$;
create temp table ids (k text primary key, v uuid, t text);
grant select, insert on ids to authenticated, anon;
create function pg_temp.id(p text) returns uuid language sql stable as $$
  select case p when 'mateo' then 'a0000000-0000-4000-8000-0000000000a1'::uuid
    when 'lucia' then 'a0000000-0000-4000-8000-0000000000a2'::uuid
    when 'tomas' then 'b0000000-0000-4000-8000-0000000000a1'::uuid
    when 'eq' then '0a000000-0000-4000-8000-000000000001'::uuid
    when 'com' then '0a000000-0000-4000-8000-000000000002'::uuid
    else (select v from ids where k = p) end
$$;
create function pg_temp.token(p text) returns text language sql stable as $$ select t from ids where k = p $$;
create function pg_temp.invitar(p_k text, p_correo text, p_datos jsonb) returns void language sql as $$
  insert into ids select p_k, i.invitacion_id, i.token from public.invitar_personal(p_correo, p_datos) i $$;
create function pg_temp.datos(p_alergias text) returns jsonb language sql immutable as $$
  select jsonb_build_object('fecha_nacimiento', '2014-05-01', 'telefono', '5550000001', 'emergencia_nombre', 'Rosa', 'emergencia_telefono', '5550000002',
    'emergencia_parentesco', 'Abuela', 'tipo_sangre', 'O+', 'alergias', p_alergias, 'seguro', 'Seguro ficticio 1') $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ─── Datos y expediente médico ─────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('familia');
select lives_ok($$select public.familia_guardar_datos_alumno(pg_temp.id('mateo'), pg_temp.datos('Penicilina'))$$, 'la familia captura los datos de su alumno');
select is((select alergias from public.alumno_medico where alumno_id = pg_temp.id('mateo')), 'Penicilina', 'y ve su expediente');
select throws_ok($$select public.familia_guardar_datos_alumno(pg_temp.id('tomas'), pg_temp.datos('x'))$$, '42501', null, 'no escribe el de un alumno ajeno');
select throws_ok($$select public.admin_guardar_datos_alumno(pg_temp.id('mateo'), pg_temp.datos('x'))$$, '42501', null, 'ni usa la función de administración');
select throws_ok($$select public.familia_guardar_datos_alumno(pg_temp.id('mateo'), '{"fecha_nacimiento":"2030-01-01"}')$$, 'P0001', 'Revisa la fecha de nacimiento.', 'valida la fecha');
select throws_ok($$update public.alumno_medico set alergias = 'x'$$, '42501', null, 'nadie escribe la tabla directamente');
select pg_temp.como('equipo');
select is((select count(*)::int from public.alumno_medico where alumno_id = pg_temp.id('mateo')), 1, 'la academia ve el expediente');
select lives_ok($$select public.admin_guardar_datos_alumno(pg_temp.id('mateo'), pg_temp.datos('Penicilina y polen'))$$, 'y lo actualiza');
select ok(not exists (select 1 from public.registro_cambios where alumno_id = pg_temp.id('mateo') and detalle::text like '%Penicilina%'), 'el registro no copia contenido médico');
select pg_temp.como('comercial');
select is((select count(*)::int from public.alumno_medico where alumno_id = pg_temp.id('mateo'))
  + (select count(*)::int from public.alumno_datos where alumno_id = pg_temp.id('mateo')), 0, 'comercial no lee datos ni expediente');
select pg_temp.como('general');
select is((select count(*)::int from public.alumno_medico where alumno_id = pg_temp.id('mateo'))
  + (select count(*)::int from public.alumno_datos where alumno_id = pg_temp.id('mateo')), 0, 'general no lee datos ni expediente');
select pg_temp.como('ruiz');
select is((select count(*)::int from public.alumno_medico where alumno_id = pg_temp.id('mateo'))
  + (select count(*)::int from public.alumno_datos where alumno_id = pg_temp.id('mateo')), 0, 'ruiz no lee datos ni expediente');
select pg_temp.como('vega');
select is((select count(*)::int from public.alumno_medico where alumno_id = pg_temp.id('mateo'))
  + (select count(*)::int from public.alumno_datos where alumno_id = pg_temp.id('mateo')), 0, 'vega no lee datos ni expediente');
select pg_temp.como('mecanico');
select is((select count(*)::int from public.alumno_medico where alumno_id = pg_temp.id('mateo'))
  + (select count(*)::int from public.alumno_datos where alumno_id = pg_temp.id('mateo')), 0, 'mecanico no lee datos ni expediente');
select pg_temp.como('ajena');
select is((select count(*)::int from public.alumno_medico where alumno_id = pg_temp.id('mateo'))
  + (select count(*)::int from public.alumno_datos where alumno_id = pg_temp.id('mateo')), 0, 'ajena no lee datos ni expediente');
select pg_temp.como('comercial');
select throws_ok($$select public.admin_guardar_datos_alumno(pg_temp.id('mateo'), pg_temp.datos('x'))$$, '42501', null, 'lo comercial no lo edita');

-- ─── Lista del entrenador ──────────────────────────────────────────────────
select pg_temp.como('ruiz');
select set_eq($$select id from public.entrenador_alumnos()$$, $$values (pg_temp.id('mateo')), (pg_temp.id('lucia'))$$, 'Ruiz ve solo sus categorías');
select results_eq($$select x from public.entrenador_alumnos() e, lateral (values (to_jsonb(e) ->> 'emergencia_nombre')) v (x) where e.id = pg_temp.id('mateo')$$,
  $$values ('Rosa'::text)$$, 'con el contacto de emergencia');
select ok((select string_agg(to_jsonb(e)::text, '') from public.entrenador_alumnos() e) not like '%Penicilina%', 'sin el contenido del expediente');
select pg_temp.como('vega');
select set_eq($$select id from public.entrenador_alumnos()$$, $$values (pg_temp.id('tomas'))$$, 'Vega ve solo las suyas');
select pg_temp.como('familia');
select is_empty($$select * from public.entrenador_alumnos()$$, 'una familia no obtiene lista');
select pg_temp.como('mecanico');
select is_empty($$select * from public.entrenador_alumnos()$$, 'un mecánico tampoco');
select pg_temp.como('equipo');
select public.admin_categorias_entrenador('e3000000-0000-4000-8000-000000000001', array['e0000000-0000-4000-8000-000000000001']::uuid[]);
select pg_temp.como('ruiz');
select set_eq($$select id from public.entrenador_alumnos()$$, $$values (pg_temp.id('lucia'))$$, 'al cambiar categorías cambia su lista');
select throws_ok($$select public.admin_categorias_entrenador('e3000000-0000-4000-8000-000000000001', array['e0000000-0000-4000-8000-000000000004']::uuid[])$$,
  '42501', null, 'un entrenador no se asigna categorías');

-- ─── Estados y pausas en la emisión ────────────────────────────────────────
reset role;
insert into public.configuraciones_emision (id, plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
values ('96600000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001', '2030-01-01', true, '2030-01-01', 0, 4, 'revision', 'd0000000-0000-4000-8000-000000000001');
create function pg_temp.evaluar() returns text language sql as $$
  select estado from privado.evaluar_emision('f1000000-0000-4000-8000-000000000001', '2030-03-01', '2030-03-31', '96600000-0000-4000-8000-000000000001', 1) $$;
grant execute on function pg_temp.evaluar() to authenticated;
create function pg_temp.estado(p text) returns text language sql security definer as $$ select pg_temp.evaluar() $$;
select is(pg_temp.evaluar(), 'emitir', 'alumno activo: se emite');
set local role authenticated;
select pg_temp.como('equipo');
select throws_ok($$select public.admin_cambiar_estado_alumno(pg_temp.id('mateo'), 'suspendido', '')$$, 'P0001', null, 'cambiar estado pide motivo');
select throws_ok($$select public.admin_cambiar_estado_alumno(pg_temp.id('mateo'), 'vacaciones', 'x')$$, 'P0001', 'Elige activo, suspendido o baja.', 'estados válidos');
select public.admin_cambiar_estado_alumno(pg_temp.id('mateo'), 'suspendido', 'Lesión');
select is(pg_temp.estado('mateo'), 'omitido', 'suspendido: no se emite');
select public.admin_cambiar_estado_alumno(pg_temp.id('mateo'), 'baja', 'Se retira');
select is((select count(*)::int from public.matriculas where alumno_id = pg_temp.id('mateo') and fecha_baja is null), 0, 'la baja cierra la matrícula');
select is(pg_temp.estado('mateo'), 'omitido', 'baja: no se emite');
select public.admin_cambiar_estado_alumno(pg_temp.id('mateo'), 'activo', 'Regresa');
select results_eq($$select id from public.matriculas where alumno_id = pg_temp.id('mateo') and fecha_baja is null$$,
  $$values ('f0000000-0000-4000-8000-000000000001'::uuid)$$, 'al regresar se reabre la misma matrícula');
select is(pg_temp.estado('mateo'), 'emitir', 'activo: vuelve a emitirse');
select pg_temp.como('comercial');
select throws_ok($$select public.admin_cambiar_estado_alumno(pg_temp.id('mateo'), 'baja', 'x')$$, '42501', null, 'lo comercial no cambia estados');
select throws_ok($$select public.admin_pausar_plan('f1000000-0000-4000-8000-000000000001', '2030-03-01', '2030-03-31', 'x')$$, '42501', null, 'ni pausa planes del equipo');
select pg_temp.como('equipo');
insert into ids (k, v) select 'pausa', public.admin_pausar_plan('f1000000-0000-4000-8000-000000000001', '2030-03-01', '2030-03-31', 'Viaje');
select is(pg_temp.estado('mateo'), 'omitido', 'pausa de todo el período: se omite');
select throws_ok($$select public.admin_pausar_plan('f1000000-0000-4000-8000-000000000001', '2030-03-15', '2030-04-15', 'x')$$, 'P0001', 'Ya hay una pausa en esas fechas.', 'sin pausas traslapadas');
select lives_ok($$select public.admin_anular_pausa_plan(pg_temp.id('pausa'))$$, 'se quita la pausa');
select is(pg_temp.estado('mateo'), 'emitir', 'y vuelve a emitirse');
select public.admin_pausar_plan('f1000000-0000-4000-8000-000000000001', '2030-03-10', '2030-03-20', 'Parcial');
select is(pg_temp.estado('mateo'), 'revision', 'pausa de una parte: pasa a revisión');

-- ─── Invitaciones de personal ──────────────────────────────────────────────
reset role;
insert into public.entrenadores (id, nombre) values ('96600000-0000-4000-8000-0000000000e1', 'Entrenador invitado');
insert into public.mecanicos (id, nombre) values ('96600000-0000-4000-8000-0000000000b1', 'Mecánico invitado');
set local role authenticated;
select pg_temp.como('equipo');
select throws_ok($$select pg_temp.invitar('x', 'p.admin@ejemplo.test', '{"rol":"administrador","nombre":"X","general":true}')$$, '42501', null, 'sin acceso general no se invitan administradores');
select throws_ok($$select pg_temp.invitar('x', 'p.mec@ejemplo.test', '{"rol":"mecanico","nombre":"X"}')$$, '42501', null, 'el equipo no invita mecánicos');
select throws_ok($$select pg_temp.invitar('x', 'p.rol@ejemplo.test', '{"rol":"dueño","nombre":"X"}')$$, 'P0001', 'Elige el rol de la cuenta.', 'rol válido');
select lives_ok($$select pg_temp.invitar('inv_ent', 'p.entrenador@ejemplo.test', '{"rol":"entrenador","nombre":"Entrenador invitado","ficha_id":"96600000-0000-4000-8000-0000000000e1"}')$$, 'invita a un entrenador');
select pg_temp.como('comercial');
select throws_ok($$select pg_temp.invitar('x', 'p.ent2@ejemplo.test', '{"rol":"entrenador","nombre":"X"}')$$, '42501', null, 'lo comercial no invita entrenadores');
select lives_ok($$select pg_temp.invitar('inv_mec', 'p.mecanico@ejemplo.test', '{"rol":"mecanico","nombre":"Mecánico invitado","ficha_id":"96600000-0000-4000-8000-0000000000b1"}')$$, 'invita a un mecánico');
select pg_temp.como('general');
select throws_ok($$select pg_temp.invitar('x', 'p.mal@ejemplo.test', '{"rol":"administrador","nombre":"X","areas":[{"area_id":"0a000000-0000-4000-8000-000000000001","nivel":"dueño"}]}')$$,
  'P0001', 'Revisa las áreas y sus permisos.', 'niveles válidos');
select lives_ok($$select pg_temp.invitar('inv_adm', 'p.consulta@ejemplo.test',
  '{"rol":"administrador","nombre":"Contadora","general":false,"areas":[{"area_id":"0a000000-0000-4000-8000-000000000002","nivel":"consulta"}]}')$$, 'la general invita administradores');
set local role anon;
select lives_ok($$select public.aceptar_invitacion(pg_temp.token(k), 'prueba-hope-2026') from ids where k in ('inv_ent', 'inv_mec', 'inv_adm')$$, 'las tres se aceptan');
select throws_ok($$select public.aceptar_invitacion(pg_temp.token('inv_ent'), 'prueba-hope-2026')$$, 'P0001', null, 'un enlace usado no sirve');
reset role;
select is((select u.email from public.entrenadores e join auth.users u on u.id = e.user_id where e.id = '96600000-0000-4000-8000-0000000000e1'), 'p.entrenador@ejemplo.test', 'el entrenador queda ligado a su ficha');
select is((select u.email from public.mecanicos m join auth.users u on u.id = m.user_id where m.id = '96600000-0000-4000-8000-0000000000b1'), 'p.mecanico@ejemplo.test', 'el mecánico a la suya');
select results_eq($$select a.nombre, a.general, x.area_id, x.nivel from auth.users u join public.administradores a on a.user_id = u.id join public.administrador_areas x on x.user_id = u.id
    where u.email = 'p.consulta@ejemplo.test'$$, $$values ('Contadora'::text, false, pg_temp.id('com'), 'consulta'::text)$$, 'el administrador nace con su área y nivel');
select is((select count(*)::int from public.administradores a join auth.users u on u.id = a.user_id where u.email in ('p.entrenador@ejemplo.test', 'p.mecanico@ejemplo.test'))
  + (select count(*)::int from public.familia_miembros f join auth.users u on u.id = f.user_id where u.email like 'p.%@ejemplo.test'), 0, 'nadie recibe un rol de más');

-- ─── Permisos de administradores ───────────────────────────────────────────
set local role authenticated;
select pg_temp.como('equipo');
select throws_ok($$select public.general_guardar_administrador('d0000000-0000-4000-8000-000000000002', 'x', false, '[]', true)$$, '42501', null, 'sin acceso general no cambia permisos');
select pg_temp.como('general');
select throws_ok($$select public.general_guardar_administrador('d0000000-0000-4000-8000-000000000003', 'Yo', false, '[]', true)$$,
  'P0001', 'No puedes quitarte tu propio acceso general. Pídeselo a otra persona con acceso general.', 'no se quita lo general');
select throws_ok($$select public.general_guardar_administrador('d0000000-0000-4000-8000-000000000003', 'Yo', true, '[]', false)$$, 'P0001', null, 'ni se desactiva');
select throws_ok($$select public.general_guardar_administrador('d0000000-0000-4000-8000-000000000001', 'x', false,
  '[{"area_id":"0a000000-0000-4000-8000-000000000001","nivel":"todo"}]', true)$$, 'P0001', 'Elige consulta o gestión para cada área.', 'niveles válidos al editar');
select lives_ok($$select public.general_guardar_administrador('d0000000-0000-4000-8000-000000000001', 'Administración del equipo', false,
  '[{"area_id":"0a000000-0000-4000-8000-000000000001","nivel":"consulta"}]', true)$$, 'baja a otro a consulta');
select pg_temp.como('equipo');
select throws_ok($$select public.admin_cambiar_estado_alumno(pg_temp.id('mateo'), 'baja', 'x')$$, '42501', null, 'con consulta ya no escribe');
select pg_temp.como('general');
select public.general_guardar_administrador('d0000000-0000-4000-8000-000000000001', 'Administración del equipo', false,
  '[{"area_id":"0a000000-0000-4000-8000-000000000001","nivel":"gestion"}]', false);
select pg_temp.como('equipo');
select is((select count(*)::int from public.alumnos), 0, 'desactivado ya no lee');
reset role;

select * from finish();
rollback;
