-- T005: planes, tarifas y beneficios. Permisos, vigencias, historial y reglas
-- económicas no confirmadas desactivadas.
begin;
create extension if not exists pgtap with schema extensions;
select plan(119);

-- Identificadores de supabase/seed.sql y de la migración.
create temporary table ids (clave text primary key, valor uuid) on commit drop;
insert into ids values
  ('admin', 'd0000000-0000-4000-8000-000000000001'),
  ('mateo', 'a0000000-0000-4000-8000-0000000000a1'),
  ('lucia', 'a0000000-0000-4000-8000-0000000000a2'),
  ('tomas', 'b0000000-0000-4000-8000-0000000000a1'),
  ('beca_lucia', 'f2000000-0000-4000-8000-000000000001'),
  ('plan_mateo', 'f1000000-0000-4000-8000-000000000001'),
  ('categoria_b', 'e0000000-0000-4000-8000-000000000003');
insert into ids select 'm1012', id from public.planes where nombre = 'Mensualidad Infantil y Juvenil';
insert into ids select 'm1317', id from public.planes where nombre = 'Mensualidad Elite';
insert into ids select 'bus', id from public.planes where nombre = 'Transporte';
insert into ids select 'sub12m', id from public.categorias where nombre = 'Prueba Juvenil';
grant select, insert on ids to authenticated;

create temporary table hoy on commit drop as select privado.hoy() as d;
grant select on hoy to anon, authenticated;
-- La migración pudo ejecutarse otro día. Fijar solo el inicio de la tarifa
-- de este escenario dentro de la transacción que se revierte al final.
update public.tarifas set vigente_desde = (select d from hoy)
where plan_id = (select valor from ids where clave = 'm1012') and vigente_desde < (select d from hoy);

-- ─── Valores iniciales ────────────────────────────────────────────────────
select results_eq(
  $$select p.nombre, p.tipo, p.periodicidad, t.importe_centavos
    from public.planes p join public.tarifas t on t.plan_id = p.id
    where p.nombre in ('Mensualidad Infantil y Juvenil', 'Mensualidad Elite', 'Transporte')
    order by p.nombre$$,
  $$values ('Mensualidad Elite'::text, 'mensualidad'::text, 'mensual'::text, 9000),
    ('Mensualidad Infantil y Juvenil', 'mensualidad', 'mensual', 6000),
    ('Transporte', 'servicio', 'sin_confirmar', 2000)$$,
  'la semilla crea los planes del equipo con importes en centavos y el bus sin periodicidad confirmada'
);
select is(
  (select count(*)::int from public.reglas_cobro where porcentaje is null and opcion is null), 3,
  'las reglas de hermanos y acumulación empiezan sin valor'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'privado') and p.prosrc ilike '%reglas_cobro%'),
  1, 'solo la función que guarda las reglas las usa: ninguna las aplica'
);
select col_type_is('public', 'tarifas', 'importe_centavos', 'integer', 'los importes son enteros en centavos');

-- ─── Sesión ausente ───────────────────────────────────────────────────────
set local role anon;
select throws_ok('select * from public.planes', '42501', null, 'anon no lee planes');
select throws_ok('select * from public.tarifas', '42501', null, 'anon no lee tarifas');
select throws_ok('select * from public.matricula_planes', '42501', null, 'anon no lee planes de matrícula');
select throws_ok('select * from public.beneficios', '42501', null, 'anon no lee beneficios');
select throws_ok('select * from public.reglas_cobro', '42501', null, 'anon no lee reglas');
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'bus'), 2500, (select d + 30 from hoy))$$,
  '42501', null, 'anon no programa tarifas'
);
reset role;

