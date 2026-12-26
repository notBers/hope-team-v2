-- T008: calendario básico. Programación de series y competencias, cambios de una
-- fecha o de las futuras, cancelación, historial y lectura por perfil.
begin;
create extension if not exists pgtap with schema extensions;
select plan(80);

-- Fechas relativas: la serie empieza el lunes de la semana siguiente en Ciudad de México.
create temporary table fechas on commit drop as
select d as lunes, d + 1 as martes, d + 3 as jueves, d + 25 as hasta
from (select (privado.hoy() + 7 - (extract(isodow from privado.hoy())::int - 1))::date as d) x;
grant select on fechas to authenticated, anon;

create temporary table ids (clave text primary key, valor uuid) on commit drop;
insert into ids values
  ('serie', '98000000-0000-4000-8000-000000000001'),
  ('otra', '98000000-0000-4000-8000-000000000002'),
  ('partido', '98000000-0000-4000-8000-000000000003'),
  ('cat_andrade', 'e0000000-0000-4000-8000-000000000002'),
  ('cat_benitez', 'e0000000-0000-4000-8000-000000000004'),
  ('ubicacion1', 'e2000000-0000-4000-8000-000000000001'),
  ('ubicacion2', 'e2000000-0000-4000-8000-000000000002'),
  ('ruiz', 'e3000000-0000-4000-8000-000000000001'),
  ('salazar', 'e3000000-0000-4000-8000-000000000002');
grant select on ids to authenticated, anon;

-- Las comprobaciones se limitan a las sesiones de esta prueba: la base local
-- puede tener sesiones de los recorridos de navegador.
create function pg_temp.propia(p_serie uuid, p_id uuid) returns boolean language sql stable as $$
  select p_serie in ('98000000-0000-4000-8000-000000000001', '98000000-0000-4000-8000-000000000002')
    or p_id = '98000000-0000-4000-8000-000000000003'
$$;
grant execute on function pg_temp.propia(uuid, uuid) to authenticated;

create function pg_temp.id(p text) returns uuid language sql stable as $$ select valor from ids where clave = p $$;
create function pg_temp.como(p_usuario text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_usuario, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.id(text), pg_temp.como(text) to authenticated, anon;

-- Sesión futura número n de la serie principal, por orden de inicio.
create function pg_temp.sesion(n integer) returns uuid language sql stable security definer as $$
  select id from public.sesiones where serie_id = '98000000-0000-4000-8000-000000000001' and inicio > now()
  order by inicio offset n - 1 limit 1
$$;
create function pg_temp.version(p uuid) returns integer language sql stable security definer as $$
  select version from public.sesiones where id = p
$$;
grant execute on function pg_temp.sesion(integer), pg_temp.version(uuid) to authenticated;

-- ── Permisos de escritura ──
set local role anon;
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '17:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'))$$, '42501', null, 'anon no programa');
reset role;

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '17:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'))$$, '42501', null, 'una familia no programa');
select throws_ok($$select public.admin_crear_ubicacion(gen_random_uuid(), 'Ubicación nueva')$$, '42501', null, 'una familia no crea ubicaciones');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '17:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'))$$, '42501', null, 'un entrenador no programa en esta entrega');
select is(public.es_entrenador(), true, 'la cuenta del entrenador se reconoce');
select is(public.es_administrador(), false, 'el entrenador no es administrador');

