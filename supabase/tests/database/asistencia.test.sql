-- T009: cronograma y asistencia. Registro parcial, invitado, tardanza, ausencia
-- justificada, correcciones con motivo, reintentos, ediciones simultáneas sobre
-- la misma versión y lectura por perfil (otro entrenador, otra familia, sesión
-- sin iniciar, notas internas).
begin;
create extension if not exists pgtap with schema extensions;
select plan(69);

create temporary table ids (clave text primary key, valor uuid) on commit drop;
insert into ids values
  ('admin', 'd0000000-0000-4000-8000-000000000001'),
  ('u_ruiz', 'e1000000-0000-4000-8000-000000000001'),
  ('u_vega', 'e1000000-0000-4000-8000-000000000002'),
  ('u_andrade', 'a0000000-0000-4000-8000-000000000001'),
  ('u_benitez', 'b0000000-0000-4000-8000-000000000001'),
  ('ruiz', 'e3000000-0000-4000-8000-000000000001'),
  ('vega', 'e3000000-0000-4000-8000-000000000003'),
  ('cancha1', 'e2000000-0000-4000-8000-000000000001'),
  ('mateo', 'a0000000-0000-4000-8000-0000000000a1'),
  ('tomas', 'b0000000-0000-4000-8000-0000000000a1'),
  ('grupo', '99000000-0000-4000-8000-0000000000e1'),
  ('ana', '99000000-0000-4000-8000-0000000000a1'),
  ('bruno', '99000000-0000-4000-8000-0000000000a2'),
  ('carla', '99000000-0000-4000-8000-0000000000a3'),
  ('dario', '99000000-0000-4000-8000-0000000000a4'),
  ('empezada', '99000000-0000-4000-8000-000000000051'),
  ('futura', '99000000-0000-4000-8000-000000000052'),
  ('de_vega', '99000000-0000-4000-8000-000000000053'),
  ('cancelada', '99000000-0000-4000-8000-000000000054');
grant select on ids to authenticated, anon;

create function pg_temp.id(p text) returns uuid language sql stable as $$ select valor from ids where clave = p $$;
create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.version(p_sesion text, p_alumno text) returns integer language sql stable security definer as $$
  select coalesce((select version from public.asistencias where sesion_id = pg_temp.id(p_sesion) and alumno_id = pg_temp.id(p_alumno)), 0)
$$;
create function pg_temp.marca(p_alumno text, p_estado text, p_version integer, p_nota text default null) returns jsonb
language sql stable as $$
  select jsonb_build_object('alumno_id', pg_temp.id(p_alumno), 'estado', p_estado, 'version', p_version, 'nota', p_nota)
$$;
grant execute on function pg_temp.id(text), pg_temp.como(text), pg_temp.version(text, text), pg_temp.marca(text, text, integer, text)
  to authenticated, anon;

-- ── Datos ficticios: un grupo con cuatro alumnos sin familia y sesiones de Ruiz y Vega ──
insert into public.grupos (id, sede_id, categoria_id, nombre)
select pg_temp.id('grupo'), s.id, c.id, 'Grupo asistencia pgTAP'
from public.sedes s, public.categorias c where s.nombre = 'Puembo' and c.nombre = 'Sub 12 masculino';
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select pg_temp.id(x.clave), x.nombres, 'Prueba', c.id
from (values ('ana', 'Ana'), ('bruno', 'Bruno'), ('carla', 'Carla'), ('dario', 'Darío')) x (clave, nombres),
  public.categorias c where c.nombre = 'Sub 12 masculino';
insert into public.matriculas (id, alumno_id, sede_id)
select gen_random_uuid(), pg_temp.id(x), s.id from unnest(array['ana', 'bruno', 'carla', 'dario']) x, public.sedes s where s.nombre = 'Puembo';
-- Darío entra al grupo después de que empezó la sesión: no está en su lista.
insert into public.asignaciones_grupo (matricula_id, grupo_id, vigente_desde)
select m.id, pg_temp.id('grupo'), case when m.alumno_id = pg_temp.id('dario') then now() - interval '1 minute' else now() - interval '30 days' end
from public.matriculas m where m.alumno_id in (pg_temp.id('ana'), pg_temp.id('bruno'), pg_temp.id('carla'), pg_temp.id('dario'));

