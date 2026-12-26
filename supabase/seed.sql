-- Datos sintéticos SOLO para la base local de prueba (scripts/pila-local/pila.sh reset).
-- Todas las cuentas usan la contraseña prueba-hope-2026; no sirve fuera de este entorno.
--
-- Cuentas de familia: Andrade (dos alumnos), Benítez (un alumno), Carrera (sin alumnos).
-- Administración: equipo (solo área equipo), Ursu (solo área comercial), general sin áreas
-- y general con las dos áreas.
-- Personal: entrenadores Ruiz y Vega; un mecánico que cotiza y otro que solo diagnostica.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, reauthentication_token, phone_change, phone_change_token
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('prueba-hope-2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', '', '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'familia.andrade@ejemplo.test'),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'familia.benitez@ejemplo.test'),
  ('c0000000-0000-4000-8000-000000000002'::uuid, 'familia.carrera@ejemplo.test'),
  ('d0000000-0000-4000-8000-000000000001'::uuid, 'administracion@ejemplo.test'),
  ('d0000000-0000-4000-8000-000000000002'::uuid, 'ursu.comercial@ejemplo.test'),
  ('d0000000-0000-4000-8000-000000000003'::uuid, 'general.sin.areas@ejemplo.test'),
  ('d0000000-0000-4000-8000-000000000004'::uuid, 'general.ambas@ejemplo.test'),
  ('e1000000-0000-4000-8000-000000000001'::uuid, 'entrenador.ruiz@ejemplo.test'),
  ('e1000000-0000-4000-8000-000000000002'::uuid, 'entrenadora.vega@ejemplo.test'),
  ('e6000000-0000-4000-8000-000000000001'::uuid, 'mecanico.cotiza@ejemplo.test'),
  ('e6000000-0000-4000-8000-000000000002'::uuid, 'mecanico.diagnostica@ejemplo.test')
) as u (id, email);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u
where u.email like '%@ejemplo.test';

insert into public.administradores (user_id, nombre, general) values
  ('d0000000-0000-4000-8000-000000000001', 'Administración del equipo', false),
  ('d0000000-0000-4000-8000-000000000002', 'Ursu de prueba', false),
  ('d0000000-0000-4000-8000-000000000003', 'General sin áreas', true),
  ('d0000000-0000-4000-8000-000000000004', 'General con ambas áreas', true);
insert into public.administrador_areas (user_id, area_id, nivel) values
  ('d0000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-000000000001', 'gestion'),
  ('d0000000-0000-4000-8000-000000000002', '0a000000-0000-4000-8000-000000000002', 'gestion'),
  ('d0000000-0000-4000-8000-000000000004', '0a000000-0000-4000-8000-000000000001', 'gestion'),
  ('d0000000-0000-4000-8000-000000000004', '0a000000-0000-4000-8000-000000000002', 'gestion');

insert into public.familias (id, nombre) values
  ('a0000000-0000-4000-8000-0000000000f1', 'Familia Andrade'),
  ('b0000000-0000-4000-8000-0000000000f1', 'Familia Benítez'),
  ('c0000000-0000-4000-8000-0000000000f1', 'Familia Carrera');

insert into public.familia_miembros (familia_id, user_id) values
  ('a0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-0000000000f1', 'b0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000002');

-- Categorías propias de las pruebas, además de las de la migración.
insert into public.categorias (id, nombre, orden) values
  ('e0000000-0000-4000-8000-000000000001', 'Prueba Infantil', 100),
  ('e0000000-0000-4000-8000-000000000002', 'Prueba Juvenil', 101),
  ('e0000000-0000-4000-8000-000000000003', 'Prueba Juvenil B', 102),
  ('e0000000-0000-4000-8000-000000000004', 'Prueba Elite', 103);

insert into public.alumnos (id, nombres, apellidos, categoria_id) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Mateo', 'Andrade', 'e0000000-0000-4000-8000-000000000002'),
  ('a0000000-0000-4000-8000-0000000000a2', 'Lucía', 'Andrade', 'e0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-0000000000a1', 'Tomás', 'Benítez', 'e0000000-0000-4000-8000-000000000004');

