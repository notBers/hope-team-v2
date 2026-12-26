-- T022 (segunda entrega, D032): historiales de lectura de la cuenta familiar y
-- de la ficha del alumno con cursor. Reutiliza los datos ficticios de T020:
-- 1.200 cargos, 1.080 pagos validados, correcciones de aplicaciones y un
-- alumno compartido por dos familias. Todo se deshace al final.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
grant execute on function pg_temp.como(text) to authenticated, anon;

-- Ids de todas las filas que se obtienen pulsando «Cargar más» hasta el final.
create function pg_temp.recorrer_cargos(p_alumno uuid, p_abiertos boolean, p_anio integer, p_extra integer) returns uuid[] language plpgsql as $$
declare
  v jsonb;
  v_ultima jsonb;
begin
  v := public.historial_cargos(p_alumno, p_abiertos, p_anio, null, null, p_extra);
  while (v ->> 'mas')::boolean and not (v ->> 'tope')::boolean loop
    v_ultima := v -> 'filas' -> -1;
    v := public.historial_cargos(p_alumno, p_abiertos, p_anio, (v_ultima ->> 'periodo_desde')::date, (v_ultima ->> 'id')::uuid, p_extra);
  end loop;
  return array(select (f ->> 'id')::uuid from jsonb_array_elements(v -> 'filas') f);
end;
$$;
create function pg_temp.recorrer_pagos(p_familia uuid, p_anio integer, p_extra integer) returns uuid[] language plpgsql as $$
declare
  v jsonb;
  v_ultima jsonb;
begin
  v := public.historial_pagos_cuenta(p_familia, p_anio, null, null, p_extra);
  while (v ->> 'mas')::boolean and not (v ->> 'tope')::boolean loop
    v_ultima := v -> 'filas' -> -1;
    v := public.historial_pagos_cuenta(p_familia, p_anio, (v_ultima ->> 'fecha_pago')::date, (v_ultima ->> 'id')::uuid, p_extra);
  end loop;
  return array(select (f ->> 'id')::uuid from jsonb_array_elements(v -> 'filas') f);
end;
$$;
grant execute on function pg_temp.recorrer_cargos(uuid, boolean, integer, integer), pg_temp.recorrer_pagos(uuid, integer, integer) to authenticated;

-- Familia Totales (Carrera es su representante) con dos alumnos; Familia
-- Totales Dos comparte el segundo alumno y le paga cargos.
insert into public.familias (id, nombre) values
  ('20220000-0000-4000-8000-0000000000f1', 'Familia Totales'),
  ('20220000-0000-4000-8000-0000000000f2', 'Familia Totales Dos');
insert into public.familia_miembros (familia_id, user_id) values ('20220000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000002');
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select x.id, x.nombre, 'Totales', c.id
from (values ('20220000-0000-4000-8000-0000000000a1'::uuid, 'Uno'), ('20220000-0000-4000-8000-0000000000a2'::uuid, 'Dos')) as x (id, nombre)
cross join public.categorias c where c.nombre = 'Prueba Juvenil';
insert into public.familia_alumnos (familia_id, alumno_id) values
  ('20220000-0000-4000-8000-0000000000f1', '20220000-0000-4000-8000-0000000000a1'),
  ('20220000-0000-4000-8000-0000000000f1', '20220000-0000-4000-8000-0000000000a2'),
  ('20220000-0000-4000-8000-0000000000f2', '20220000-0000-4000-8000-0000000000a2');
insert into public.matriculas (id, alumno_id)
select x.m, x.a from (values
  ('20220000-0000-4000-8000-0000000000e1'::uuid, '20220000-0000-4000-8000-0000000000a1'::uuid),
  ('20220000-0000-4000-8000-0000000000e2'::uuid, '20220000-0000-4000-8000-0000000000a2'::uuid)) as x (m, a);
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('20220000-0000-4000-8000-0000000000b1', 'Plan de totales', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde) values
  ('20220000-0000-4000-8000-0000000000c1', '20220000-0000-4000-8000-0000000000e1', '20220000-0000-4000-8000-0000000000b1', '2023-01-01'),
  ('20220000-0000-4000-8000-0000000000c2', '20220000-0000-4000-8000-0000000000e2', '20220000-0000-4000-8000-0000000000b1', '2023-01-01');

