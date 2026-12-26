-- Datos sintéticos solo para el entorno local de prueba (supabase start / db reset).
-- Las contraseñas son de prueba y no sirven fuera de este entorno.
-- Familia Andrade: dos alumnos. Familia Benítez: un alumno. Familia Carrera: sin alumnos.
-- Administración: una cuenta administrativa de prueba sin familia.
-- Entrenador Ruiz: responsable con acceso a su calendario, sin familia ni administración.
-- Entrenadora Vega: otra responsable con acceso, para comprobar que cada uno solo ve lo suyo.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, reauthentication_token, phone_change, phone_change_token
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('prueba-leones-2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', '', '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'familia.andrade@ejemplo.test'),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'familia.benitez@ejemplo.test'),
  ('c0000000-0000-4000-8000-000000000002'::uuid, 'familia.carrera@ejemplo.test'),
  ('d0000000-0000-4000-8000-000000000001'::uuid, 'administracion@ejemplo.test'),
  ('e1000000-0000-4000-8000-000000000001'::uuid, 'entrenador.ruiz@ejemplo.test'),
  ('e1000000-0000-4000-8000-000000000002'::uuid, 'entrenadora.vega@ejemplo.test')
) as u (id, email);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u
where u.email like '%@ejemplo.test';

insert into public.administradores (user_id) values ('d0000000-0000-4000-8000-000000000001');

insert into public.familias (id, nombre) values
  ('a0000000-0000-4000-8000-0000000000f1', 'Familia Andrade'),
  ('b0000000-0000-4000-8000-0000000000f1', 'Familia Benítez'),
  ('c0000000-0000-4000-8000-0000000000f1', 'Familia Carrera');

insert into public.familia_miembros (familia_id, user_id) values
  ('a0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-0000000000f1', 'b0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000002');

-- Las categorías iniciales y la sede Puembo las crea la migración de T003.
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select a.id, a.nombres, a.apellidos, c.id
from (values
  ('a0000000-0000-4000-8000-0000000000a1'::uuid, 'Mateo', 'Andrade', 'Sub 12 masculino'),
  ('a0000000-0000-4000-8000-0000000000a2'::uuid, 'Lucía', 'Andrade', 'Sub 10 femenino'),
  ('b0000000-0000-4000-8000-0000000000a1'::uuid, 'Tomás', 'Benítez', 'Sub 14 masculino')
) as a (id, nombres, apellidos, categoria)
join public.categorias c on c.nombre = a.categoria;

insert into public.familia_alumnos (familia_id, alumno_id) values
  ('a0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-0000000000a1'),
  ('a0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-0000000000a2'),
  ('b0000000-0000-4000-8000-0000000000f1', 'b0000000-0000-4000-8000-0000000000a1');

-- Grupos de ejemplo en Puembo. Los nombres son ficticios; los horarios no están confirmados.
insert into public.grupos (id, sede_id, categoria_id, nombre)
select g.id, s.id, c.id, g.nombre
from (values
  ('e0000000-0000-4000-8000-000000000001'::uuid, 'Sub 10 femenino A', 'Sub 10 femenino'),
  ('e0000000-0000-4000-8000-000000000002'::uuid, 'Sub 12 masculino A', 'Sub 12 masculino'),
  ('e0000000-0000-4000-8000-000000000003'::uuid, 'Sub 12 masculino B', 'Sub 12 masculino'),
  ('e0000000-0000-4000-8000-000000000004'::uuid, 'Sub 14 masculino A', 'Sub 14 masculino')
) as g (id, nombre, categoria)
join public.categorias c on c.nombre = g.categoria
cross join public.sedes s
where s.nombre = 'Puembo';

-- Matrículas abiertas en Puembo con su grupo principal.
insert into public.matriculas (id, alumno_id, sede_id)
select m.id, m.alumno_id, s.id
from (values
  ('f0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-0000000000a1'::uuid),
  ('f0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-0000000000a2'::uuid),
  ('f0000000-0000-4000-8000-000000000003'::uuid, 'b0000000-0000-4000-8000-0000000000a1'::uuid)
) as m (id, alumno_id)
cross join public.sedes s
where s.nombre = 'Puembo';

insert into public.asignaciones_grupo (matricula_id, grupo_id) values
  ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002'),
  ('f0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000004');

-- Planes de ejemplo de los alumnos sintéticos (la migración de T005 crea los
-- planes y tarifas iniciales). Lucía tiene una beca ficticia del 50 %.
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select x.id, x.matricula_id, p.id, (now() at time zone 'America/Guayaquil')::date
from (values
  ('f1000000-0000-4000-8000-000000000001'::uuid, 'f0000000-0000-4000-8000-000000000001'::uuid, 'Mensualidad Sub 10 a Sub 12'),
  ('f1000000-0000-4000-8000-000000000002'::uuid, 'f0000000-0000-4000-8000-000000000002'::uuid, 'Mensualidad Sub 10 a Sub 12'),
  ('f1000000-0000-4000-8000-000000000003'::uuid, 'f0000000-0000-4000-8000-000000000003'::uuid, 'Mensualidad Sub 13 a Sub 17'),
  ('f1000000-0000-4000-8000-000000000004'::uuid, 'f0000000-0000-4000-8000-000000000003'::uuid, 'Bus')
) as x (id, matricula_id, plan)
join public.planes p on p.nombre = x.plan;

insert into public.beneficios (id, asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, motivo, vigente_desde)
select 'f2000000-0000-4000-8000-000000000001', mp.id, mp.matricula_id, mp.plan_id,
  'beca', 'porcentaje', 50, 'Beca deportiva de ejemplo', mp.vigente_desde
from public.matricula_planes mp where mp.id = 'f1000000-0000-4000-8000-000000000002';

-- Calendario (T008): canchas y responsables ficticios. Los nombres no son del club.
insert into public.canchas (id, sede_id, nombre)
select c.id, s.id, c.nombre
from (values
  ('e2000000-0000-4000-8000-000000000001'::uuid, 'Cancha 1'),
  ('e2000000-0000-4000-8000-000000000002'::uuid, 'Cancha 2')
) as c (id, nombre)
cross join public.sedes s
where s.nombre = 'Puembo';

insert into public.entrenadores (id, nombre, user_id) values
  ('e3000000-0000-4000-8000-000000000001', 'Diego Ruiz', 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000002', 'Paola Salazar', null),
  ('e3000000-0000-4000-8000-000000000003', 'Andrea Vega', 'e1000000-0000-4000-8000-000000000002');

-- Caja y banco (T011): cuentas ficticias. El club dará de alta las suyas.
insert into public.cuentas_financieras (id, nombre, tipo) values
  ('e4000000-0000-4000-8000-000000000001', 'Caja de oficina', 'caja'),
  ('e4000000-0000-4000-8000-000000000002', 'Banco del club', 'banco');
