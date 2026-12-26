-- T003: permisos y reglas de la administración de academia.
begin;
create extension if not exists pgtap with schema extensions;
select plan(57);

-- Identificadores de supabase/seed.sql.
create temporary table ids (clave text primary key, valor uuid) on commit drop;
insert into ids values
  ('admin', 'd0000000-0000-4000-8000-000000000001'),
  ('andrade', 'a0000000-0000-4000-8000-000000000001'),
  ('benitez', 'b0000000-0000-4000-8000-000000000001'),
  ('carrera', 'c0000000-0000-4000-8000-000000000002'),
  ('fam_benitez', 'b0000000-0000-4000-8000-0000000000f1'),
  ('fam_carrera', 'c0000000-0000-4000-8000-0000000000f1'),
  ('mateo', 'a0000000-0000-4000-8000-0000000000a1'),
  ('juvenil_b', 'e0000000-0000-4000-8000-000000000003');
insert into ids select 'sub12m', id from public.categorias where nombre = 'Prueba Juvenil';
insert into ids select 'sub14m', id from public.categorias where nombre = 'Prueba Elite';
grant select on ids to anon, authenticated;

-- Totales vistos sin RLS, para que la prueba no dependa de datos creados por otros recorridos.
create temporary table totales on commit drop as
select (select count(*)::int from public.categorias) as categorias,
       (select count(*)::int from public.alumnos) as alumnos,
       (select count(*)::int from public.familias) as familias;
grant select on totales to authenticated;

-- Estructura inicial.
select is(
  (select count(*)::int from public.categorias where nombre in ('Selección A', 'Selección B', 'Selección C')),
  3, 'la migración crea las tres categorías documentadas'
);
select hasnt_table('public', 'grupos', 'no hay subgrupos');
select hasnt_table('public', 'sedes', 'no hay sedes');
select col_not_null('public', 'alumnos', 'categoria_id', 'el alumno referencia una categoría');
select col_not_null('public', 'alumnos', 'matricula', 'todo alumno tiene matrícula HOPE');

-- Sesión ausente: sin lecturas ni funciones administrativas.
set local role anon;
select throws_ok('select * from public.categorias', '42501', null, 'anon no lee categorías');
select throws_ok('select * from public.entrenador_categorias', '42501', null, 'anon no lee las categorías de entrenador');
select throws_ok('select * from public.matriculas', '42501', null, 'anon no lee matrículas');
select throws_ok('select * from public.registro_cambios', '42501', null, 'anon no lee el registro');
select throws_ok(
  $$select public.admin_crear_alumno('A', 'B', (select valor from ids where clave = 'sub12m'))$$,
  '42501', null, 'anon no ejecuta funciones administrativas'
);
select throws_ok('select public.es_administrador()', '42501', null, 'anon no consulta el rol');
reset role;

