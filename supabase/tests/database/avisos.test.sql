-- T010: avisos internos y cola de envíos simulada. Borradores, vista previa de
-- destinatarios por audiencia, publicación con audiencia guardada, lectura por
-- familia, pausa, fallo simulado y reintento, intentos vencidos y
-- recordatorios de pago que se recalculan al procesarse.
begin;
create extension if not exists pgtap with schema extensions;
select plan(85);

create temporary table ids (clave text primary key, valor uuid) on commit drop;
insert into ids values
  ('admin', 'd0000000-0000-4000-8000-000000000001'),
  ('u_andrade', 'a0000000-0000-4000-8000-000000000001'),
  ('u_benitez', 'b0000000-0000-4000-8000-000000000001'),
  ('u_carrera', 'c0000000-0000-4000-8000-000000000002'),
  ('u_ruiz', 'e1000000-0000-4000-8000-000000000001'),
  ('andrade', 'a0000000-0000-4000-8000-0000000000f1'),
  ('benitez', 'b0000000-0000-4000-8000-0000000000f1'),
  ('carrera', 'c0000000-0000-4000-8000-0000000000f1'),
  ('mateo', 'a0000000-0000-4000-8000-0000000000a1'),
  ('tomas', 'b0000000-0000-4000-8000-0000000000a1'),
  ('sub12a', 'e0000000-0000-4000-8000-000000000002'),
  ('plan_tomas', 'f1000000-0000-4000-8000-000000000003'),
  ('al_categoria', '9a000000-0000-4000-8000-000000000001'),
  ('a_todos', '9a000000-0000-4000-8000-000000000002'),
  ('a_carrera', '9a000000-0000-4000-8000-000000000003'),
  ('a_categoria', '9a000000-0000-4000-8000-000000000004'),
  ('borrador', '9a000000-0000-4000-8000-000000000005');
grant select on ids to authenticated, anon;

create function pg_temp.id(p text) returns uuid language sql stable as $$ select valor from ids where clave = p $$;
create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.envio(p_aviso text, p_familia text) returns uuid language sql stable security definer as $$
  select id from public.envios where clave = 'aviso:' || pg_temp.id(p_aviso) || ':' || pg_temp.id(p_familia)
$$;
grant execute on function pg_temp.id(text), pg_temp.como(text), pg_temp.envio(text, text) to authenticated, anon;

-- La cola de la base local puede tener envíos de los recorridos de navegador:
-- esta prueba los aparta para contar solo los suyos.
update public.envios set proximo_intento = now() + interval '1 year' where estado = 'pendiente';

-- ── Sin sesión ──
set local role anon;
select throws_ok('select count(*) from public.avisos', '42501', null, 'una sesión sin autenticar no lee avisos');
select throws_ok('select count(*) from public.envios', '42501', null, 'ni la cola de envíos');
select throws_ok($$select public.familia_marcar_aviso_visto(gen_random_uuid())$$, '42501', null, 'ni marca avisos');

-- ── Borradores ──
set local role authenticated;
select pg_temp.como('u_andrade');
select throws_ok($$select public.admin_guardar_aviso(gen_random_uuid(), 0, 'Hola', 'Texto', 'academia', null)$$,
  '42501', null, 'una familia no crea avisos');
select throws_ok($$select public.admin_pausar_cola(true, 'x')$$, '42501', null, 'ni pausa la cola');
select throws_ok($$select * from public.admin_tomar_envios(5)$$, '42501', null, 'ni procesa envíos');

select pg_temp.como('u_ruiz');
select throws_ok($$select * from public.admin_destinatarios_aviso(gen_random_uuid())$$, '42501', null,
  'un responsable no ve destinatarios');

select pg_temp.como('admin');
select is(public.admin_guardar_aviso(pg_temp.id('al_categoria'), 0, '  Cambio de   pista ', E'El jueves entrenamos en la Pista 2.  \r\n\r\nLleven agua.\n',
  'categoria', pg_temp.id('sub12a')), 1, 'la administración crea un borrador');