insert into public.sesiones (id, tipo, grupo_id, inicio, fin, cancha_id, entrenador_id, creado_por, estado, motivo_cancelacion)
values
  (pg_temp.id('empezada'), 'entrenamiento', pg_temp.id('grupo'), now() - interval '20 minutes', now() + interval '70 minutes',
    pg_temp.id('cancha1'), pg_temp.id('ruiz'), pg_temp.id('admin'), 'programada', null),
  (pg_temp.id('futura'), 'entrenamiento', pg_temp.id('grupo'), now() + interval '2 days', now() + interval '2 days 90 minutes',
    pg_temp.id('cancha1'), pg_temp.id('ruiz'), pg_temp.id('admin'), 'programada', null),
  (pg_temp.id('de_vega'), 'entrenamiento', pg_temp.id('grupo'), now() - interval '1 day', now() - interval '1 day' + interval '90 minutes',
    pg_temp.id('cancha1'), pg_temp.id('vega'), pg_temp.id('admin'), 'programada', null),
  (pg_temp.id('cancelada'), 'entrenamiento', pg_temp.id('grupo'), now() - interval '2 days', now() - interval '2 days' + interval '90 minutes',
    pg_temp.id('cancha1'), pg_temp.id('ruiz'), pg_temp.id('admin'), 'cancelada', 'Lluvia');

-- ── Quién puede registrar ──
set local role anon;
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'presente', 0)), null)$$,
  '42501', null, 'anon no registra asistencia');
reset role;

set local role authenticated;
select pg_temp.como('u_vega');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'presente', 0)), null)$$,
  '42501', 'Solo el responsable de la sesión o la administración pueden hacerlo.', 'otra entrenadora no registra en una sesión ajena');
select throws_ok($$select public.guardar_asistencia(gen_random_uuid(), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'presente', 0)), null)$$,
  '42501', 'Solo el responsable de la sesión o la administración pueden hacerlo.', 'una sesión inexistente da el mismo error');
select throws_ok($$select * from public.asistencia_de_sesion(pg_temp.id('empezada'))$$, '42501', null, 'otra entrenadora no lee la lista ajena');
select throws_ok($$select public.guardar_cronograma(pg_temp.id('empezada'), 0, 'Rondos')$$, '42501', null, 'otra entrenadora no escribe el plan ajeno');
select pg_temp.como('u_andrade');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('mateo', 'presente', 0)), null)$$,
  '42501', null, 'una familia no registra asistencia');
select throws_ok($$select * from public.invitables_de_sesion(pg_temp.id('empezada'))$$, '42501', null, 'una familia no lista invitables');
select throws_ok($$insert into public.asistencias (sesion_id, alumno_id, estado, registrado_por)
  values (pg_temp.id('empezada'), pg_temp.id('mateo'), 'presente', pg_temp.id('u_andrade'))$$, '42501', null, 'nadie inserta directamente');

select is(public.gestiona_sesion(pg_temp.id('empezada')), false, 'para la familia, la sesión no es suya');
select pg_temp.como('u_vega');
select is(public.gestiona_sesion(pg_temp.id('empezada')), false, 'para otra entrenadora, la sesión no es suya');

-- ── Sesión sin iniciar y cancelada ──
select pg_temp.como('u_ruiz');
select is(public.gestiona_sesion(pg_temp.id('empezada')), true, 'el responsable gestiona su sesión');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('futura'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'presente', 0)), null)$$,
  'P0001', 'La asistencia se registra cuando empieza la sesión.', 'una sesión sin iniciar no lleva asistencia');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('cancelada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'presente', 0)), null)$$,
  'P0001', 'La sesión está cancelada: no lleva asistencia.', 'una sesión cancelada no lleva asistencia');
select is(public.guardar_cronograma(pg_temp.id('futura'), 0, 'Calentamiento, rondos y definición'), 1,
  'el responsable escribe el plan de una sesión futura');

-- ── Guardado parcial ──
select results_eq($$select alumno, en_lista, estado, version from public.asistencia_de_sesion(pg_temp.id('empezada'))$$,
  $$values ('Ana Prueba'::text, true, null::text, 0), ('Bruno Prueba', true, null, 0), ('Carla Prueba', true, null, 0)$$,
  'la lista es el grupo al empezar la sesión, sin marcas y sin quien entró después');
select is(public.guardar_asistencia(pg_temp.id('empezada'), '99000000-0000-4000-8000-0000000000b1',
    jsonb_build_array(pg_temp.marca('ana', 'presente', 0), pg_temp.marca('bruno', 'tarde', 0, 'Llegó 15 minutos tarde')), null),
  2, 'guardado parcial: dos de tres marcas');