-- ─── Familia Andrade: sin lectura ni escritura de precios o acuerdos ──────
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty('select 1 from public.planes', 'una familia no lee planes');
select is_empty('select 1 from public.tarifas', 'una familia no lee tarifas');
select is_empty('select 1 from public.matricula_planes', 'una familia no lee planes de matrícula, ni los de sus alumnos');
select is_empty('select 1 from public.beneficios', 'una familia no lee beneficios, ni la beca de su alumna');
select is_empty('select 1 from public.reglas_cobro', 'una familia no lee reglas');
select ok(
  (public.tarifa_vigente((select valor from ids where clave = 'm1012'), (select d from hoy))).id is null,
  'tarifa_vigente no revela importes a una familia'
);
select throws_ok(
  $$select public.admin_guardar_plan(null, 'Plan familiar', 'servicio', 'mensual')$$,
  '42501', null, 'una familia no crea planes'
);
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'm1012'), 100, (select d + 30 from hoy))$$,
  '42501', null, 'una familia no programa tarifas'
);
select throws_ok(
  $$select public.admin_archivar_plan((select valor from ids where clave = 'bus'), true)$$,
  '42501', null, 'una familia no archiva planes'
);
select throws_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'bus'), (select d from hoy))$$,
  '42501', null, 'una familia no asigna planes a su alumno'
);
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'beca', 'porcentaje', 100, null, 'Autobeca', (select d from hoy))$$,
  '42501', null, 'una familia no se registra beneficios'
);
select throws_ok(
  $$select public.admin_finalizar_beneficio((select valor from ids where clave = 'beca_lucia'), (select d + 400 from hoy))$$,
  '42501', null, 'una familia no modifica la beca de su alumna'
);
select throws_ok(
  $$select public.admin_anular_beneficio((select valor from ids where clave = 'beca_lucia'), 'x')$$,
  '42501', null, 'una familia no anula beneficios'
);
select throws_ok(
  $$select public.admin_guardar_regla_cobro('descuento_segundo_hermano', 50, null)$$,
  '42501', null, 'una familia no configura descuentos de hermanos'
);
select throws_ok(
  $$insert into public.beneficios (matricula_id, plan_id, tipo, modalidad, porcentaje, motivo, vigente_desde)
    values ('f0000000-0000-4000-8000-000000000001', (select valor from ids where clave = 'm1012'), 'beca', 'porcentaje', 100, 'x', current_date)$$,
  '42501', null, 'una familia no inserta beneficios directamente'
);
select throws_ok(
  'update public.tarifas set importe_centavos = 1',
  '42501', null, 'una familia no modifica tarifas directamente'
);
reset role;

-- Familia Benítez tampoco ve los acuerdos de Tomás ni los ajenos.
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty('select 1 from public.matricula_planes union all select 1 from public.beneficios', 'Benítez no lee acuerdos');
reset role;

-- ─── Vigencia del rol administrativo ──────────────────────────────────────
update public.administradores set revocado_en = now() where user_id = (select valor from ids where clave = 'admin');
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'bus'), 2500, (select d + 30 from hoy))$$,
  '42501', null, 'un rol revocado no programa tarifas'
);
select is_empty('select 1 from public.tarifas', 'un rol revocado no lee tarifas');
reset role;
update public.administradores set vigente_desde = now() + interval '1 day', revocado_en = null
where user_id = (select valor from ids where clave = 'admin');
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'beca', 'porcentaje', 10, null, 'Antes de tiempo', (select d from hoy))$$,
  '42501', null, 'un rol que aún no empieza no registra beneficios'
);
reset role;
update public.administradores set vigente_desde = now() - interval '1 day' where user_id = (select valor from ids where clave = 'admin');