-- 1.100 cargos diarios del primer alumno (algunos anulados), 100 del segundo y uno futuro.
insert into public.cargos (area_id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
  modo, motivo_importe, importe_centavos, emitido_por, clave_operacion, anulado_en, anulado_por, motivo_anulacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000e1', '20220000-0000-4000-8000-0000000000a1', '20220000-0000-4000-8000-0000000000c1',
  '20220000-0000-4000-8000-0000000000b1', 'Plan de totales', d, d, d, 'manual', 'Dato ficticio', 1000 + (i % 7) * 100,
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid(),
  case when i % 250 = 3 then now() end, case when i % 250 = 3 then 'd0000000-0000-4000-8000-000000000001'::uuid end,
  case when i % 250 = 3 then 'Dato ficticio' end
from generate_series(0, 1099) i, lateral (select date '2023-01-01' + i as d) x;
insert into public.cargos (area_id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
  modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000e2'::uuid, '20220000-0000-4000-8000-0000000000a2'::uuid, '20220000-0000-4000-8000-0000000000c2'::uuid,
  '20220000-0000-4000-8000-0000000000b1'::uuid, 'Plan de totales', d, d, d, 'manual', 'Dato ficticio', 2500,
  'd0000000-0000-4000-8000-000000000001'::uuid, gen_random_uuid()
from generate_series(0, 99) i, lateral (select date '2023-01-01' + i as d) x
union all
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000e2', '20220000-0000-4000-8000-0000000000a2', '20220000-0000-4000-8000-0000000000c2',
  '20220000-0000-4000-8000-0000000000b1', 'Plan de totales', privado.hoy() + 15, privado.hoy() + 15, privado.hoy() + 15, 'manual', 'Dato ficticio', 4000,
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid();

-- 1.050 pagos validados de la primera familia y 30 de la segunda; dos en revisión.
insert into public.pagos (area_id, id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, estado,
  registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, ('20220000-0000-4000-8000-' || lpad(to_hex(10000 + j), 12, '0'))::uuid, '20220000-0000-4000-8000-0000000000f1'::uuid, 'administracion',
  'transferencia', 1500, 1500, date '2023-01-01' + j, 'validado', 'd0000000-0000-4000-8000-000000000001'::uuid,
  'd0000000-0000-4000-8000-000000000001'::uuid, now(), 600000000 + j, gen_random_uuid()
from generate_series(0, 1049) j
union all
select '0a000000-0000-4000-8000-000000000001'::uuid, ('20220000-0000-4000-8000-' || lpad(to_hex(20000 + j), 12, '0'))::uuid, '20220000-0000-4000-8000-0000000000f2', 'administracion',
  'transferencia', 2500, 2500, date '2023-01-01' + 200 + j, 'validado', 'd0000000-0000-4000-8000-000000000001',
  'd0000000-0000-4000-8000-000000000001', now(), 600100000 + j, gen_random_uuid()
from generate_series(0, 29) j;
insert into public.pagos (area_id, familia_id, origen, medio, importe_declarado_centavos, fecha_pago, estado, registrado_por, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, '20220000-0000-4000-8000-0000000000f1', 'administracion', 'transferencia', 9900, '2023-01-02', 'en_revision',
  'd0000000-0000-4000-8000-000000000001', gen_random_uuid() from generate_series(1, 2);

-- Cada pago de la primera familia se aplica a su cargo del mismo día; uno de cada
-- diez se corrige y se vuelve a aplicar en parte. La segunda paga cargos del alumno compartido.
create temporary table cargo_dia on commit drop as
select c.id, c.alumno_id, c.periodo_desde, c.importe_centavos, c.anulado_en from public.cargos c
where c.alumno_id in ('20220000-0000-4000-8000-0000000000a1', '20220000-0000-4000-8000-0000000000a2');
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select p.id, c.id, least(1500, c.importe_centavos), 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.pagos p join cargo_dia c on c.alumno_id = '20220000-0000-4000-8000-0000000000a1' and c.periodo_desde = p.fecha_pago and c.anulado_en is null
where p.familia_id = '20220000-0000-4000-8000-0000000000f1' and p.estado = 'validado';
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, creado_por, clave_operacion)
select a.pago_id, a.cargo_id, -a.importe_centavos, a.id, 'Corrección ficticia', 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id
where p.familia_id = '20220000-0000-4000-8000-0000000000f1' and (p.fecha_pago - date '2023-01-01') % 10 = 0;
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select a.pago_id, a.cargo_id, 500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.aplicaciones_pago a where a.corrige_id is not null and a.pago_id in (select id from public.pagos where familia_id = '20220000-0000-4000-8000-0000000000f1');
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select p.id, c.id, 2500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.pagos p join cargo_dia c on c.alumno_id = '20220000-0000-4000-8000-0000000000a2'
  and c.periodo_desde = date '2023-01-01' + 3 * (p.fecha_pago - date '2023-01-01' - 200)
where p.familia_id = '20220000-0000-4000-8000-0000000000f2';

-- Un pago anulado de la primera familia (el del cargo anulado, sin aplicaciones).
update public.pagos set estado = 'anulado', anulado_en = now(), anulado_por = 'd0000000-0000-4000-8000-000000000001', motivo_anulacion = 'Dato ficticio',
  clave_anulacion = gen_random_uuid()
where id = ('20220000-0000-4000-8000-' || lpad(to_hex(10000 + 1003), 12, '0'))::uuid;

-- Verdad de referencia, calculada como postgres sin las funciones.
create temporary table ref_cargos on commit drop as
select c.id, c.alumno_id, c.periodo_desde, c.importe_centavos, c.anulado_en,
  coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.cargo_id = c.id), 0) as aplicado
from public.cargos c where c.alumno_id in ('20220000-0000-4000-8000-0000000000a1', '20220000-0000-4000-8000-0000000000a2');
grant select on ref_cargos to authenticated;

-- ─── Permisos y validación ────────────────────────────────────────────────
set local role anon;
select throws_ok($$select public.historial_cargos()$$, '42501', null, 'anon no consulta cargos');
select throws_ok($$select public.historial_pagos_cuenta()$$, '42501', null, 'anon no consulta pagos');

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.historial_cargos(null, false, null, '2023-01-01', null)$$, '22023', 'El punto de la lista no es válido.', 'cursor incompleto');
select throws_ok($$select public.historial_cargos(null, false, null, null, null, 0)$$, '22023', 'La cantidad de filas no es válida.', 'sin filas');
select throws_ok($$select public.historial_cargos(null, false, null, null, null, 101)$$, '22023', 'La cantidad de filas no es válida.', 'demasiadas filas');
select throws_ok($$select public.historial_pagos_cuenta(null, 1999)$$, '22023', 'Elige un año válido.', 'año fuera de rango');
select throws_ok($$select public.historial_cargos(null, null)$$, '22023', 'Elige qué cargos consultar.', 'lista sin elegir');