-- ── Programación ──
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select is(public.es_entrenador(), false, 'la administración no es entrenador');
select is(
  public.admin_programar_actividad(pg_temp.id('serie'), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
    (select lunes from fechas), '17:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), (select hasta from fechas), '{2,4}'),
  8, 'una serie de martes y jueves durante cuatro semanas crea ocho sesiones');
select is(
  public.admin_programar_actividad(pg_temp.id('serie'), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
    (select lunes from fechas), '17:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), (select hasta from fechas), '{4,2}'),
  8, 'repetir la misma clave con los mismos datos no duplica');
select throws_ok($$select public.admin_programar_actividad(pg_temp.id('serie'), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '18:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), (select hasta from fechas), '{2,4}')$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave con otros datos se rechaza');
select is((select count(*)::int from public.sesiones where serie_id = pg_temp.id('serie')), 8, 'quedan ocho sesiones');
select results_eq(
  $$select to_char(inicio at time zone 'UTC', 'HH24:MI'), to_char(inicio at time zone 'America/Mexico_City', 'HH24:MI ID'),
      extract(epoch from fin - inicio)::int / 60
    from public.sesiones where id = pg_temp.sesion(1)$$,
  $$values ('23:00'::text, '17:00 2'::text, 90)$$,
  'las 17:00 de Ciudad de México se guardan como 23:00 UTC, un martes, con 90 minutos');

select is(
  public.admin_programar_actividad(pg_temp.id('otra'), 'entrenamiento', array[pg_temp.id('cat_benitez')], null,
    (select lunes from fechas), '16:00', 60, pg_temp.id('ubicacion2'), pg_temp.id('salazar'), (select hasta from fechas), '{1,3}'),
  8, 'otra serie de otra categoría');
select is(
  public.admin_programar_actividad(pg_temp.id('partido'), 'competencia', array[pg_temp.id('cat_andrade')], 'Copa Ficticia',
    (select jueves from fechas) + 2, '10:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz')),
  1, 'una competencia es una sesión sola');
select is(
  public.admin_programar_actividad(pg_temp.id('partido'), 'competencia', array[pg_temp.id('cat_andrade')], 'Copa Ficticia',
    (select jueves from fechas) + 2, '10:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz')),
  1, 'repetir la competencia con la misma clave no lo duplica');
select is((select count(*)::int from public.sesiones where id = pg_temp.id('partido')), 1, 'la competencia existe una vez');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'competencia', array[pg_temp.id('cat_andrade')], '  ',
  (select lunes from fechas), '10:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'))$$,
  'P0001', 'Escribe el nombre de la actividad.', 'una competencia necesita título');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  current_date - 1, '10:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'))$$,
  'P0001', 'La primera sesión debe empezar más tarde que ahora.', 'no se programa en el pasado');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '10:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), (select lunes from fechas) + 400, '{1}')$$,
  'P0001', 'Una serie puede durar como máximo un año.', 'una serie no supera un año');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '10:00', 90, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), (select lunes from fechas) + 7, '{}')$$,
  'P0001', 'Elige al menos un día de la semana para repetir.', 'una serie necesita días');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '10:00', 5, pg_temp.id('ubicacion1'), pg_temp.id('ruiz'))$$,
  'P0001', 'La duración debe estar entre 15 minutos y 14 días.', 'la duración tiene límites');
select lives_ok($$select public.admin_archivar_ubicacion(pg_temp.id('ubicacion2'), true)$$, 'archivar una ubicación');
select throws_ok($$select public.admin_programar_actividad(gen_random_uuid(), 'entrenamiento', array[pg_temp.id('cat_andrade')], null,
  (select lunes from fechas), '10:00', 60, pg_temp.id('ubicacion2'), pg_temp.id('ruiz'))$$,
  'P0001', 'Elige una ubicación activa.', 'una ubicación archivada no se elige');
select is((select count(*)::int from public.sesiones where ubicacion_id = pg_temp.id('ubicacion2') and pg_temp.propia(serie_id, id)), 8,
  'archivar la ubicación conserva las sesiones que ya la usan');
select lives_ok($$select public.admin_archivar_ubicacion(pg_temp.id('ubicacion2'), false)$$, 'restaurar la ubicación');
reset role;

-- Una sesión ya ocurrida de la misma serie, para comprobar que no se reescribe.
insert into public.sesiones (id, serie_id, tipo, categoria_ids, inicio, fin, ubicacion_id, entrenador_id, creado_por)
values ('98000000-0000-4000-8000-0000000000aa', pg_temp.id('serie'), 'entrenamiento', array[pg_temp.id('cat_andrade')],
  now() - interval '7 days', now() - interval '7 days' + interval '90 minutes', pg_temp.id('ubicacion1'), pg_temp.id('ruiz'),
  'd0000000-0000-4000-8000-000000000001');