-- ─── Administración: planes y tarifas ─────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  (select count(*)::int from public.planes where nombre in ('Mensualidad Infantil y Juvenil', 'Mensualidad Elite', 'Transporte')),
  3, 'la administración lee los planes'
);
select throws_ok(
  $$select public.admin_guardar_plan(null, 'transporte', 'servicio', 'mensual')$$,
  'P0001', 'Ya existe un plan con ese nombre.', 'evita planes duplicados'
);
select throws_ok(
  $$select public.admin_guardar_plan(null, 'Uniforme', 'servicio', 'anual')$$,
  'P0001', 'Elige la periodicidad.', 'valida la periodicidad'
);
insert into ids select 'nuevo_plan', public.admin_guardar_plan(null, '  Campamento  vacacional ', 'servicio', 'unica');
select results_eq(
  $$select nombre, tipo, periodicidad from public.planes where id = (select valor from ids where clave = 'nuevo_plan')$$,
  $$values ('Campamento vacacional'::text, 'servicio'::text, 'unica'::text)$$,
  'crea un plan con el nombre limpio'
);
select lives_ok(
  $$select public.admin_guardar_plan((select valor from ids where clave = 'bus'), 'Transporte', 'servicio', 'mensual')$$,
  'la periodicidad del bus se puede configurar'
);
select results_eq(
  $$select detalle #>> '{antes,periodicidad}', detalle #>> '{despues,periodicidad}' from public.registro_cambios
    where entidad = 'plan' and entidad_id = (select valor from ids where clave = 'bus') order by id desc limit 1$$,
  $$values ('sin_confirmar'::text, 'mensual'::text)$$,
  'el cambio de periodicidad queda registrado'
);

-- Tarifas: desde hoy o futuras, sin reescribir el pasado.
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'm1012'), 6500, (select d - 1 from hoy))$$,
  'P0001', 'Una tarifa nueva empieza hoy o en una fecha futura.', 'no programa tarifas con fecha pasada'
);
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'm1012'), 6500, (select d from hoy))$$,
  'P0001', 'El plan ya tiene una tarifa que empieza ese día. Anúlala antes de programar otra.', 'no duplica la tarifa del día'
);
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'm1012'), 0, (select d + 30 from hoy))$$,
  'P0001', null, 'el importe debe ser positivo'
);
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'm1012'), 6500, null)$$,
  'P0001', 'Indica desde qué fecha rige la tarifa.', 'exige la fecha de inicio'
);
insert into ids select 'tarifa_futura', public.admin_crear_tarifa((select valor from ids where clave = 'm1012'), 6500, (select d + 30 from hoy));
select is(
  (public.tarifa_vigente((select valor from ids where clave = 'm1012'), (select d from hoy))).importe_centavos, 6000,
  'hoy rige la tarifa anterior'
);
select is(
  (public.tarifa_vigente((select valor from ids where clave = 'm1012'), (select d + 29 from hoy))).importe_centavos, 6000,
  'la víspera de la tarifa futura sigue rigiendo la anterior'
);
select is(
  (public.tarifa_vigente((select valor from ids where clave = 'm1012'), (select d + 30 from hoy))).importe_centavos, 6500,
  'la tarifa futura rige desde su primer día'
);
select ok(
  (public.tarifa_vigente((select valor from ids where clave = 'm1012'), (select d - 1 from hoy))).id is null,
  'antes de la primera tarifa no hay importe'
);
select throws_ok(
  $$select public.admin_anular_tarifa((select id from public.tarifas where plan_id = (select valor from ids where clave = 'm1012') and vigente_desde = (select d from hoy)), 'Error')$$,
  'P0001', 'Solo se anula una tarifa que todavía no rige. Programa otra con fecha futura.', 'una tarifa que ya rige no se anula'
);
select throws_ok(
  $$select public.admin_anular_tarifa((select valor from ids where clave = 'tarifa_futura'), '   ')$$,
  'P0001', 'Escribe el motivo.', 'anular exige motivo'
);
select lives_ok(
  $$select public.admin_anular_tarifa((select valor from ids where clave = 'tarifa_futura'), 'Importe mal escrito')$$,
  'anula una tarifa futura con motivo'
);
select results_eq(
  $$select importe_centavos, motivo_anulacion, anulada_por from public.tarifas where id = (select valor from ids where clave = 'tarifa_futura')$$,
  $$values (6500, 'Importe mal escrito'::text, 'd0000000-0000-4000-8000-000000000001'::uuid)$$,
  'la tarifa anulada se conserva con motivo y autor'
);
select is(
  (public.tarifa_vigente((select valor from ids where clave = 'm1012'), (select d + 30 from hoy))).importe_centavos, 6000,
  'una tarifa anulada no rige'
);
select throws_ok(
  $$select public.admin_anular_tarifa((select valor from ids where clave = 'tarifa_futura'), 'Otra vez')$$,
  'P0001', 'La tarifa ya está anulada.', 'no anula dos veces'
);
select lives_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'm1012'), 6600, (select d + 30 from hoy))$$,
  'tras anularla se programa otra tarifa el mismo día'
);
select results_eq(
  $$select accion from public.registro_cambios where entidad = 'tarifa'
    and (detalle ->> 'plan_id')::uuid = (select valor from ids where clave = 'm1012') order by id$$,
  $$values ('crear'::text), ('anular'::text), ('crear'::text)$$,
  'el historial de tarifas queda registrado'
);
select is(
  (select count(*)::int from public.tarifas where plan_id = (select valor from ids where clave = 'm1012')), 3,
  'ninguna tarifa se borra'
);

