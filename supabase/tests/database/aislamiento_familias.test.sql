-- T002: aislamiento entre familias con RLS sobre la base local de prueba.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Sesión ausente: sin privilegios sobre las tablas.
set local role anon;
select throws_ok('select * from public.alumnos', '42501', null, 'anon no puede leer alumnos');
select throws_ok('select * from public.familias', '42501', null, 'anon no puede leer familias');
select throws_ok('select * from public.familia_alumnos', '42501', null, 'anon no puede leer vínculos');
select throws_ok('select privado.familias_vigentes_del_usuario()', '42501', null, 'anon no puede usar la función de familias vigentes');
reset role;

-- Familia Andrade.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  'select nombres from public.alumnos order by nombres',
  $$values ('Lucía'::text), ('Mateo'::text)$$,
  'Andrade ve solo a sus dos alumnos'
);
select is_empty(
  $$select 1 from public.alumnos where id = 'b0000000-0000-4000-8000-0000000000a1'$$,
  'Andrade no obtiene el alumno de Benítez por id'
);
select results_eq('select nombre from public.familias', $$values ('Familia Andrade'::text)$$, 'Andrade ve solo su familia');
select is((select count(*)::int from public.familia_alumnos), 2, 'Andrade ve solo sus dos vínculos');
select is((select count(*)::int from public.familia_miembros), 1, 'Andrade ve solo su membresía');
select throws_ok(
  $$insert into public.familia_alumnos (familia_id, alumno_id) values ('a0000000-0000-4000-8000-0000000000f1', 'b0000000-0000-4000-8000-0000000000a1')$$,
  '42501', null, 'Andrade no puede vincularse a un alumno ajeno'
);
select throws_ok(
  $$insert into public.familia_miembros (familia_id, user_id) values ('b0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'Andrade no puede unirse a otra familia'
);
select throws_ok(
  $$update public.alumnos set nombres = 'X' where id = 'a0000000-0000-4000-8000-0000000000a1'$$,
  '42501', null, 'Andrade no puede modificar alumnos'
);
reset role;

-- Familia Benítez.
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq('select nombres from public.alumnos', $$values ('Tomás'::text)$$, 'Benítez ve solo a su alumno');
select is_empty(
  $$select 1 from public.alumnos where id in ('a0000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-0000000000a2')$$,
  'Benítez no obtiene alumnos de Andrade por id'
);
select results_eq('select nombre from public.familias', $$values ('Familia Benítez'::text)$$, 'Benítez ve solo su familia');
reset role;

-- Usuario autenticado sin familia: no ve nada.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty('select 1 from public.alumnos', 'una cuenta sin vínculo no ve alumnos');
reset role;

-- Revocar el vínculo familia-alumno corta el acceso y conserva el registro.
update public.familia_alumnos set revocado_en = now()
where alumno_id = 'a0000000-0000-4000-8000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq('select nombres from public.alumnos', $$values ('Mateo'::text)$$, 'vínculo de alumno revocado deja de mostrarse');
reset role;
select is(
  (select count(*)::int from public.familia_alumnos where alumno_id = 'a0000000-0000-4000-8000-0000000000a2'),
  1, 'el vínculo revocado se conserva en el historial'
);

-- Revocar la membresía del representante corta todo el acceso de la familia.
update public.familia_miembros set revocado_en = now()
where user_id = 'b0000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty('select 1 from public.alumnos', 'representante revocado no ve alumnos');
select is_empty('select 1 from public.familias', 'representante revocado no ve la familia');
reset role;

-- Vigencia: un vínculo futuro no da acceso antes de su fecha de inicio.
update public.familia_miembros set revocado_en = null, vigente_desde = now() + interval '1 day'
where user_id = 'b0000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty('select 1 from public.alumnos', 'membresía futura no muestra alumnos');
select is_empty('select 1 from public.familias', 'membresía futura no muestra la familia');
select is_empty('select 1 from public.familia_miembros', 'membresía futura no se muestra');
reset role;

update public.familia_alumnos set revocado_en = null, vigente_desde = now() + interval '1 day'
where alumno_id = 'a0000000-0000-4000-8000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq('select nombres from public.alumnos', $$values ('Mateo'::text)$$, 'vínculo de alumno futuro no lo muestra');
select is((select count(*)::int from public.familia_alumnos), 1, 'vínculo de alumno futuro no se muestra');
reset role;

-- Una revocación programada mantiene el acceso hasta su fecha.
update public.familia_alumnos set vigente_desde = now() - interval '1 day', revocado_en = now() + interval '1 day'
where alumno_id = 'a0000000-0000-4000-8000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq('select nombres from public.alumnos order by nombres', $$values ('Lucía'::text), ('Mateo'::text)$$, 'revocación programada mantiene el acceso hasta su fecha');
reset role;

-- Archivar la familia corta el acceso a la familia, sus vínculos y sus alumnos.
update public.familias set archivado_en = now() where id = 'a0000000-0000-4000-8000-0000000000f1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty('select 1 from public.alumnos', 'familia archivada no ve alumnos');
select is_empty('select 1 from public.familia_alumnos', 'familia archivada no ve vínculos');
select is_empty('select 1 from public.familias', 'familia archivada no ve su ficha');
reset role;

select * from finish();
rollback;