-- Una familia nueva sin alumnos (la familia Carrera del seed puede recibir
-- alumnos en los recorridos de navegador).
insert into auth.users (id, aud, role, email) values ('98000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'calendario.sin.alumnos@ejemplo.test');
insert into public.familias (id, nombre) values ('98000000-0000-4000-8000-0000000000f1', 'Familia sin alumnos');
insert into public.familia_miembros (familia_id, user_id) values ('98000000-0000-4000-8000-0000000000f1', '98000000-0000-4000-8000-0000000000c1');
create temporary table antes on commit drop as select * from public.sesiones;
grant select on antes to authenticated;

-- ── Cambiar una fecha ──
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select is(
  public.admin_modificar_sesion(pg_temp.sesion(3), 1, 'una', (select jueves from fechas) + 1, '18:30', 60,
    pg_temp.id('ubicacion2'), pg_temp.id('salazar'), null, 'Pista 1 en mantenimiento'),
  1, 'cambiar solo una fecha modifica una sesión');
select results_eq(
  $$select to_char(inicio at time zone 'America/Mexico_City', 'HH24:MI ID'), extract(epoch from fin - inicio)::int / 60,
      ubicacion_id, entrenador_id, excepcion, version
    from public.sesiones where id = pg_temp.sesion(3)$$,
  $$values ('18:30 5'::text, 60, 'e2000000-0000-4000-8000-000000000002'::uuid, 'e3000000-0000-4000-8000-000000000002'::uuid, true, 2)$$,
  'la sesión pasa al viernes, con otra ubicación y responsable, y queda como excepción');
select is(
  (select count(*)::int from public.sesiones s join antes a using (id) where s.id <> pg_temp.sesion(3)
     and (s.inicio, s.fin, s.ubicacion_id, s.entrenador_id, s.version) is distinct from (a.inicio, a.fin, a.ubicacion_id, a.entrenador_id, a.version)),
  0, 'ninguna otra sesión cambió');
select results_eq(
  $$select accion, alcance, motivo, (anterior ->> 'ubicacion_id')::uuid, (nuevo ->> 'ubicacion_id')::uuid
    from public.sesion_historial where sesion_id = pg_temp.sesion(3) order by id$$,
  $$values ('programar'::text, null::text, null::text, null::uuid, 'e2000000-0000-4000-8000-000000000001'::uuid),
           ('modificar', 'una', 'Pista 1 en mantenimiento', 'e2000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002')$$,
  'el historial conserva el valor anterior y el nuevo');
select is(
  public.admin_modificar_sesion(pg_temp.sesion(3), 1, 'una', (select jueves from fechas) + 1, '18:30', 60,
    pg_temp.id('ubicacion2'), pg_temp.id('salazar'), null, 'Pista 1 en mantenimiento'),
  0, 'reenviar el mismo cambio no es un conflicto ni repite el historial');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(3), 1, 'una', (select jueves from fechas) + 1, '19:00', 60,
    pg_temp.id('ubicacion2'), pg_temp.id('salazar'), null, null)$$,
  'P0001', 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.', 'un cambio sobre una versión vieja se rechaza');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(3), 1, 'futuras', (select jueves from fechas) + 1, '18:30', 60,
    pg_temp.id('ubicacion2'), pg_temp.id('salazar'), null, 'Pista 1 en mantenimiento')$$,
  'P0001', 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.', 'otra extensión del cambio no se confirma como un reintento');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(3), 1, 'una', (select jueves from fechas) + 1, '18:30', 60,
    pg_temp.id('ubicacion2'), pg_temp.id('salazar'), null, 'Otro motivo')$$,
  'P0001', 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.', 'otro motivo no se confirma como un reintento');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(3), null, 'una', (select jueves from fechas) + 1, '18:30', 60,
    pg_temp.id('ubicacion2'), pg_temp.id('salazar'), null, null)$$,
  'P0001', 'Recarga la página y vuelve a intentarlo.', 'se exige una versión válida');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(3), 2, 'futuras', (select jueves from fechas) + 1, '24:00', 60,
    pg_temp.id('ubicacion2'), pg_temp.id('salazar'), null, null)$$,
  'P0001', 'Indica la fecha y la hora.', 'las 24:00 no mueven el día de una serie');