-- Archivo de planes.
select throws_ok(
  $$select public.admin_archivar_plan((select valor from ids where clave = 'm1012'), true)$$,
  'P0001', 'Hay alumnos con este plan vigente o programado. Finaliza esos planes antes de archivarlo.',
  'no archiva un plan con alumnos vigentes'
);
select lives_ok($$select public.admin_archivar_plan((select valor from ids where clave = 'nuevo_plan'), true)$$, 'archiva un plan sin alumnos');
select throws_ok(
  $$select public.admin_crear_tarifa((select valor from ids where clave = 'nuevo_plan'), 5000, (select d + 1 from hoy))$$,
  'P0001', 'Elige un plan activo.', 'un plan archivado no recibe tarifas'
);
select throws_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'nuevo_plan'), (select d from hoy))$$,
  'P0001', 'Elige un plan activo.', 'un plan archivado no se asigna'
);
select throws_ok(
  $$select public.admin_guardar_plan((select valor from ids where clave = 'nuevo_plan'), 'Campamento', 'servicio', 'unica')$$,
  'P0001', 'El plan está archivado. Restáuralo antes de modificarlo.', 'un plan archivado no se edita'
);
select lives_ok($$select public.admin_archivar_plan((select valor from ids where clave = 'nuevo_plan'), false)$$, 'restaura el plan');

