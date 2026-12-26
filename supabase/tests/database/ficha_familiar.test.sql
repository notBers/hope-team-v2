-- T018: resumen de la ficha familiar del alumno. Solo con vínculo vigente.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- Alumno de prueba sin matrícula, vinculado a Andrade solo en esta transacción.
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select '18000000-0000-4000-8000-0000000000a1', 'Inés', 'Andrade', id from public.categorias where nombre = 'Sub 10 femenino';
insert into public.familia_alumnos (familia_id, alumno_id)
values ('a0000000-0000-4000-8000-0000000000f1', '18000000-0000-4000-8000-0000000000a1');

-- Sesión ausente.
set local role anon;
select throws_ok(
  $$select * from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a1')$$,
  '42501', null, 'anon no consulta la ficha'
);
reset role;

-- Familia Andrade.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  $$select grupo, planes from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a1')$$,
  $$values ('Sub 12 masculino A'::text, array['Mensualidad Sub 10 a Sub 12']::text[])$$,
  'Andrade ve el grupo y el plan de Mateo'
);
select results_eq(
  $$select grupo from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a2')$$,
  $$values ('Sub 10 femenino A'::text)$$,
  'Andrade ve el grupo de Lucía'
);
select results_eq(
  $$select grupo, planes from public.familia_ficha_alumno('18000000-0000-4000-8000-0000000000a1')$$,
  $$values (null::text, '{}'::text[])$$,
  'un alumno sin matrícula devuelve grupo y planes vacíos'
);
select is_empty(
  $$select 1 from public.familia_ficha_alumno('b0000000-0000-4000-8000-0000000000a1')$$,
  'Andrade no obtiene la ficha del alumno de Benítez'
);
select is_empty(
  $$select 1 from public.familia_ficha_alumno('00000000-0000-4000-8000-000000000000')$$,
  'un alumno inexistente responde igual que uno ajeno'
);
select is_empty(
  $$select 1 from public.familia_ficha_alumno(null)$$,
  'sin identificador no hay ficha'
);
reset role;

-- Familia Benítez: no ve a los alumnos de Andrade.
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  $$select grupo, planes from public.familia_ficha_alumno('b0000000-0000-4000-8000-0000000000a1')$$,
  $$values ('Sub 14 masculino A'::text, array['Mensualidad Sub 13 a Sub 17', 'Bus']::text[])$$,
  'Benítez ve su alumno con dos planes'
);
select is_empty(
  $$select 1 from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a1')$$,
  'Benítez no obtiene la ficha de Mateo'
);
reset role;

-- Entrenador y administración no tienen ficha familiar.
set local role authenticated;
set local request.jwt.claims = '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty(
  $$select 1 from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a1')$$,
  'un entrenador no obtiene fichas familiares'
);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty(
  $$select 1 from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a1')$$,
  'la administración usa su propia ficha, no la familiar'
);
reset role;

-- Vínculo revocado.
update public.familia_alumnos set revocado_en = now()
where familia_id = 'a0000000-0000-4000-8000-0000000000f1' and alumno_id = 'a0000000-0000-4000-8000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty(
  $$select 1 from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a1')$$,
  'con el vínculo revocado no hay ficha'
);
reset role;

-- Vínculo con vigencia futura.
update public.familia_alumnos set revocado_en = null, vigente_desde = now() + interval '1 day'
where familia_id = 'a0000000-0000-4000-8000-0000000000f1' and alumno_id = 'a0000000-0000-4000-8000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty(
  $$select 1 from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a1')$$,
  'con el vínculo aún no vigente no hay ficha'
);
reset role;
update public.familia_alumnos set vigente_desde = now() - interval '1 day'
where familia_id = 'a0000000-0000-4000-8000-0000000000f1' and alumno_id = 'a0000000-0000-4000-8000-0000000000a1';

-- Membresía revocada del usuario.
update public.familia_miembros set revocado_en = now() where user_id = 'a0000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty(
  $$select 1 from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a2')$$,
  'sin membresía vigente no hay ficha'
);
reset role;
update public.familia_miembros set revocado_en = null where user_id = 'a0000000-0000-4000-8000-000000000001';

-- Alumno archivado.
update public.alumnos set archivado_en = now() where id = '18000000-0000-4000-8000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty(
  $$select 1 from public.familia_ficha_alumno('18000000-0000-4000-8000-0000000000a1')$$,
  'un alumno archivado no tiene ficha familiar'
);
select results_eq(
  $$select grupo from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a2')$$,
  $$values ('Sub 10 femenino A'::text)$$,
  'Lucía sigue visible tras restaurar la membresía'
);
reset role;

-- Cambio de grupo: se muestra solo el vigente.
update public.asignaciones_grupo set vigente_hasta = now() where matricula_id = 'f0000000-0000-4000-8000-000000000002' and vigente_hasta is null;
insert into public.asignaciones_grupo (matricula_id, grupo_id, vigente_desde)
values ('f0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000003', now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  $$select grupo from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a2')$$,
  $$values ('Sub 12 masculino B'::text)$$,
  'tras un cambio de grupo se muestra el actual'
);
select is(
  (select count(*)::int from public.familia_ficha_alumno('a0000000-0000-4000-8000-0000000000a2')),
  1, 'una sola fila por alumno'
);
reset role;

select * from finish();
rollback;