-- Tras mover la tercera al viernes, la cuarta es el jueves de la semana siguiente.
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(4), 1, 'una', (select jueves from fechas) + 7, '17:00', 90,
    pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), null, null)$$,
  'P0001', 'No hay cambios que guardar.', 'guardar sin cambios se avisa');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(4), 1, 'futuras', (select jueves from fechas) + 8, '17:00', 90,
    pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), null, null)$$,
  'P0001', 'Para cambiar el día, modifica solo esta fecha.', 'las futuras no se mueven de día');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.id('partido'), 1, 'futuras', (select jueves from fechas) + 2, '11:00', 90,
    pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), 'Copa Ficticia', null)$$,
  'P0001', 'Esta sesión no pertenece a una serie.', 'un partido suelto no tiene futuras');
select throws_ok($$select public.admin_modificar_sesion('98000000-0000-4000-8000-0000000000aa', 1, 'una', (select lunes from fechas), '17:00', 90,
    pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), null, null)$$,
  'P0001', 'Esta sesión ya empezó: se conserva tal como ocurrió.', 'una sesión pasada no se reprograma');

-- ── Cambiar las futuras desde la segunda sesión ──
select is(
  public.admin_modificar_sesion(pg_temp.sesion(2), 1, 'futuras', (select jueves from fechas), '16:30', 75,
    pg_temp.id('ubicacion1'), pg_temp.id('salazar'), null, 'Nuevo horario'),
  6, 'las futuras cambian la segunda y las siguientes, salvo la excepción');
select results_eq(
  $$select n, to_char(inicio at time zone 'America/Mexico_City', 'HH24:MI'), entrenador_id
    from (select row_number() over (order by inicio) n, * from public.sesiones where serie_id = pg_temp.id('serie') and inicio > now()) x
    order by n$$,
  $$values (1::bigint, '17:00'::text, 'e3000000-0000-4000-8000-000000000001'::uuid),
           (2, '16:30', 'e3000000-0000-4000-8000-000000000002'),
           (3, '18:30', 'e3000000-0000-4000-8000-000000000002'),
           (4, '16:30', 'e3000000-0000-4000-8000-000000000002'),
           (5, '16:30', 'e3000000-0000-4000-8000-000000000002'),
           (6, '16:30', 'e3000000-0000-4000-8000-000000000002'),
           (7, '16:30', 'e3000000-0000-4000-8000-000000000002'),
           (8, '16:30', 'e3000000-0000-4000-8000-000000000002')$$,
  'la primera y la excepción conservan su horario; las demás tienen el nuevo');
select is(
  (select count(*)::int from public.sesiones s join antes a using (id)
    where s.serie_id = pg_temp.id('serie') and s.inicio > now()
      and (s.inicio at time zone 'America/Mexico_City')::date <> (a.inicio at time zone 'America/Mexico_City')::date
      and s.id <> pg_temp.sesion(3)),
  0, 'cada sesión cambiada conserva su día');
select is(
  (select count(*)::int from public.sesiones s join antes a using (id)
    where (s.serie_id is distinct from pg_temp.id('serie') or s.id = '98000000-0000-4000-8000-0000000000aa')
      and (s.inicio, s.fin, s.ubicacion_id, s.entrenador_id, s.version, s.estado) is distinct from (a.inicio, a.fin, a.ubicacion_id, a.entrenador_id, a.version, a.estado)),
  0, 'la sesión pasada, el partido y la otra serie no cambian');
select is((select count(*)::int from public.sesion_historial h join public.sesiones s on s.id = h.sesion_id
    where h.alcance = 'futuras' and pg_temp.propia(s.serie_id, s.id)), 6, 'una entrada de historial por sesión cambiada');
select is((select excepcion from public.sesiones where id = pg_temp.sesion(4)), false, 'las futuras siguen a la serie');