-- Familia Andrade: sin permisos administrativos en la base.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.es_administrador(), false, 'una familia no es administradora');
select is((select count(*)::int from public.categorias), (select categorias from totales), 'una familia lee el catálogo de categorías');
select is_empty('select 1 from public.entrenador_categorias', 'una familia no ve las categorías de entrenador');
select is_empty('select 1 from public.matriculas', 'una familia no ve matrículas');
select is_empty('select 1 from public.entrenadores', 'una familia no ve entrenadores');
select is_empty('select 1 from public.registro_cambios', 'una familia no ve el registro');
select is_empty('select 1 from public.administradores', 'una familia no ve administradores');
select results_eq('select nombre from public.familias', $$values ('Familia Andrade'::text)$$, 'una familia sigue viendo solo su ficha');
select results_eq(
  'select a.nombres, c.nombre from public.alumnos a join public.categorias c on c.id = a.categoria_id order by a.nombres',
  $$values ('Lucía'::text, 'Prueba Infantil'::text), ('Mateo'::text, 'Prueba Juvenil'::text)$$,
  'la familia lee la categoría de sus alumnos'
);
select throws_ok(
  $$select public.admin_crear_alumno('Intruso', 'Andrade', (select valor from ids where clave = 'sub12m'))$$,
  '42501', null, 'una familia no puede crear alumnos'
);
select throws_ok(
  $$select public.admin_corregir_alumno((select valor from ids where clave = 'mateo'), 'X', 'Y', (select valor from ids where clave = 'sub12m'))$$,
  '42501', null, 'una familia no puede corregir a su propio alumno'
);
select throws_ok(
  $$select public.admin_vincular_familia((select valor from ids where clave = 'mateo'), (select valor from ids where clave = 'fam_benitez'))$$,
  '42501', null, 'una familia no puede crear vínculos'
);
select throws_ok(
  $$select public.admin_cambiar_estado_alumno((select valor from ids where clave = 'mateo'), 'baja', 'x')$$,
  '42501', null, 'una familia no puede cambiar el estado de un alumno'
);
select throws_ok(
  $$select public.admin_archivar_alumno((select valor from ids where clave = 'mateo'), true)$$,
  '42501', null, 'una familia no puede archivar'
);
select throws_ok(
  $$select public.admin_guardar_categoria(null, 'Sub 9', 5)$$,
  '42501', null, 'una familia no puede crear categorías'
);
select throws_ok(
  $$select public.admin_categorias_entrenador('e3000000-0000-4000-8000-000000000001', array[(select valor from ids where clave = 'sub12m')])$$,
  '42501', null, 'una familia no asigna categorías a un entrenador'
);
select throws_ok(
  $$insert into public.categorias (nombre) values ('Directa')$$,
  '42501', null, 'una familia no escribe tablas directamente'
);
select throws_ok(
  $$insert into public.administradores (user_id) values ('a0000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'una familia no puede concederse administración'
);
reset role;

-- Administración: alta completa con vínculo familiar y grupo.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.es_administrador(), true, 'la cuenta administrativa es administradora');
select is((select count(*)::int from public.alumnos), (select alumnos from totales), 'la administración ve a todos los alumnos');
select is((select count(*)::int from public.familias), (select familias from totales), 'la administración ve todas las familias');
select throws_ok(
  $$insert into public.alumnos (nombres, apellidos, categoria_id) values ('Directo', 'X', (select valor from ids where clave = 'sub12m'))$$,
  '42501', null, 'la administración tampoco escribe tablas directamente'
);
select throws_ok(
  $$select public.admin_crear_alumno('  ', 'Carrera', (select valor from ids where clave = 'sub12m'))$$,
  'P0001', 'Escribe los nombres.', 'valida los nombres'
);

create temporary table nuevo on commit drop as
select public.admin_crear_alumno(
  '  Emilia ', 'Carrera',
  (select valor from ids where clave = 'sub12m'),
  (select valor from ids where clave = 'fam_carrera')
) as id;
select results_eq(
  'select nombres, apellidos from public.alumnos where id = (select id from nuevo)',
  $$values ('Emilia'::text, 'Carrera'::text)$$,
  'el alta guarda los datos limpios'
);
select results_eq(
  $$select a.categoria_id, a.matricula ~ '^HOPE-[0-9]{4}$', (select count(*)::int from public.matriculas m where m.alumno_id = a.id and m.fecha_baja is null)
    from public.alumnos a where a.id = (select id from nuevo)$$,
  $$values ((select valor from ids where clave = 'sub12m'), true, 1)$$,
  'el alta deja categoría, matrícula HOPE y una matrícula abierta'
);
reset role;

-- La familia vinculada ve al alumno nuevo; la otra no.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select results_eq('select nombres from public.alumnos where id = (select id from nuevo)', $$values ('Emilia'::text)$$, 'Carrera ve a su alumna nueva');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty('select 1 from public.alumnos where id = (select id from nuevo)', 'Benítez no ve a la alumna nueva');
reset role;

