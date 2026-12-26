-- T009: guardados simultáneos de asistencia. Cada escenario confirma sus
-- transacciones mediante dblink y se limpia al final. La limpieza omite los
-- disparadores que impiden borrar la asistencia: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(10);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.asistencia_historial where sesion_id = '96000000-0000-4000-8000-000000000051';
    delete from public.asistencias where sesion_id = '96000000-0000-4000-8000-000000000051';
    delete from privado.asistencia_operaciones where sesion_id = '96000000-0000-4000-8000-000000000051';
    delete from public.sesiones where id = '96000000-0000-4000-8000-000000000051';
    delete from public.asignaciones_grupo where grupo_id = '96000000-0000-4000-8000-0000000000e1';
    delete from public.matriculas where alumno_id = '96000000-0000-4000-8000-0000000000a1';
    delete from public.alumnos where id = '96000000-0000-4000-8000-0000000000a1';
    delete from public.grupos where id = '96000000-0000-4000-8000-0000000000e1';
    set session_replication_role = origin;
  $sql$);
end;
$$;

-- Un grupo con una alumna y una sesión de Ruiz que empezó hace diez minutos.
create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.grupos (id, sede_id, categoria_id, nombre)
    select '96000000-0000-4000-8000-0000000000e1', s.id, c.id, 'Grupo concurrencia asistencia'
    from public.sedes s, public.categorias c where s.nombre = 'Puembo' and c.nombre = 'Sub 12 masculino';
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
    select '96000000-0000-4000-8000-0000000000a1', 'Elena', 'Concurrencia', id from public.categorias where nombre = 'Sub 12 masculino';
    insert into public.matriculas (id, alumno_id, sede_id)
    select gen_random_uuid(), '96000000-0000-4000-8000-0000000000a1', id from public.sedes where nombre = 'Puembo';
    insert into public.asignaciones_grupo (matricula_id, grupo_id, vigente_desde)
    select id, '96000000-0000-4000-8000-0000000000e1', now() - interval '30 days' from public.matriculas
    where alumno_id = '96000000-0000-4000-8000-0000000000a1';
    insert into public.sesiones (id, tipo, grupo_id, inicio, fin, cancha_id, entrenador_id, creado_por)
    values ('96000000-0000-4000-8000-000000000051', 'entrenamiento', '96000000-0000-4000-8000-0000000000e1',
      now() - interval '10 minutes', now() + interval '80 minutes', 'e2000000-0000-4000-8000-000000000001',
      'e3000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001');
  $sql$);
end;
$$;

create function pg_temp.como(p_conexion text, p_usuario text) returns void language sql as $$
  select extensions.dblink_exec(p_conexion, format($sql$set role authenticated; set request.jwt.claims = '{"sub":"%s","role":"authenticated"}'$sql$, p_usuario))
$$;

create function pg_temp.guardar(p_clave text, p_estado text, p_version integer, p_motivo text) returns text language sql as $$
  select format($sql$select public.guardar_asistencia('96000000-0000-4000-8000-000000000051', %L,
    jsonb_build_array(jsonb_build_object('alumno_id', '96000000-0000-4000-8000-0000000000a1', 'estado', %L, 'version', %s)), %L)$sql$,
    p_clave, p_estado, p_version, p_motivo)
$$;

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;

-- Escenario 1: doble envío del mismo guardado (doble clic o reintento de red).
select pg_temp.preparar();
select pg_temp.como(c, 'e1000000-0000-4000-8000-000000000001') from unnest(array['a', 'b']) as c;
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', pg_temp.guardar('96000000-0000-4000-8000-000000000101', 'presente', 0, null)) as r (n integer);
select extensions.dblink_send_query('b', pg_temp.guardar('96000000-0000-4000-8000-000000000101', 'presente', 0, null));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo envío espera al primero');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select n from extensions.dblink_get_result('b') as r (n integer)$$, $$values (1)$$,
  'el segundo envío devuelve el resultado del primero');
select * from extensions.dblink_get_result('b') as r (n integer);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select count(*)::int, max(version) from public.asistencias where sesion_id = '96000000-0000-4000-8000-000000000051'$$,
  $$values (1, 1)$$, 'el doble envío deja una sola marca en la versión 1');
select is((select count(*)::int from public.asistencia_historial where sesion_id = '96000000-0000-4000-8000-000000000051'), 1,
  'y un solo registro en el historial');

-- Escenario 2: el responsable y la administración corrigen a la vez la misma versión.
select pg_temp.como('b', 'd0000000-0000-4000-8000-000000000001');
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', pg_temp.guardar('96000000-0000-4000-8000-000000000102', 'tarde', 1, 'Llegó al segundo ejercicio')) as r (n integer);
select extensions.dblink_send_query('b', pg_temp.guardar('96000000-0000-4000-8000-000000000103', 'ausente', 1, 'Revisión de administración'));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda corrección espera a la primera');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (n integer)$$, 'la segunda corrección no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'La asistencia de Elena Concurrencia cambió mientras la editabas',
  'la segunda corrección recibe el aviso de versión');
select * from extensions.dblink_get_result('b', false) as r (n integer);
select extensions.dblink_exec('b', 'rollback');
select results_eq(
  $$select estado, version from public.asistencias where sesion_id = '96000000-0000-4000-8000-000000000051'$$,
  $$values ('tarde'::text, 2)$$, 'queda la primera corrección');
select is((select count(*)::int from public.asistencia_historial where sesion_id = '96000000-0000-4000-8000-000000000051' and accion = 'corregir'), 1,
  'el historial tiene una sola corrección');

select pg_temp.limpiar();
select is((select count(*)::int from public.sesiones where id = '96000000-0000-4000-8000-000000000051'), 0, 'la prueba no deja datos');

select * from finish();
rollback;