insert into public.familia_alumnos (familia_id, alumno_id) values
  ('a0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-0000000000a1'),
  ('a0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-0000000000a2'),
  ('b0000000-0000-4000-8000-0000000000f1', 'b0000000-0000-4000-8000-0000000000a1');

insert into public.matriculas (id, alumno_id) values
  ('f0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000a1'),
  ('f0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-0000000000a2'),
  ('f0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-0000000000a1');

-- Planes del equipo (precios en centavos de peso).
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values
  ('f3000000-0000-4000-8000-000000000001', 'Mensualidad Infantil y Juvenil', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001'),
  ('f3000000-0000-4000-8000-000000000002', 'Mensualidad Elite', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001'),
  ('f3000000-0000-4000-8000-000000000003', 'Transporte', 'servicio', 'sin_confirmar', '0a000000-0000-4000-8000-000000000001');
insert into public.tarifas (plan_id, importe_centavos, vigente_desde)
select x.plan_id::uuid, x.importe, (now() at time zone 'America/Mexico_City')::date
from (values
  ('f3000000-0000-4000-8000-000000000001', 6000),
  ('f3000000-0000-4000-8000-000000000002', 9000),
  ('f3000000-0000-4000-8000-000000000003', 2000)
) as x (plan_id, importe);

insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select x.id::uuid, x.matricula_id::uuid, x.plan_id::uuid, (now() at time zone 'America/Mexico_City')::date
from (values
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001'),
  ('f1000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000002', 'f3000000-0000-4000-8000-000000000001'),
  ('f1000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000003', 'f3000000-0000-4000-8000-000000000002'),
  ('f1000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000003', 'f3000000-0000-4000-8000-000000000003')
) as x (id, matricula_id, plan_id);

-- Lucía tiene una beca ficticia del 50 %.
insert into public.beneficios (id, asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, motivo, vigente_desde)
select 'f2000000-0000-4000-8000-000000000001', mp.id, mp.matricula_id, mp.plan_id,
  'beca', 'porcentaje', 50, 'Beca deportiva de ejemplo', mp.vigente_desde
from public.matricula_planes mp where mp.id = 'f1000000-0000-4000-8000-000000000002';

insert into public.ubicaciones (id, nombre) values
  ('e2000000-0000-4000-8000-000000000001', 'Pista de prueba 1'),
  ('e2000000-0000-4000-8000-000000000002', 'Pista de prueba 2');

insert into public.entrenadores (id, nombre, user_id) values
  ('e3000000-0000-4000-8000-000000000001', 'Diego Ruiz', 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000002', 'Paola Salazar', null),
  ('e3000000-0000-4000-8000-000000000003', 'Andrea Vega', 'e1000000-0000-4000-8000-000000000002');
insert into public.entrenador_categorias (entrenador_id, categoria_id) values
  ('e3000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002'),
  ('e3000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000004');

insert into public.mecanicos (id, nombre, user_id, puede_cotizar) values
  ('e5000000-0000-4000-8000-000000000001', 'Mecánico que cotiza', 'e6000000-0000-4000-8000-000000000001', true),
  ('e5000000-0000-4000-8000-000000000002', 'Mecánico que diagnostica', 'e6000000-0000-4000-8000-000000000002', false);

-- Caja y banco ficticios de cada área.
insert into public.cuentas_financieras (id, nombre, tipo, area_id) values
  ('e4000000-0000-4000-8000-000000000001', 'Caja de oficina', 'caja', '0a000000-0000-4000-8000-000000000001'),
  ('e4000000-0000-4000-8000-000000000002', 'Banco del equipo', 'banco', '0a000000-0000-4000-8000-000000000001'),
  ('e4000000-0000-4000-8000-000000000003', 'Caja de la tienda', 'caja', '0a000000-0000-4000-8000-000000000002'),
  ('e4000000-0000-4000-8000-000000000004', 'Banco de la tienda', 'banco', '0a000000-0000-4000-8000-000000000002');