-- Corrección, cambio de grupo y archivo/restauración conservan el identificador y el historial.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $$select public.admin_corregir_alumno((select id from nuevo), 'Emilia Sofía', 'Carrera', (select valor from ids where clave = 'sub14m'))$$,
  'la administración corrige los datos'
);
select lives_ok(
  $$select public.admin_corregir_alumno((select id from nuevo), 'Emilia Sofía', 'Carrera', (select valor from ids where clave = 'sub14m'))$$,
  'guardar sin cambios no falla'
);
select lives_ok(
  $$select public.admin_corregir_alumno((select id from nuevo), 'Emilia Sofía', 'Carrera', (select valor from ids where clave = 'juvenil_b'))$$,
  'la administración mueve al alumno de categoría'
);
select results_eq(
  $$select detalle #>> '{antes,categoria_id}', detalle #>> '{despues,categoria_id}' from public.registro_cambios
    where alumno_id = (select id from nuevo) and accion = 'corregir' order by id desc limit 1$$,
  $$select (select valor from ids where clave = 'sub14m')::text, (select valor from ids where clave = 'juvenil_b')::text$$,
  'el cambio de categoría conserva la anterior en el historial'
);
select is(
  (select count(*)::int from public.matriculas where alumno_id = (select id from nuevo)), 1,
  'el cambio de categoría mantiene una sola matrícula'
);
select throws_ok(
  $$select public.admin_archivar_categoria((select valor from ids where clave = 'juvenil_b'), true)$$,
  'P0001', 'Mueve primero a los alumnos activos de esta categoría.', 'no archiva una categoría con alumnos'
);
select lives_ok($$select public.admin_archivar_alumno((select id from nuevo), true)$$, 'la administración archiva');
select throws_ok(
  $$select public.admin_corregir_alumno((select id from nuevo), 'Otra', 'Carrera', (select valor from ids where clave = 'sub14m'))$$,
  'P0001', 'El alumno está archivado. Restáuralo antes de modificarlo.', 'un alumno archivado no se modifica'
);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is_empty('select 1 from public.alumnos where id = (select id from nuevo)', 'la familia deja de ver al alumno archivado');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$select public.admin_archivar_alumno((select id from nuevo), false)$$, 'la administración restaura');
select results_eq(
  $$select accion from public.registro_cambios where alumno_id = (select id from nuevo) order by id$$,
  $$values ('crear'::text), ('vincular_familia'::text), ('corregir'::text), ('corregir'::text), ('archivar'::text), ('restaurar'::text)$$,
  'cada cambio queda registrado en orden'
);

-- Categorías editables.
select lives_ok($$select public.admin_guardar_categoria(null, 'Sub 9 mixto', 5)$$, 'crea una categoría');
select lives_ok(
  $$select public.admin_guardar_categoria((select id from public.categorias where nombre = 'Sub 9 mixto'), 'Sub 9 mixto', 99)$$,
  'cambia solo el orden de una categoría'
);
select results_eq(
  $$select detalle #>> '{antes,orden}', detalle #>> '{despues,orden}' from public.registro_cambios
    where entidad = 'categoria' and accion = 'corregir' order by id desc limit 1$$,
  $$values ('5'::text, '99'::text)$$,
  'el registro guarda el orden anterior y el nuevo'
);
select lives_ok(
  $$select public.admin_guardar_categoria((select valor from ids where clave = 'sub14m'), 'Sub 14 varones', 50)$$,
  'renombra una categoría'
);
select throws_ok(
  $$select public.admin_guardar_categoria(null, 'sub 9 MIXTO', 6)$$,
  'P0001', 'Ya existe una categoría con ese nombre.', 'evita categorías duplicadas'
);
select lives_ok(
  $$select public.admin_guardar_categoria((select valor from ids where clave = 'juvenil_b'), 'Prueba Juvenil Martes', 102, 'Entrena martes')$$,
  'renombra una categoría sin cambiar su identificador'
);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select results_eq('select nombres from public.alumnos where id = (select id from nuevo)', $$values ('Emilia Sofía'::text)$$, 'tras restaurar, la familia vuelve a verla con los datos corregidos');
reset role;

select results_eq(
  $$select c.nombre from public.alumnos a join public.categorias c on c.id = a.categoria_id where a.id = 'b0000000-0000-4000-8000-0000000000a1'$$,
  $$values ('Sub 14 varones'::text)$$,
  'renombrar una categoría alcanza a sus alumnos'
);

select * from finish();
rollback;