-- ── Cancelar y restaurar ──
select throws_ok($$select public.admin_cancelar_sesion(pg_temp.sesion(5), pg_temp.version(pg_temp.sesion(5)), 'una', '  ')$$,
  'P0001', 'Escribe el motivo de la cancelación.', 'cancelar exige motivo');
select is(public.admin_cancelar_sesion(pg_temp.sesion(5), pg_temp.version(pg_temp.sesion(5)), 'una', 'Feriado'), 1, 'cancelar una fecha');
select is(public.admin_cancelar_sesion(pg_temp.sesion(5), pg_temp.version(pg_temp.sesion(5)) - 1, 'una', 'Feriado'), 0,
  'reenviar la cancelación no la repite');
select throws_ok($$select public.admin_cancelar_sesion(pg_temp.sesion(5), pg_temp.version(pg_temp.sesion(5)) - 1, 'futuras', 'Feriado')$$,
  'P0001', 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.', 'una cancelación de una fecha no confirma las siguientes');
select results_eq($$select estado, motivo_cancelacion from public.sesiones where id = pg_temp.sesion(5)$$,
  $$values ('cancelada'::text, 'Feriado'::text)$$, 'la sesión cancelada se conserva con su motivo');
select throws_ok($$select public.admin_modificar_sesion(pg_temp.sesion(5), pg_temp.version(pg_temp.sesion(5)), 'una', (select lunes from fechas) + 15, '16:30', 75,
    pg_temp.id('ubicacion1'), pg_temp.id('salazar'), null, null)$$,
  'P0001', 'La sesión está cancelada. Restáurala antes de cambiarla.', 'una sesión cancelada no se reprograma');
select is(public.admin_restaurar_sesion(pg_temp.sesion(5), pg_temp.version(pg_temp.sesion(5)), 'Se recupera la fecha'), 1, 'restaurar la sesión');
select results_eq($$select estado, motivo_cancelacion from public.sesiones where id = pg_temp.sesion(5)$$,
  $$values ('programada'::text, null::text)$$, 'la sesión vuelve a estar programada');
select is(public.admin_cancelar_sesion(pg_temp.sesion(6), pg_temp.version(pg_temp.sesion(6)), 'futuras', 'Fin de temporada'), 3,
  'cancelar las futuras desde la sexta cancela tres');
select results_eq(
  $$select estado, count(*)::int from public.sesiones where serie_id = pg_temp.id('serie') group by estado order by estado$$,
  $$values ('cancelada'::text, 3), ('programada', 6)$$, 'las anteriores siguen programadas');
reset role;
select throws_ok($$delete from public.sesiones where id = '98000000-0000-4000-8000-0000000000aa'$$,
  'P0001', 'El calendario conserva sus registros: cancela en lugar de borrar.', 'ni siquiera el dueño de la base borra sesiones');
select throws_ok($$update public.sesion_historial set motivo = 'otro'$$,
  'P0001', 'El calendario conserva sus registros: cancela en lugar de borrar.', 'el historial no se reescribe');

-- ── Lectura por perfil ──
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.sesiones where not categoria_ids && array[pg_temp.id('cat_andrade')]), 0,
  'la familia Andrade no lee sesiones de otras categorías');
select is((select count(*)::int from public.sesiones where categoria_ids && array[pg_temp.id('cat_andrade')] and pg_temp.propia(serie_id, id)), 10,
  'la familia Andrade lee las sesiones de la categoría de Mateo, incluida la pasada y el partido');
select is((select count(*)::int from public.sesion_historial), 0, 'la familia no lee el historial interno');
select is((select count(*)::int from public.ubicaciones) + (select count(*)::int from public.entrenadores) + (select count(*)::int from public.series_actividad),
  0, 'la familia no lee directamente canchas, responsables ni series');
select results_eq(
  $$select distinct categorias, alumnos from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where pg_temp.propia(serie_id, id)$$,
  $$values (array['Prueba Juvenil']::text[], array['Mateo Andrade']::text[])$$,
  'la agenda familiar muestra la categoría y el alumno');