select is(public.admin_guardar_aviso(pg_temp.id('al_categoria'), 0, 'Cambio de pista', E'El jueves entrenamos en la Pista 2.\n\nLleven agua.',
  'categoria', pg_temp.id('sub12a')), 1, 'un reintento del alta devuelve el mismo borrador');
select results_eq($$select titulo, cuerpo, version from public.avisos where id = pg_temp.id('al_categoria')$$,
  $$values ('Cambio de pista'::text, E'El jueves entrenamos en la Pista 2.\n\nLleven agua.'::text, 1)$$,
  'el título se limpia y el texto conserva los párrafos');
select throws_ok($$select public.admin_guardar_aviso(gen_random_uuid(), 0, 'Hola', '   ', 'academia', null)$$,
  'P0001', 'Escribe el texto del aviso.', 'el texto es obligatorio');
select throws_ok($$select public.admin_guardar_aviso(gen_random_uuid(), 0, 'Hola', 'Texto', 'categoria', null)$$,
  'P0001', 'Elige una categoría activa.', 'la audiencia necesita su categoría');
select throws_ok($$select public.admin_guardar_aviso(gen_random_uuid(), 0, 'Hola', 'Texto', 'todos', null)$$,
  'P0001', 'Elige a quién va dirigido el aviso.', 'y un tipo conocido');
select is(public.admin_guardar_aviso(pg_temp.id('al_categoria'), 1, 'Cambio de pista', E'El jueves entrenamos en la Pista 2.\n\nLleven agua y casco.',
  'categoria', pg_temp.id('sub12a')), 2, 'corregir el borrador sube la versión');
select throws_ok($$select public.admin_guardar_aviso(pg_temp.id('al_categoria'), 1, 'Otro título', 'Otro texto', 'categoria', pg_temp.id('sub12a'))$$,
  'P0001', 'El aviso cambió mientras lo editabas. Recarga la página y revisa el texto.',
  'un cambio sobre una versión anterior se rechaza');

select pg_temp.como('u_andrade');
select is((select count(*)::int from public.avisos where id = pg_temp.id('al_categoria')), 0, 'la familia no ve borradores');

-- ── Vista previa por audiencia ──
select pg_temp.como('admin');
select results_eq($$select familia, alumnos, representantes from public.admin_destinatarios_aviso(pg_temp.id('al_categoria'))$$,
  $$values ('Familia Andrade'::text, 'Mateo Andrade'::text, 1)$$, 'una categoría llega a las familias de sus alumnos');
select public.admin_guardar_aviso(pg_temp.id('a_todos'), 0, 'Uniformes', 'Ya llegaron los uniformes.', 'academia', null);
select results_eq($$select familia, alumnos from public.admin_destinatarios_aviso(pg_temp.id('a_todos'))$$,
  $$values ('Familia Andrade'::text, 'Lucía Andrade, Mateo Andrade'::text), ('Familia Benítez', 'Tomás Benítez')$$,
  'toda la academia: familias con algún alumno matriculado, sin la familia que no tiene alumnos');
select public.admin_guardar_aviso(pg_temp.id('a_categoria'), 0, 'Sub 14', 'Convocatoria.', 'categoria',
  (select id from public.categorias where nombre = 'Prueba Elite'));
select results_eq($$select familia from public.admin_destinatarios_aviso(pg_temp.id('a_categoria'))$$,
  $$values ('Familia Benítez'::text)$$, 'una categoría llega a las familias de sus alumnos');
select public.admin_guardar_aviso(pg_temp.id('a_carrera'), 0, 'Bienvenida', 'Bienvenidos al club.', 'familia', pg_temp.id('carrera'));
select results_eq($$select familia, alumnos from public.admin_destinatarios_aviso(pg_temp.id('a_carrera'))$$,
  $$values ('Familia Carrera'::text, ''::text)$$, 'una familia concreta recibe el aviso aunque no tenga alumnos');