-- ─── Cargos del alumno en la ficha administrativa ─────────────────────────
select is((public.historial_cargos('20220000-0000-4000-8000-0000000000a1', true) ->> 'total')::integer,
  (select count(*)::integer from ref_cargos where alumno_id = '20220000-0000-4000-8000-0000000000a1' and anulado_en is null and importe_centavos > aplicado),
  'abiertos: total con saldo');
select is((public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false) ->> 'total')::integer,
  (select count(*)::integer from ref_cargos where alumno_id = '20220000-0000-4000-8000-0000000000a1' and (anulado_en is not null or importe_centavos <= aplicado)),
  'historial: total pagados o anulados');
select is(
  (select count(*)::integer from ref_cargos where alumno_id = '20220000-0000-4000-8000-0000000000a1'),
  (public.historial_cargos('20220000-0000-4000-8000-0000000000a1', true) ->> 'total')::integer
    + (public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false) ->> 'total')::integer,
  'abiertos e historial reparten todos los cargos sin solaparse');
select is(jsonb_array_length(public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false) -> 'filas'), 20, 'primera carga de 20');
select ok((public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false) ->> 'mas')::boolean, 'avisa que hay más');
select is(
  (select array_agg(f ->> 'periodo_desde' order by n) from jsonb_array_elements(public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false) -> 'filas') with ordinality x (f, n)),
  (select array_agg(periodo_desde::text order by periodo_desde desc, id desc) from (select * from ref_cargos where alumno_id = '20220000-0000-4000-8000-0000000000a1'
    and (anulado_en is not null or importe_centavos <= aplicado) order by periodo_desde desc, id desc limit 20) r),
  'historial del más reciente al más antiguo');
select is(
  (select (f ->> 'aplicado')::bigint from jsonb_array_elements(public.historial_cargos('20220000-0000-4000-8000-0000000000a1', true, 2023, null, null, 1) -> 'filas') f),
  (select aplicado from ref_cargos where alumno_id = '20220000-0000-4000-8000-0000000000a1' and anulado_en is null and importe_centavos > aplicado
    and extract(year from periodo_desde) = 2023 order by periodo_desde, id limit 1),
  'abiertos del más antiguo, con lo aplicado neto de correcciones');

-- Recorrido con «Cargar más» en un año: sin huecos ni repetidos.
select is(
  pg_temp.recorrer_cargos('20220000-0000-4000-8000-0000000000a1', false, 2024, 37),
  array(select id from ref_cargos where alumno_id = '20220000-0000-4000-8000-0000000000a1' and (anulado_en is not null or importe_centavos <= aplicado)
    and extract(year from periodo_desde) = 2024 order by periodo_desde desc, id desc),
  'cargar más recorre el año completo en orden');
select is(public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false) -> 'anios', '[2025, 2024, 2023]'::jsonb, 'años con cargos');
select ok((public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false, null, '2023-01-15', gen_random_uuid(), 100) ->> 'tope')::boolean is not null, 'cursor de una fila que ya no está');
select ok((public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false, 2023) ->> 'mas')::boolean
  and jsonb_array_length(public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false, null, '2023-01-01', '00000000-0000-4000-8000-000000000000', 100) -> 'filas') = 300
  and (public.historial_cargos('20220000-0000-4000-8000-0000000000a1', false, null, '2023-01-01', '00000000-0000-4000-8000-000000000000', 100) ->> 'tope')::boolean,
  'el total cargado se limita a 300 y lo indica');