select results_eq(
  $$select tipo, titulo, ubicacion, entrenador from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where id = pg_temp.id('partido')$$,
  $$values ('competencia'::text, 'Copa Ficticia'::text, 'Pista de prueba 1'::text, 'Diego Ruiz'::text)$$,
  'la familia ve el partido con cancha y responsable');
select is((select count(*)::int from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where cambiada and pg_temp.propia(serie_id, id)), 7,
  'la agenda marca las sesiones con cambios');
select throws_ok($$select * from public.calendario_visible((select lunes from fechas), (select lunes from fechas) + 90)$$,
  'P0001', 'Elige un rango de hasta 62 días.', 'el rango de la agenda está acotado');

select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.sesiones where not categoria_ids && array[pg_temp.id('cat_benitez')]), 0, 'la familia Benítez solo ve su categoría');
select is((select count(*)::int from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where pg_temp.propia(serie_id, id)), 8,
  'la familia Benítez ve las ocho sesiones de la categoría de Tomás');
select pg_temp.como('98000000-0000-4000-8000-0000000000c1');
select is((select count(*)::int from public.sesiones)
    + (select count(*)::int from public.calendario_visible((select lunes from fechas), (select hasta from fechas))),
  0, 'una familia sin alumnos no ve sesiones');

select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.sesiones where entrenador_id <> pg_temp.id('ruiz')
    and not categoria_ids && array['e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002']::uuid[]), 0,
  'el entrenador solo lee lo que tiene asignado o es de sus categorías');
select results_eq(
  $$select count(*)::int, bool_and(alumnos = '{}') from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where pg_temp.propia(serie_id, id)$$,
  $$values (9, true)$$, 'su agenda tiene la serie de su categoría y la competencia, sin nombres de alumnos');
select pg_temp.como('e1000000-0000-4000-8000-000000000002');
select results_eq(
  $$select count(*)::int, bool_and(categorias = array['Prueba Elite']) from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where pg_temp.propia(serie_id, id)$$,
  $$values (8, true)$$, 'otra entrenadora solo ve las sesiones de su categoría');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.sesion_historial) + (select count(*)::int from public.series_actividad), 0,
  'el entrenador no lee historial ni series');
select is((select count(*)::int from public.entrenadores), 1, 'el entrenador ve solo su ficha');
reset role;

-- La sesión elegida puede tener ya los valores que se quieren aplicar.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_restaurar_sesion(pg_temp.sesion(5), pg_temp.version(pg_temp.sesion(5)) - 1, 'Motivo distinto')$$,
  'P0001', 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.', 'un motivo distinto no reintenta la restauración');
select is(
  public.admin_modificar_sesion(pg_temp.sesion(1), 1, 'futuras', (select martes from fechas), '17:00', 90,
    pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), null, 'Recuperar el horario'),
  3, 'las siguientes cambian aunque la elegida ya tenga esos valores');
select is(
  public.admin_modificar_sesion(pg_temp.sesion(1), 1, 'futuras', (select martes from fechas), '17:00', 90,
    pg_temp.id('ubicacion1'), pg_temp.id('ruiz'), null, 'Recuperar el horario'),
  0, 'se puede repetir el cambio aunque la sesión elegida no necesitara cambios');
reset role;

-- Sin categorías, la actividad es para todo el equipo.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select is(public.admin_programar_actividad('98000000-0000-4000-8000-000000000004', 'rodada', '{}', 'Rodada general',
  (select lunes from fechas) + 5, '08:00', 180, null, null), 1, 'una rodada de todo el equipo no exige ubicación ni responsable');
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where id = '98000000-0000-4000-8000-000000000004'), 1, 'Andrade ve la rodada de todo el equipo');
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.calendario_visible((select lunes from fechas), (select hasta from fechas)) where id = '98000000-0000-4000-8000-000000000004'), 1, 'y Benítez también');
reset role;

set local role anon;
select throws_ok($$select * from public.calendario_visible(current_date, current_date)$$, '42501', null, 'anon no lee la agenda');
reset role;

select * from finish();
rollback;