-- ── Publicación ──
select throws_ok($$select public.admin_publicar_aviso(pg_temp.id('al_categoria'), 1, array[pg_temp.id('andrade')])$$, 'P0001',
  'El aviso cambió después de la vista previa. Revísalo antes de publicar.', 'publicar exige la versión revisada');
select throws_ok($$select public.admin_publicar_aviso(pg_temp.id('al_categoria'), 2, array[pg_temp.id('andrade'), pg_temp.id('benitez')])$$, 'P0001',
  'Los destinatarios cambiaron después de la vista previa (ahora son 1). Revísalos antes de publicar.',
  'y el número de destinatarios de la vista previa');
select throws_ok($$select public.admin_publicar_aviso(pg_temp.id('al_categoria'), 2, array[pg_temp.id('benitez')])$$,
  'P0001', 'Los destinatarios cambiaron después de la vista previa. Revísalos antes de publicar.',
  'una familia distinta con el mismo total no sustituye a la confirmada');
select is((select count(*)::int from public.aviso_destinatarios where aviso_id = pg_temp.id('al_categoria')), 0,
  'un intento rechazado no deja destinatarios');
select is(public.admin_publicar_aviso(pg_temp.id('al_categoria'), 2, array[pg_temp.id('andrade')]), 1, 'la administración publica el aviso');
select is(public.admin_publicar_aviso(pg_temp.id('al_categoria'), 2, array[pg_temp.id('andrade')]), 1, 'repetir la publicación devuelve lo mismo');
select results_eq($$select estado, audiencia_nombre, version from public.avisos where id = pg_temp.id('al_categoria')$$,
  $$values ('publicado'::text, 'Categoría Prueba Juvenil'::text, 3)$$, 'el aviso guarda la audiencia al publicarse');
select results_eq($$select tipo, estado, canal from public.envios where aviso_id = pg_temp.id('al_categoria')$$,
  $$values ('aviso'::text, 'pendiente'::text, 'simulado'::text)$$, 'y deja un envío pendiente por familia en el canal simulado');
select throws_ok($$select public.admin_guardar_aviso(pg_temp.id('al_categoria'), 3, 'Otro', 'Otro', 'academia', null)$$,
  'P0001', 'Solo se puede editar un borrador.', 'un aviso publicado no se edita');
select throws_ok($$select public.admin_archivar_aviso(pg_temp.id('al_categoria'), 3, true)$$,
  'P0001', 'Un aviso publicado no se archiva.', 'ni se archiva');
select is(public.admin_publicar_aviso(pg_temp.id('a_todos'), 1, array[pg_temp.id('andrade'), pg_temp.id('benitez')]), 2, 'el aviso general llega a dos familias');
select is(public.admin_publicar_aviso(pg_temp.id('a_carrera'), 1, array[pg_temp.id('carrera')]), 1, 'y el de bienvenida a una');

reset role;
select throws_ok($$update public.avisos set cuerpo = 'cambiado' where id = pg_temp.id('al_categoria')$$, 'P0001',
  'Un aviso publicado no se modifica.', 'ni siquiera con acceso directo a la tabla');
select throws_ok($$delete from public.envios where aviso_id = pg_temp.id('al_categoria')$$, 'P0001', null, 'los envíos no se borran');

-- La audiencia guardada no se recalcula: Benítez pierde su vínculo con Tomás.
update public.familia_alumnos set revocado_en = now() where familia_id = pg_temp.id('benitez') and alumno_id = pg_temp.id('tomas');
set local role authenticated;
select pg_temp.como('admin');
select results_eq($$select familia from public.admin_destinatarios_aviso(pg_temp.id('a_todos'))$$,
  $$values ('Familia Andrade'::text), ('Familia Benítez')$$, 'el aviso publicado conserva sus destinatarios');
select results_eq($$select familia from public.admin_destinatarios_aviso(pg_temp.id('a_categoria'))$$,
  $$select null::text where false$$, 'un borrador usa los vínculos vigentes de hoy');