select is(public.guardar_asistencia(pg_temp.id('empezada'), '99000000-0000-4000-8000-0000000000b1',
    jsonb_build_array(pg_temp.marca('bruno', 'tarde', 0, 'Llegó 15 minutos tarde'), pg_temp.marca('ana', 'presente', 0)), null),
  2, 'un reintento con la misma clave devuelve el resultado sin repetirlo');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), '99000000-0000-4000-8000-0000000000b1',
    jsonb_build_array(pg_temp.marca('ana', 'ausente', 0)), null)$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave con otros datos se rechaza');
select results_eq($$select alumno, estado, version from public.asistencia_de_sesion(pg_temp.id('empezada'))$$,
  $$values ('Ana Prueba'::text, 'presente'::text, 1), ('Bruno Prueba', 'tarde', 1), ('Carla Prueba', null, 0)$$,
  'se retoma la lista con lo guardado y Carla pendiente');
select is((select count(*)::int from public.asistencia_historial where sesion_id = pg_temp.id('empezada')), 2,
  'el reintento no duplica el historial');

-- Retomar: ausencia justificada e invitado.
select is(public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(),
    jsonb_build_array(pg_temp.marca('carla', 'justificada', 0, 'Cita médica'), pg_temp.marca('mateo', 'presente', 0),
      pg_temp.marca('dario', 'presente', 0)), null),
  3, 'se completa la lista con una ausencia justificada y dos invitados');
select results_eq($$select alumno, en_lista, estado, invitado from public.asistencia_de_sesion(pg_temp.id('empezada'))$$,
  $$values ('Ana Prueba'::text, true, 'presente'::text, false), ('Bruno Prueba', true, 'tarde', false),
    ('Carla Prueba', true, 'justificada', false), ('Mateo Andrade', false, 'presente', true), ('Darío Prueba', false, 'presente', true)$$,
  'Mateo, de otro grupo, y Darío, que entró después, quedan como invitados');
select is((select count(*)::int from public.asignaciones_grupo ag join public.matriculas m on m.id = ag.matricula_id
    where m.alumno_id = pg_temp.id('mateo') and ag.grupo_id = pg_temp.id('grupo')), 0, 'invitar no cambia el grupo del alumno');
select is((select count(*)::int from public.invitables_de_sesion(pg_temp.id('empezada'))
    where alumno_id in (pg_temp.id('mateo'), pg_temp.id('ana'), pg_temp.id('dario'))), 0, 'quien ya tiene marca no aparece entre los invitables');
select is((select count(*)::int from public.invitables_de_sesion(pg_temp.id('empezada')) where alumno_id = pg_temp.id('tomas')), 1,
  'Tomás, de otro grupo, se puede invitar');

-- ── Correcciones ──
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('bruno', 'presente', 1)), '  ')$$,
  'P0001', 'Escribe el motivo de la corrección de Bruno Prueba.', 'corregir exige motivo');
select is(public.guardar_asistencia(pg_temp.id('empezada'), '99000000-0000-4000-8000-0000000000b2',
    jsonb_build_array(pg_temp.marca('bruno', 'presente', 1)), 'Llegó con el grupo; se marcó por error'),
  1, 'el responsable corrige una marca con motivo');
select is(public.guardar_asistencia(pg_temp.id('empezada'), '99000000-0000-4000-8000-0000000000b2',
    jsonb_build_array(pg_temp.marca('bruno', 'presente', 1)), 'Llegó con el grupo; se marcó por error'),
  1, 'reintentar la corrección no la repite');
select results_eq($$select accion, anterior ->> 'estado', nuevo ->> 'estado', motivo, autor from public.historial_asistencia(pg_temp.id('empezada'))
    where tipo = 'asistencia' and alumno = 'Bruno Prueba' order by id$$,
  $$values ('registrar'::text, null::text, 'tarde'::text, null::text, 'Diego Ruiz'::text),
    ('corregir', 'tarde', 'presente', 'Llegó con el grupo; se marcó por error', 'Diego Ruiz')$$,
  'el historial conserva la marca anterior, la nueva, el motivo y el autor');
select is((select version from public.asistencias where sesion_id = pg_temp.id('empezada') and alumno_id = pg_temp.id('bruno')), 2,
  'la corrección sube la versión una sola vez');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'presente', 1)), null)$$,
  'P0001', 'No hay cambios que guardar.', 'guardar lo mismo no crea historial');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'en la luna', 1)), null)$$,
  'P0001', 'Elige presente, tarde, ausente o ausencia justificada.', 'solo hay cuatro marcas');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(),
    jsonb_build_array(pg_temp.marca('ana', 'tarde', 1), pg_temp.marca('ana', 'ausente', 1)), 'x')$$,
  'P0001', 'Cada alumno se marca una sola vez.', 'un alumno no se marca dos veces en el mismo envío');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), '[]', null)$$,
  'P0001', 'Marca al menos un alumno antes de guardar.', 'un envío vacío se rechaza');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('alumno_id', 'no-es-uuid', 'estado', 'presente', 'version', 0)), null)$$,
  'P0001', 'Recarga la página y vuelve a intentarlo.', 'un identificador inválido se rechaza');