-- ─── Plan de la matrícula ─────────────────────────────────────────────────
select throws_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'), (select d + 5 from hoy))$$,
  'P0001', 'El alumno ya tiene este plan en esas fechas.', 'no solapa el mismo plan'
);
select throws_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'bus'), (select d + 5 from hoy), (select d from hoy))$$,
  'P0001', 'La fecha de fin no puede ser anterior al inicio.', 'valida el orden de las fechas'
);
insert into ids select 'sin_matricula', public.admin_crear_alumno('Sin', 'Matrícula', (select valor from ids where clave = 'sub12m'));
reset role;
delete from public.matriculas where alumno_id = (select valor from ids where clave = 'sin_matricula');
set local role authenticated;
select throws_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'sin_matricula'), (select valor from ids where clave = 'bus'), (select d from hoy))$$,
  'P0001', 'El alumno está dado de baja. Reactívalo primero.', 'exige matrícula abierta'
);
insert into ids select 'bus_mateo', public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'bus'), (select d from hoy));
select results_eq(
  $$select mp.matricula_id, mp.vigente_desde, mp.vigente_hasta, mp.creado_por from public.matricula_planes mp
    where mp.id = (select valor from ids where clave = 'bus_mateo')$$,
  $$select 'f0000000-0000-4000-8000-000000000001'::uuid, (select d from hoy), null::date, 'd0000000-0000-4000-8000-000000000001'::uuid$$,
  'asigna el bus a la matrícula con fecha y autor'
);
select throws_ok(
  $$select public.admin_finalizar_plan((select valor from ids where clave = 'bus_mateo'), (select d - 1 from hoy))$$,
  'P0001', 'La fecha de fin no puede ser anterior al inicio.', 'no termina antes de empezar'
);
select lives_ok(
  $$select public.admin_finalizar_plan((select valor from ids where clave = 'bus_mateo'), (select d + 10 from hoy))$$,
  'finaliza el bus en una fecha'
);
select throws_ok(
  $$select public.admin_finalizar_plan((select valor from ids where clave = 'bus_mateo'), (select d + 20 from hoy))$$,
  'P0001', 'La vigencia ya termina en esa fecha o antes.', 'finalizar no alarga la vigencia'
);
select throws_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'bus'), (select d + 10 from hoy))$$,
  'P0001', 'El alumno ya tiene este plan en esas fechas.', 'el último día de vigencia está incluido'
);
insert into ids select 'bus_mateo_2', public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'bus'), (select d + 11 from hoy));
select ok((select valor from ids where clave = 'bus_mateo_2') is not null, 'vuelve a tener el plan desde el día siguiente');
select throws_ok(
  $$select public.admin_anular_plan((select valor from ids where clave = 'bus_mateo_2'), '')$$,
  'P0001', 'Escribe el motivo.', 'anular un plan exige motivo'
);
select lives_ok(
  $$select public.admin_anular_plan((select valor from ids where clave = 'bus_mateo_2'), 'Registrado por error')$$,
  'anula un plan registrado por error'
);
select results_eq(
  $$select motivo_anulacion from public.matricula_planes where id = (select valor from ids where clave = 'bus_mateo_2')$$,
  $$values ('Registrado por error'::text)$$,
  'el plan anulado se conserva con su motivo'
);
select lives_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'bus'), (select d + 11 from hoy))$$,
  'un plan anulado no bloquea las mismas fechas'
);
select throws_ok(
  $$insert into public.matricula_planes (matricula_id, plan_id, vigente_desde)
    values ('f0000000-0000-4000-8000-000000000001', (select valor from ids where clave = 'bus'), (select d + 50 from hoy))$$,
  '42501', null, 'la administración tampoco escribe fuera de las funciones'
);
reset role;
select throws_ok(
  $$insert into public.matricula_planes (matricula_id, plan_id, vigente_desde)
    values ('f0000000-0000-4000-8000-000000000001', (select valor from ids where clave = 'bus'), (select d + 50 from hoy))$$,
  '23P01', null, 'la base impide solapar el mismo plan aunque se salte la función'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- ─── Beneficios ───────────────────────────────────────────────────────────
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'beca', 'porcentaje', 0, null, 'Beca', (select d from hoy))$$,
  'P0001', 'El porcentaje debe estar entre 1 y 100.', 'el porcentaje no puede ser cero'
);
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'beca', 'porcentaje', 101, null, 'Beca', (select d from hoy))$$,
  'P0001', 'El porcentaje debe estar entre 1 y 100.', 'el porcentaje no supera 100'
);
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'acuerdo', 'descuento', null, 0, 'Descuento', (select d from hoy))$$,
  'P0001', 'El descuento debe ser mayor que cero.', 'un descuento fijo debe ser positivo'
);
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'premio', 'porcentaje', 10, null, 'Premio', (select d from hoy))$$,
  'P0001', 'Elige el tipo de beneficio.', 'valida el tipo'
);
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'beca', 'porcentaje', 10, null, '  ', (select d from hoy))$$,
  'P0001', 'Escribe el motivo.', 'un beneficio exige motivo'
);
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1317'),
    'beca', 'porcentaje', 10, null, 'Beca', (select d from hoy))$$,
  'P0001', 'El alumno no tiene ese plan durante toda la vigencia del beneficio.', 'el beneficio corresponde a un plan del alumno'
);
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
    'beca', 'porcentaje', 10, null, 'Beca', (select d + 5 from hoy), (select d from hoy))$$,
  'P0001', 'La fecha de fin no puede ser anterior al inicio.', 'valida las fechas del beneficio'
);
insert into ids select 'beca_mateo', public.admin_registrar_beneficio(
  (select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
  'beca', 'porcentaje', 25, null, '  Beca  deportiva ', (select d from hoy), (select d + 90 from hoy));
select results_eq(
  $$select tipo, modalidad, porcentaje, importe_centavos, motivo, vigente_desde, vigente_hasta from public.beneficios
    where id = (select valor from ids where clave = 'beca_mateo')$$,
  $$select 'beca'::text, 'porcentaje'::text, 25::smallint, null::integer, 'Beca deportiva'::text, (select d from hoy), (select d + 90 from hoy)$$,
  'registra la beca con motivo y fechas'
);
insert into ids select 'acuerdo_mateo', public.admin_registrar_beneficio(
  (select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'm1012'),
  'acuerdo', 'precio', null, 4500, 'Acuerdo con la directiva', (select d from hoy));
select ok((select valor from ids where clave = 'acuerdo_mateo') is not null, 'admite un precio acordado que coincide con otra beca');
insert into ids select 'hermanos_tomas', public.admin_registrar_beneficio(
  (select valor from ids where clave = 'tomas'), (select valor from ids where clave = 'bus'),
  'hermanos', 'descuento', null, 500, 'Caso asistido de hermanos', (select d from hoy));
select ok((select valor from ids where clave = 'hermanos_tomas') is not null, 'registra un descuento de hermanos como caso asistido');
select throws_ok(
  $$select public.admin_finalizar_beneficio((select valor from ids where clave = 'beca_mateo'), (select d + 90 from hoy))$$,
  'P0001', 'La vigencia ya termina en esa fecha o antes.', 'no alarga ni repite el final'
);
select lives_ok(
  $$select public.admin_finalizar_beneficio((select valor from ids where clave = 'beca_mateo'), (select d + 30 from hoy))$$,
  'adelanta el final de la beca'
);
select lives_ok(
  $$select public.admin_anular_beneficio((select valor from ids where clave = 'acuerdo_mateo'), 'Acuerdo duplicado')$$,
  'anula el acuerdo con motivo'
);
select throws_ok(
  $$select public.admin_finalizar_beneficio((select valor from ids where clave = 'acuerdo_mateo'), (select d + 1 from hoy))$$,
  'P0001', 'Ese beneficio está anulado.', 'un beneficio anulado no cambia'
);
select results_eq(
  $$select id, vigente_hasta, motivo_anulacion from public.beneficios
    where matricula_id = 'f0000000-0000-4000-8000-000000000001' order by creado_en, tipo desc$$,
  $$values ((select valor from ids where clave = 'beca_mateo'), (select d + 30 from hoy), null::text),
    ((select valor from ids where clave = 'acuerdo_mateo'), null::date, 'Acuerdo duplicado'::text)$$,
  'beneficios finalizados y anulados se conservan'
);

-- Alumno archivado: sus acuerdos no cambian hasta restaurarlo.
select lives_ok($$select public.admin_archivar_alumno((select valor from ids where clave = 'lucia'), true)$$, 'archiva a Lucía');
select throws_ok(
  $$select public.admin_finalizar_beneficio((select valor from ids where clave = 'beca_lucia'), (select d + 1 from hoy))$$,
  'P0001', 'El alumno está archivado. Restáuralo antes de modificarlo.', 'la beca de un alumno archivado no cambia'
);
select throws_ok(
  $$select public.admin_asignar_plan((select valor from ids where clave = 'lucia'), (select valor from ids where clave = 'bus'), (select d from hoy))$$,
  'P0001', 'El alumno está archivado. Restáuralo antes de modificarlo.', 'un alumno archivado no recibe planes'
);
select lives_ok($$select public.admin_archivar_alumno((select valor from ids where clave = 'lucia'), false)$$, 'restaura a Lucía');

-- Cambiar de categoría no modifica plan ni beneficios de la matrícula.
create temporary table antes_categoria on commit drop as
select 'plan' as tipo, id, matricula_id, plan_id, vigente_desde, vigente_hasta, anulado_en from public.matricula_planes
where matricula_id = 'f0000000-0000-4000-8000-000000000001'
union all
select 'beneficio', id, matricula_id, plan_id, vigente_desde, vigente_hasta, anulado_en from public.beneficios
where matricula_id = 'f0000000-0000-4000-8000-000000000001';
select lives_ok(
  $$select public.admin_corregir_alumno((select valor from ids where clave = 'mateo'), 'Mateo', 'Andrade', (select valor from ids where clave = 'categoria_b'))$$,
  'Mateo cambia de categoría'
);
select set_eq(
  $$select 'plan' as tipo, id, matricula_id, plan_id, vigente_desde, vigente_hasta, anulado_en from public.matricula_planes
    where matricula_id = 'f0000000-0000-4000-8000-000000000001'
    union all
    select 'beneficio', id, matricula_id, plan_id, vigente_desde, vigente_hasta, anulado_en from public.beneficios
    where matricula_id = 'f0000000-0000-4000-8000-000000000001'$$,
  'select * from antes_categoria',
  'el cambio de categoría conserva planes y beneficios de la matrícula'
);
select ok((select count(*) from antes_categoria) >= 5, 'la comparación incluye planes y beneficios');

select results_eq(
  $$select accion from public.registro_cambios
    where alumno_id = (select valor from ids where clave = 'mateo') and entidad in ('matricula_plan', 'beneficio') order by id$$,
  $$values ('asignar_plan'::text), ('finalizar_plan'::text), ('asignar_plan'::text), ('anular_plan'::text), ('asignar_plan'::text),
    ('registrar_beneficio'::text), ('registrar_beneficio'::text), ('finalizar_beneficio'::text), ('anular_beneficio'::text)$$,
  'el historial del alumno recoge planes y beneficios en orden'
);
select results_eq(
  $$select detalle ->> 'motivo' from public.registro_cambios
    where entidad_id = (select valor from ids where clave = 'acuerdo_mateo') and accion = 'anular_beneficio'$$,
  $$values ('Acuerdo duplicado'::text)$$,
  'el registro guarda el motivo de la anulación'
);

-- Un beneficio se vincula a la asignación que cubre todos sus días.
insert into ids select 'periodo_original', public.admin_asignar_plan(
  (select valor from ids where clave = 'lucia'), (select valor from ids where clave = 'nuevo_plan'),
  (select d + 1 from hoy), (select d + 10 from hoy));
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'lucia'), (select valor from ids where clave = 'nuevo_plan'),
    'beca', 'porcentaje', 25, null, 'Empieza antes', (select d from hoy), (select d + 1 from hoy))$$,
  'P0001', 'El alumno no tiene ese plan durante toda la vigencia del beneficio.', 'rechaza un beneficio que empieza antes del plan');
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'lucia'), (select valor from ids where clave = 'nuevo_plan'),
    'beca', 'porcentaje', 25, null, 'Termina después', (select d + 10 from hoy), (select d + 11 from hoy))$$,
  'P0001', 'El alumno no tiene ese plan durante toda la vigencia del beneficio.', 'un día de coincidencia no basta');
