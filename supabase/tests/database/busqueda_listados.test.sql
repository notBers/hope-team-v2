-- T016: búsqueda de alumnos y familias sin tildes ni mayúsculas, sin ampliar el acceso.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- Normalización.
select is(privado.texto_busqueda('  ÁNGELA   Núñez  Güemes '), 'angela nunez guemes', 'quita tildes, diéresis y mayúsculas y compacta espacios');
select is(privado.texto_busqueda('Peña Ibáñez'), 'pena ibanez', 'la eñe se busca como ene');
select is(privado.texto_busqueda('O''Connor-Ruiz'), 'o''connor-ruiz', 'conserva apóstrofos y guiones');

-- Columnas derivadas.
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select 'f1600000-0000-4000-8000-000000000001', 'María José', 'Cárdenas Núñez', id from public.categorias order by orden limit 1;
insert into public.familias (id, nombre) values ('f1600000-0000-4000-8000-0000000000f1', 'Familia CÁRDENAS Peña');

select is((select busqueda from public.alumnos where id = 'f1600000-0000-4000-8000-000000000001'), 'maria jose cardenas nunez', 'el alumno se busca por nombres y apellidos');
select is((select busqueda from public.familias where id = 'f1600000-0000-4000-8000-0000000000f1'), 'familia cardenas pena', 'la familia se busca por su nombre visible');
update public.alumnos set apellidos = 'Cárdenas Ávila' where id = 'f1600000-0000-4000-8000-000000000001';
select is((select busqueda from public.alumnos where id = 'f1600000-0000-4000-8000-000000000001'), 'maria jose cardenas avila', 'corregir el nombre actualiza la búsqueda');
select throws_ok(
  $$update public.alumnos set busqueda = 'otro' where id = 'f1600000-0000-4000-8000-000000000001'$$,
  '428C9', null, 'la columna de búsqueda no se escribe a mano'
);

-- Sin sesión no hay acceso a la función ni a las tablas.
set local role anon;
select throws_ok($$select privado.texto_busqueda('x')$$, '42501', null, 'anon no puede usar la normalización');
select throws_ok($$select 1 from public.alumnos where busqueda like '%a%'$$, '42501', null, 'anon no busca alumnos');
reset role;

-- Administración: encuentra por cualquier palabra, sin tildes ni mayúsculas.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  $$select id from public.alumnos where busqueda like '%cardenas%' and busqueda like '%maria%'$$,
  $$values ('f1600000-0000-4000-8000-000000000001'::uuid)$$,
  'administración encuentra a la alumna escribiendo sin tildes'
);
select results_eq(
  $$select id from public.familias where busqueda like '%cardenas%'$$,
  $$values ('f1600000-0000-4000-8000-0000000000f1'::uuid)$$,
  'administración encuentra la familia escribiendo sin tildes'
);
reset role;

-- Familia Andrade: la búsqueda solo recorre lo que ya ve.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty($$select 1 from public.alumnos where busqueda like '%cardenas%'$$, 'Andrade no encuentra alumnos ajenos buscando');
select is_empty($$select 1 from public.alumnos where busqueda like '%tomas%'$$, 'Andrade no encuentra al alumno de Benítez');
select is_empty($$select 1 from public.familias where busqueda like '%benitez%'$$, 'Andrade no encuentra otras familias');
select is((select count(*)::int from public.alumnos where busqueda like '%andrade%'), 2, 'Andrade encuentra solo a sus dos alumnos');
select is_empty(
  $$select 1 from public.documento_versiones v join public.documentos d on d.id = v.documento_id join public.alumnos a on a.id = d.alumno_id where a.busqueda like '%tomas%'$$,
  'Andrade no encuentra documentos ajenos por alumno'
);
reset role;

-- Entrenador Ruiz: sigue sin leer alumnos, familias ni documentos directamente.
set local role authenticated;
set local request.jwt.claims = '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty($$select 1 from public.alumnos where busqueda like '%%'$$, 'el entrenador no busca alumnos');
select is_empty($$select 1 from public.familias where busqueda like '%%'$$, 'el entrenador no busca familias');
select is_empty($$select 1 from public.documento_versiones$$, 'el entrenador no lee documentos');
reset role;

-- Cuenta sin vínculo.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty($$select 1 from public.alumnos where busqueda like '%%'$$, 'una cuenta sin vínculo no busca alumnos');
reset role;

select * from finish();
rollback;