-- ── Dos ediciones sobre la misma versión ──
-- Ruiz y la administración ven a Ana en la versión 1. Gana el primero; el
-- segundo recibe un aviso y nada de su envío se guarda.
select is(public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(),
    jsonb_build_array(pg_temp.marca('ana', 'tarde', 1, 'Llegó al segundo ejercicio')), 'Corrección del responsable'),
  1, 'la primera edición sobre la versión 1 se guarda');
select pg_temp.como('admin');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(),
    jsonb_build_array(pg_temp.marca('carla', 'ausente', 1), pg_temp.marca('ana', 'ausente', 1)), 'Revisión de administración')$$,
  'P0001', 'La asistencia de Ana Prueba cambió mientras la editabas. Recarga la página y revisa las marcas.',
  'la segunda edición sobre la misma versión se rechaza');
select results_eq($$select estado, version from public.asistencias
    where sesion_id = pg_temp.id('empezada') and alumno_id in (pg_temp.id('ana'), pg_temp.id('carla')) order by alumno_id$$,
  $$values ('tarde'::text, 2), ('justificada', 1)$$, 'el envío rechazado no cambia ninguna marca');
select throws_ok($$select public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('tomas', 'presente', 1)), null)$$,
  'P0001', 'La asistencia de Tomás Benítez cambió mientras la editabas. Recarga la página y revisa las marcas.',
  'una marca nueva con versión distinta de 0 se rechaza');

-- La administración revisa y corrige.
select is(public.guardar_asistencia(pg_temp.id('empezada'), gen_random_uuid(),
    jsonb_build_array(pg_temp.marca('carla', 'ausente', 1, 'Sin justificante')), 'No entregó el justificante'),
  1, 'la administración corrige con motivo');
select is((select autor from public.historial_asistencia(pg_temp.id('empezada')) where alumno = 'Carla Prueba' order by id desc limit 1),
  'Administración', 'el historial identifica a la administración');
select is((select count(*)::int from public.asistencia_de_sesion(pg_temp.id('de_vega'))), 3,
  'la administración lee la lista de cualquier sesión');
select results_eq($$select alumno, nota_interna from public.asistencia_de_sesion(pg_temp.id('empezada')) where nota_interna is not null$$,
  $$values ('Ana Prueba'::text, 'Llegó al segundo ejercicio'::text), ('Carla Prueba', 'Sin justificante')$$,
  'la administración lee las notas internas con la función de lista');
reset role;

-- ── Cronograma ──
set local role authenticated;
select pg_temp.como('u_ruiz');
select is(public.guardar_cronograma(pg_temp.id('futura'), 1, 'Calentamiento, rondos y definición a un toque'), 2, 'el plan se corrige');
select is(public.guardar_cronograma(pg_temp.id('futura'), 1, 'Calentamiento, rondos y definición a un toque'), 2,
  'reintentar el mismo cambio no lo repite');
select throws_ok($$select public.guardar_cronograma(pg_temp.id('futura'), 1, 'Otro plan')$$,
  'P0001', 'El plan cambió mientras lo editabas. Recarga la página y revisa el texto.', 'un plan sobre una versión vieja se rechaza');
select is((select count(*)::int from public.cronograma_historial where sesion_id = pg_temp.id('futura')), 2, 'el plan conserva su historial');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.id('futura'), 1, 'una', current_date + 3, '17:00', 90,
    pg_temp.id('cancha1'), pg_temp.id('ruiz'), null, null)$$, '42501', null, 'el responsable sigue sin poder cambiar la agenda');

-- ── Lectura por perfil ──
select is((select count(*)::int from public.asistencias where sesion_id = pg_temp.id('empezada')), 5, 'el responsable lee la asistencia de su sesión');
select is((select count(*)::int from public.asistencia_historial where sesion_id = pg_temp.id('empezada')), 8, 'y su historial: cinco registros y tres correcciones');
select throws_ok($$select nota_interna from public.asistencias$$, '42501', null, 'nadie lee la nota interna directamente');