select throws_ok(
  $$select public.admin_registrar_beneficio((select valor from ids where clave = 'lucia'), (select valor from ids where clave = 'nuevo_plan'),
    'beca', 'porcentaje', 25, null, 'Sin fin', (select d + 1 from hoy))$$,
  'P0001', 'El alumno no tiene ese plan durante toda la vigencia del beneficio.', 'un plan finito no cubre un beneficio abierto');
insert into ids select 'beca_original', public.admin_registrar_beneficio(
  (select valor from ids where clave = 'lucia'), (select valor from ids where clave = 'nuevo_plan'),
  'beca', 'porcentaje', 25, null, 'Beca por período', (select d + 1 from hoy), (select d + 10 from hoy));
select is((select asignacion_id from public.beneficios where id = (select valor from ids where clave = 'beca_original')),
  (select valor from ids where clave = 'periodo_original'), 'incluye el último día y conserva la asignación');
select throws_ok(
  $$select public.admin_finalizar_plan((select valor from ids where clave = 'periodo_original'), (select d + 5 from hoy))$$,
  'P0001', 'Finaliza o anula primero los beneficios que exceden el último día del plan.', 'finalizar el plan protege sus beneficios');
select throws_ok(
  $$select public.admin_anular_plan((select valor from ids where clave = 'periodo_original'), 'Corrección')$$,
  'P0001', 'Anula primero los beneficios asociados a este plan.', 'anular el plan protege sus beneficios');