select throws_ok($$select public.admin_publicar_aviso(pg_temp.id('a_categoria'), 1, array[pg_temp.id('benitez')])$$, 'P0001',
  'Este aviso no llega a ninguna familia. Elige otra audiencia.', 'y no se publica sin destinatarios');
reset role;
update public.familia_alumnos set revocado_en = null where familia_id = pg_temp.id('benitez') and alumno_id = pg_temp.id('tomas');

-- ── Lectura familiar ──
set local role authenticated;
select pg_temp.como('u_andrade');
select results_eq($$select titulo from public.avisos order by titulo$$,
  $$values ('Cambio de pista'::text), ('Uniformes')$$, 'Andrade lee los avisos de su categoría y los generales');
select throws_ok($$select alumnos from public.aviso_destinatarios$$, '42501', null, 'sin la lista interna de alumnos de la audiencia');
select pg_temp.como('u_benitez');
select results_eq($$select titulo from public.avisos$$, $$values ('Uniformes'::text)$$, 'Benítez no lee el aviso de otra categoría');
select is((select count(*)::int from public.avisos where id = pg_temp.id('al_categoria')), 0, 'ni pidiéndolo por su identificador');
select is((select count(*)::int from public.aviso_destinatarios where familia_id = pg_temp.id('andrade')), 0,
  'ni ve qué familias recibieron avisos');
select pg_temp.como('u_carrera');
select results_eq($$select titulo from public.avisos$$, $$values ('Bienvenida'::text)$$, 'Carrera lee solo su aviso');
select pg_temp.como('u_ruiz');
select is((select count(*)::int from public.avisos), 0, 'un responsable no lee avisos familiares');

-- Vistos: la primera lectura queda registrada; marcar un aviso ajeno no hace nada.
select pg_temp.como('u_benitez');
select public.familia_marcar_aviso_visto(pg_temp.id('al_categoria'));
select pg_temp.como('u_andrade');
select public.familia_marcar_aviso_visto(pg_temp.id('al_categoria'));
select pg_temp.como('admin');
select results_eq($$select familia, visto_en is not null from public.admin_destinatarios_aviso(pg_temp.id('al_categoria'))$$,
  $$values ('Familia Andrade'::text, true)$$, 'Andrade consta como vista');
select results_eq($$select familia, visto_en is not null from public.admin_destinatarios_aviso(pg_temp.id('a_todos'))$$,
  $$values ('Familia Andrade'::text, false), ('Familia Benítez', false)$$, 'marcar un aviso ajeno no cambia nada');

-- Una membresía revocada deja de leer los avisos de la familia.
reset role;
update public.familia_miembros set revocado_en = now() where user_id = pg_temp.id('u_carrera');
set local role authenticated;
select pg_temp.como('u_carrera');
select is((select count(*)::int from public.avisos), 0, 'un representante revocado deja de leer los avisos');
reset role;
update public.familia_miembros set revocado_en = null where user_id = pg_temp.id('u_carrera');
set local role authenticated;

-- ── Archivo ──
select pg_temp.como('admin');
select public.admin_guardar_aviso(pg_temp.id('borrador'), 0, 'Borrador', 'Texto', 'academia', null);
select is(public.admin_archivar_aviso(pg_temp.id('borrador'), 1, true), 2, 'un borrador se archiva');
select throws_ok($$select public.admin_publicar_aviso(pg_temp.id('borrador'), 2, array[pg_temp.id('andrade'), pg_temp.id('benitez')])$$, 'P0001',
  'Restaura el borrador antes de publicarlo.', 'un aviso archivado no se publica');
select is(public.admin_archivar_aviso(pg_temp.id('borrador'), 2, false), 3, 'y se restaura');