select pg_temp.como('u_vega');
select is((select count(*)::int from public.asistencias where sesion_id = pg_temp.id('empezada'))
  + (select count(*)::int from public.asistencia_historial where sesion_id = pg_temp.id('empezada'))
  + (select count(*)::int from public.cronogramas where sesion_id = pg_temp.id('futura')), 0,
  'otra entrenadora no lee asistencia, historial ni plan ajenos');
select throws_ok($$select * from public.historial_asistencia(pg_temp.id('empezada'))$$, '42501', null, 'ni el historial por función');
select is(public.guardar_asistencia(pg_temp.id('de_vega'), gen_random_uuid(), jsonb_build_array(pg_temp.marca('ana', 'presente', 0)), null),
  1, 'Vega registra en su propia sesión');

select pg_temp.como('u_andrade');
select results_eq($$select alumno, estado, invitado, grupo from public.asistencia_familiar(current_date - 7, current_date + 1)$$,
  $$values ('Mateo Andrade'::text, 'presente'::text, true, 'Grupo asistencia pgTAP'::text)$$,
  'la familia Andrade ve la marca de Mateo como invitado');
select is((select count(*)::int from public.asistencias), 1, 'la familia Andrade solo lee la fila de su alumno');
select throws_ok($$select nota_interna from public.asistencias$$, '42501', null, 'la familia no lee notas internas');
select is((select count(*)::int from public.asistencia_historial) + (select count(*)::int from public.cronogramas), 0,
  'la familia no lee historial ni plan');
select throws_ok($$select * from public.asistencia_de_sesion(pg_temp.id('empezada'))$$, '42501', null, 'la familia no lee la lista de la sesión');
select throws_ok($$select * from public.asistencia_familiar(current_date - 100, current_date)$$,
  'P0001', 'Elige un rango de hasta 92 días.', 'el rango familiar está acotado');

select pg_temp.como('u_benitez');
select is((select count(*)::int from public.asistencia_familiar(current_date - 7, current_date + 1))
  + (select count(*)::int from public.asistencias), 0, 'la familia Benítez no ve la asistencia de Mateo');
reset role;

-- Con el vínculo revocado, la familia deja de ver la asistencia.
update public.familia_alumnos set revocado_en = now()
where familia_id = 'a0000000-0000-4000-8000-0000000000f1' and alumno_id = pg_temp.id('mateo');
set local role authenticated;
select pg_temp.como('u_andrade');
select is((select count(*)::int from public.asistencia_familiar(current_date - 7, current_date + 1))
  + (select count(*)::int from public.asistencias), 0, 'sin vínculo vigente la familia no ve la asistencia');
reset role;

-- ── Conservación ──
select throws_ok($$delete from public.asistencias where sesion_id = '99000000-0000-4000-8000-000000000051'$$,
  'P0001', 'La asistencia conserva sus registros: corrige la marca en lugar de borrarla.', 'la asistencia no se borra');
select throws_ok($$update public.asistencia_historial set motivo = 'otro' where sesion_id = '99000000-0000-4000-8000-000000000051'$$,
  'P0001', 'La asistencia conserva sus registros: corrige la marca en lugar de borrarla.', 'el historial no se edita');
select is((select count(*)::int from public.asistencia_historial where sesion_id = pg_temp.id('empezada') and accion = 'corregir' and motivo is null), 0,
  'toda corrección tiene motivo');
select is((select count(*)::int from privado.asistencia_operaciones where sesion_id = pg_temp.id('empezada')), 5,
  'cada guardado aceptado deja una operación, sin las rechazadas');

-- Cambios de expediente posteriores no alteran la lista del día de la sesión.
update public.alumnos set archivado_en = now() where id = pg_temp.id('carla');
update public.matriculas set fecha_baja = now() where alumno_id = pg_temp.id('bruno');
set local role authenticated;
select pg_temp.como('u_vega');
select results_eq(
  $$select alumno, en_lista from public.asistencia_de_sesion(pg_temp.id('de_vega'))
    where alumno_id in (pg_temp.id('bruno'), pg_temp.id('carla')) order by alumno$$,
  $$values ('Bruno Prueba'::text, true), ('Carla Prueba', true)$$,
  'el archivo y la baja posteriores conservan la lista histórica');
select lives_ok($$select public.guardar_asistencia(pg_temp.id('de_vega'), gen_random_uuid(),
  jsonb_build_array(pg_temp.marca('carla', 'presente', 0)), null)$$,
  'se registra a la alumna archivada después de la sesión');
select is((select invitado from public.asistencia_de_sesion(pg_temp.id('de_vega')) where alumno_id = pg_temp.id('carla')),
  false, 'la alumna pertenecía al grupo y conserva esa condición');
reset role;

select * from finish();
rollback;