-- ─── Pagos de la cuenta ───────────────────────────────────────────────────
select is((public.historial_pagos_cuenta('20220000-0000-4000-8000-0000000000f1') ->> 'total')::integer, 1050, 'admin: 1.050 pagos resueltos de la familia');
select is((public.historial_pagos_cuenta('20220000-0000-4000-8000-0000000000f1') ->> 'importe_validado_centavos')::bigint, 1049 * 1500::bigint,
  'importe validado sin el anulado');
-- 2024 tiene 366 pagos diarios: el recorrido llega al tope de 300 sin huecos ni repetidos.
select is(pg_temp.recorrer_pagos('20220000-0000-4000-8000-0000000000f1', 2024, 45),
  array(select id from public.pagos where familia_id = '20220000-0000-4000-8000-0000000000f1' and estado in ('validado', 'anulado')
    and fecha_pago between '2024-01-01' and '2024-12-31' order by fecha_pago desc, id desc limit 300),
  'cargar más recorre los pagos del año en orden hasta el tope');
select ok((public.historial_pagos_cuenta('20220000-0000-4000-8000-0000000000f1', 2024, '2024-03-07', gen_random_uuid(), 100) ->> 'tope')::boolean,
  'al llegar al tope lo indica para pedir otro año');
select is(pg_temp.recorrer_pagos('20220000-0000-4000-8000-0000000000f2', null, 7),
  array(select id from public.pagos where familia_id = '20220000-0000-4000-8000-0000000000f2' and estado in ('validado', 'anulado') order by fecha_pago desc, id desc),
  'cargar más de siete en siete recorre la segunda familia completa');
select is(
  (select (f ->> 'aplicado')::bigint from jsonb_array_elements(public.historial_pagos_cuenta('20220000-0000-4000-8000-0000000000f1', 2023, null, null, 10) -> 'filas') f
   where f ->> 'fecha_pago' = '2023-12-27'),
  500::bigint, 'aplicado del pago corregido y vuelto a aplicar en parte');
select is((select f ->> 'estado' from jsonb_array_elements(public.historial_pagos_cuenta('20220000-0000-4000-8000-0000000000f1', 2025, null, null, 100) -> 'filas') f
   where f ->> 'fecha_pago' = (date '2023-01-01' + 1003)::text),
  'anulado', 'el anulado se conserva en el historial');
select ok(not exists (select 1 from jsonb_array_elements(public.historial_pagos_cuenta(null, null, null, null, 100) -> 'filas') f where f ->> 'estado' not in ('validado', 'anulado')),
  'los pagos en revisión no entran en el historial');

-- ─── Alcance de la familia ────────────────────────────────────────────────
select pg_temp.como('c0000000-0000-4000-8000-000000000002');
select is((public.historial_pagos_cuenta() ->> 'total')::integer, 1050, 'la familia ve solo sus pagos resueltos');
select is((public.historial_pagos_cuenta('20220000-0000-4000-8000-0000000000f2') ->> 'total')::integer, 0, 'no ve los de otra familia aunque la pida');
select is(
  (public.historial_cargos(null, true) ->> 'total')::integer + (public.historial_cargos(null, false) ->> 'total')::integer,
  (select count(*)::integer from ref_cargos), 've los cargos de sus dos alumnos');
select is((public.historial_cargos('20220000-0000-4000-8000-0000000000a2', false) ->> 'total')::integer,
  (select count(*)::integer from ref_cargos where alumno_id = '20220000-0000-4000-8000-0000000000a2' and (anulado_en is not null or importe_centavos <= aplicado)),
  'el alumno compartido incluye lo que pagó la otra familia');

-- Un vínculo cerrado retira los cargos de ese alumno.
reset role;
update public.familia_alumnos set revocado_en = now()
where familia_id = '20220000-0000-4000-8000-0000000000f1' and alumno_id = '20220000-0000-4000-8000-0000000000a2';
set local role authenticated;
select pg_temp.como('c0000000-0000-4000-8000-000000000002');
select is((public.historial_cargos('20220000-0000-4000-8000-0000000000a2', true) ->> 'total')::integer, 0, 'sin vínculo vigente no ve los cargos del alumno');

-- Entrenador: sin acceso a cargos ni pagos.
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select is((public.historial_cargos(null, false) ->> 'total')::integer, 0, 'un entrenador no ve cargos');
select is((public.historial_pagos_cuenta() ->> 'total')::integer, 0, 'un entrenador no ve pagos');

reset role;
select * from finish();
rollback;