-- ── Cola: pausa ──
select throws_ok($$select public.admin_pausar_cola(true, '  ')$$, 'P0001', 'Escribe el motivo de la pausa.', 'pausar exige motivo');
select is(public.admin_pausar_cola(true, 'Revisión del texto'), true, 'la administración pausa la cola');
select is(public.admin_pausar_cola(true, 'Otra vez'), true, 'pausar de nuevo no cambia nada');
select is((select count(*)::int from public.admin_tomar_envios(10)), 0, 'en pausa no se toma ningún envío');
select is((select count(*)::int from public.envios where aviso_id in (pg_temp.id('al_categoria'), pg_temp.id('a_todos'), pg_temp.id('a_carrera'))
  and estado = 'pendiente' and intentos = 0), 4, 'y los envíos siguen pendientes, sin intentos');
select is(public.admin_pausar_cola(false, null), false, 'la administración reanuda la cola');
select results_eq($$select accion, motivo from public.cola_eventos order by id desc limit 2$$,
  $$values ('reanudar'::text, null::text), ('pausar', 'Revisión del texto')$$, 'la pausa y la reanudación quedan registradas');

-- ── Cola: fallo simulado y reintento ──
create temporary table tomados on commit drop as select * from public.admin_tomar_envios(10);
select is((select count(*)::int from tomados), 4, 'al reanudar se toman los cuatro envíos');
select is((select count(*)::int from public.admin_tomar_envios(10)), 0, 'un envío en curso no se toma dos veces');
select results_eq($$select asunto, contenido from tomados where envio_id = pg_temp.envio('al_categoria', 'andrade')$$,
  $$values ('Cambio de pista'::text, E'El jueves entrenamos en la Pista 2.\n\nLleven agua y casco.'::text)$$,
  'el canal recibe el título y el texto publicados');
select is(public.admin_completar_envio(pg_temp.envio('al_categoria', 'andrade'), 1, false, 'Fallo simulado del canal'), 'pendiente',
  'un fallo deja el envío pendiente de reintento');
select is(public.admin_completar_envio(pg_temp.envio('al_categoria', 'andrade'), 1, false, 'Fallo simulado del canal'), 'pendiente',
  'repetir el mismo cierre no cambia nada');
select throws_ok($$select public.admin_completar_envio(pg_temp.envio('al_categoria', 'andrade'), 1, true, null)$$, 'P0001',
  'Ese intento ya terminó como fallido.', 'un intento cerrado no cambia de resultado');
select results_eq($$select estado, intentos, ultimo_error, proximo_intento > now() from public.envios where id = pg_temp.envio('al_categoria', 'andrade')$$,
  $$values ('pendiente'::text, 1, 'Fallo simulado del canal'::text, true)$$, 'el envío espera antes del siguiente intento');
select is((select count(*)::int from public.admin_tomar_envios(10)), 0, 'antes de su hora no se vuelve a tomar');
select lives_ok($$select public.admin_reintentar_envio(pg_temp.envio('al_categoria', 'andrade'))$$, 'la administración adelanta el reintento');
select results_eq($$select envio_id, intento from public.admin_tomar_envios(10)$$,
  $$values (pg_temp.envio('al_categoria', 'andrade'), 2)$$, 'el reintento abre el segundo intento');
select is(public.admin_completar_envio(pg_temp.envio('al_categoria', 'andrade'), 2, true, null), 'enviado', 'y el segundo intento se entrega');
select results_eq($$select numero, resultado, iniciado_en is not null and terminado_en is not null from public.envio_intentos
  where envio_id = pg_temp.envio('al_categoria', 'andrade') order by numero$$,
  $$values (1, 'fallido'::text, true), (2, 'enviado', true)$$, 'cada intento conserva su resultado y sus horas');
select throws_ok($$select public.admin_reintentar_envio(pg_temp.envio('al_categoria', 'andrade'))$$, 'P0001',
  'Solo se reintenta un envío que falló.', 'un envío entregado no se reintenta');
select is((select count(*)::int from public.envios where aviso_id = pg_temp.id('al_categoria')), 1, 'y sigue habiendo un solo envío');