select lives_ok(
  $$select public.admin_finalizar_beneficio((select valor from ids where clave = 'beca_original'), (select d + 5 from hoy))$$,
  'se puede acortar primero el beneficio');
select lives_ok(
  $$select public.admin_finalizar_plan((select valor from ids where clave = 'periodo_original'), (select d + 5 from hoy))$$,
  'el plan se puede finalizar en el mismo último día incluido');
insert into ids select 'periodo_renovado', public.admin_asignar_plan(
  (select valor from ids where clave = 'lucia'), (select valor from ids where clave = 'nuevo_plan'), (select d + 6 from hoy));
select is_empty(
  $$select 1 from public.beneficios where asignacion_id = (select valor from ids where clave = 'periodo_renovado')$$,
  'la renovación no hereda la beca');
select is(
  (select vigente_hasta from public.beneficios where id = (select valor from ids where clave = 'beca_original')),
  (select d + 5 from hoy), 'renovar conserva el historial del beneficio anterior');
select lives_ok(
  $$select public.admin_anular_beneficio((select valor from ids where clave = 'beca_original'), 'Corrección de la beca')$$,
  'se conserva el beneficio al anularlo por separado');
select lives_ok(
  $$select public.admin_anular_plan((select valor from ids where clave = 'periodo_original'), 'Corrección del plan')$$,
  'se puede anular el plan tras anular su beneficio');