-- Agotar los intentos: el envío queda fallido y un reintento manual concede uno más.
select public.admin_completar_envio(pg_temp.envio('a_todos', 'benitez'), 1, false, 'Fallo simulado del canal');
reset role;
update public.envios set max_intentos = 1 where id = pg_temp.envio('a_carrera', 'carrera');
set local role authenticated;
select is(public.admin_completar_envio(pg_temp.envio('a_carrera', 'carrera'), 1, false, 'Fallo simulado del canal'), 'fallido',
  'sin intentos restantes el envío queda fallido');
select lives_ok($$select public.admin_reintentar_envio(pg_temp.envio('a_carrera', 'carrera'))$$, 'se puede reintentar a mano');
select results_eq($$select estado, max_intentos from public.envios where id = pg_temp.envio('a_carrera', 'carrera')$$,
  $$values ('pendiente'::text, 2)$$, 'con un intento más');

-- Un intento sin respuesta vence y el envío vuelve a la cola.
reset role;
update public.envios set bloqueado_hasta = now() - interval '1 second' where id = pg_temp.envio('a_todos', 'andrade');
set local role authenticated;
select throws_ok($$select public.admin_completar_envio(pg_temp.envio('a_todos', 'andrade'), 1, true, null)$$,
  'P0001', 'Ese intento ya venció.', 'el cierre tardío se rechaza antes de volver a tomar el envío');
select is((select count(*)::int from public.admin_tomar_envios(10) where envio_id = pg_temp.envio('a_todos', 'andrade')), 1,
  'un intento vencido vuelve a la cola');
select results_eq($$select numero, resultado from public.envio_intentos where envio_id = pg_temp.envio('a_todos', 'andrade') order by numero$$,
  $$values (1, 'vencido'::text), (2, null)$$, 'y el intento vencido queda registrado');
select throws_ok($$select public.admin_completar_envio(pg_temp.envio('a_todos', 'andrade'), 1, true, null)$$, 'P0001',
  'Ese intento ya terminó como vencido.', 'quien llega tarde con el intento vencido no lo cierra');

-- ── Recordatorios de pago ──
select set_config('t010.cargo', public.admin_emitir_cargo(pg_temp.id('plan_tomas'), (now() at time zone 'America/Mexico_City')::date, (now() at time zone 'America/Mexico_City')::date,
  (now() at time zone 'America/Mexico_City')::date, 4500, 'Cargo de prueba de avisos', gen_random_uuid())::text, true);
select results_eq($$select pendiente_centavos, en_cola from public.admin_vista_previa_recordatorios() where familia_id = pg_temp.id('benitez')$$,
  $$values (4500, false)$$, 'la vista previa muestra el saldo pendiente de Benítez');
select is(public.admin_preparar_recordatorios((select array_agg(familia_id) from public.admin_vista_previa_recordatorios())) >= 1, true,
  'los recordatorios entran en la cola');
select is(public.admin_preparar_recordatorios((select array_agg(familia_id) from public.admin_vista_previa_recordatorios())), 0,
  'prepararlos otra vez el mismo mes no duplica ninguno');
select throws_ok($$select public.admin_preparar_recordatorios(array[]::uuid[])$$, 'P0001', null, 'la preparación exige las familias de la vista previa');
select throws_ok($$select public.admin_preparar_recordatorios(array[pg_temp.id('carrera')])$$,
  'P0001', 'Las familias con saldo cambiaron. Revisa la vista previa.',
  'un recordatorio no se prepara para otra familia aunque coincida el total');
select public.admin_anular_cargo(current_setting('t010.cargo')::uuid, 'Anulado en la prueba de avisos');
select is((select count(*)::int from public.admin_tomar_envios(50) t join public.envios e on e.id = t.envio_id
  where e.tipo = 'recordatorio' and e.familia_id = pg_temp.id('benitez')), 0,
  'al procesarse se recalcula el saldo: sin deuda no se envía');
select results_eq($$select e.estado, i.resultado from public.envios e join public.envio_intentos i on i.envio_id = e.id
  where e.tipo = 'recordatorio' and e.familia_id = pg_temp.id('benitez')$$,
  $$values ('omitido'::text, 'omitido'::text)$$, 'y queda omitido con su intento');

select * from finish();
rollback;