-- ─── Reglas no confirmadas ────────────────────────────────────────────────
select throws_ok(
  $$select public.admin_guardar_regla_cobro('descuento_segundo_hermano', 150, null)$$,
  'P0001', 'El porcentaje debe estar entre 0 y 100.', 'valida el porcentaje de hermanos'
);
select throws_ok(
  $$select public.admin_guardar_regla_cobro('acumulacion_beneficios', 10, null)$$,
  'P0001', 'Elige si los beneficios se acumulan.', 'la acumulación no lleva porcentaje'
);
select throws_ok(
  $$select public.admin_guardar_regla_cobro('descuento_cuarto_hermano', 5, null)$$,
  'P0001', 'No existe esa regla.', 'solo existen las reglas previstas'
);
create temporary table beneficios_antes on commit drop as select count(*)::int as n from public.beneficios;
select lives_ok($$select public.admin_guardar_regla_cobro('descuento_segundo_hermano', 10, null)$$, 'anota un porcentaje de hermanos');
select lives_ok($$select public.admin_guardar_regla_cobro('acumulacion_beneficios', null, 'acumula')$$, 'anota la acumulación');
select is((select count(*)::int from public.beneficios), (select n from beneficios_antes), 'anotar reglas no crea beneficios');
select results_eq(
  $$select detalle #>> '{despues,porcentaje}' from public.registro_cambios
    where entidad = 'regla_cobro' and detalle ->> 'clave' = 'descuento_segundo_hermano'$$,
  $$values ('10'::text)$$,
  'el cambio de regla queda registrado'
);
reset role;

-- Tras todos los cambios, las familias siguen sin leer acuerdos.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty(
  'select 1 from public.matricula_planes union all select 1 from public.beneficios union all select 1 from public.tarifas',
  'Andrade sigue sin leer precios ni acuerdos'
);
select is_empty(
  $$select 1 from public.registro_cambios where entidad in ('tarifa', 'beneficio', 'matricula_plan', 'plan', 'regla_cobro')$$,
  'Andrade no lee el historial económico'
);
reset role;

select * from finish();
rollback;
