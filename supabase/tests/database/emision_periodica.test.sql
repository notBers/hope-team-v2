-- T021 (segunda entrega): emisión periódica configurable con 220 alumnos
-- ficticios, planes mensual y semanal, vigencias, cambio de tarifa, beca,
-- excepciones, saldo a favor, reintento y falla parcial. Fechas de 2025 con el
-- reloj del programador fijado por parámetro. Todo se deshace al final.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(86);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.alumno(p_n integer) returns uuid language sql immutable as $$
  select ('94000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid
$$;
create function pg_temp.familia(p_n integer) returns uuid language sql immutable as $$
  select ('94100000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid
$$;
-- Ejecuta el programador hasta que no queden pendientes (como lo haría el
-- servidor con lotes pequeños) y devuelve cuántas llamadas hizo.
create function pg_temp.programar(p_fecha date) returns integer language plpgsql as $$
declare
  v_llamadas integer := 0;
  v_r jsonb;
begin
  loop
    v_r := public.servicio_ejecutar_programador(p_fecha);
    v_llamadas := v_llamadas + 1;
    exit when (v_r ->> 'pausado')::boolean or (v_r ->> 'pendientes')::integer = 0 or v_llamadas > 50;
  end loop;
  return v_llamadas;
end;
$$;
create function pg_temp.emision(p_alumno integer, p_plan text, p_desde date) returns public.emisiones language sql as $$
  select * from public.emisiones where alumno_id = pg_temp.alumno(p_alumno) and plan_id = p_plan::uuid and periodo_desde = p_desde
$$;
create function pg_temp.cargo(p_alumno integer, p_plan text, p_desde date) returns public.cargos language sql as $$
  select * from public.cargos where alumno_id = pg_temp.alumno(p_alumno) and plan_id = p_plan::uuid
    and daterange(periodo_desde, periodo_hasta, '[]') @> p_desde and anulado_en is null
$$;
grant execute on function pg_temp.como(text), pg_temp.alumno(integer), pg_temp.familia(integer) to anon, authenticated, service_role;

-- ─── Datos ─────────────────────────────────────────────────────────────────
-- Plan mensual M (MXN 50 desde enero, MXN 60 desde marzo) para 220 alumnos,
-- cada uno con su familia. Plan semanal S (MXN 10, MXN 12 desde el miércoles
-- 8 de enero) para los alumnos 1 a 10.
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values
  ('94200000-0000-4000-8000-0000000000a1', 'Mensual T021 emisión', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001'),
  ('94200000-0000-4000-8000-0000000000a2', 'Semanal T021 emisión', 'servicio', 'semanal', '0a000000-0000-4000-8000-000000000001'),
  ('94200000-0000-4000-8000-0000000000a3', 'Sin confirmar T021', 'servicio', 'sin_confirmar', '0a000000-0000-4000-8000-000000000001');
insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values
  ('94200000-0000-4000-8000-0000000000a1', 5000, '2025-01-01'),
  ('94200000-0000-4000-8000-0000000000a1', 6000, '2025-03-01'),
  ('94200000-0000-4000-8000-0000000000a2', 1000, '2025-01-01'),
  ('94200000-0000-4000-8000-0000000000a2', 1200, '2025-01-08');
insert into public.familias (id, nombre)
select pg_temp.familia(n), 'Familia Emisión ' || lpad(n::text, 3, '0') from generate_series(1, 220) n;
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select pg_temp.alumno(n), 'Alumno ' || lpad(n::text, 3, '0'), 'Emisión T021', c.id
from generate_series(1, 220) n cross join public.categorias c where c.nombre = 'Prueba Juvenil';
insert into public.familia_alumnos (familia_id, alumno_id) select pg_temp.familia(n), pg_temp.alumno(n) from generate_series(1, 220) n;
insert into public.matriculas (id, alumno_id)
select ('94300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, pg_temp.alumno(n)
from generate_series(1, 220) n;
-- El alumno 1 empieza el 15 de enero (período parcial); el resto el 1.
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select ('94400000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, ('94300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  '94200000-0000-4000-8000-0000000000a1', case when n = 1 then date '2025-01-15' else date '2025-01-01' end
from generate_series(1, 220) n;
-- Semanal: alumnos 1 a 10; el 10 empieza el miércoles 15 de enero.
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select ('94500000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, ('94300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  '94200000-0000-4000-8000-0000000000a2', case when n = 10 then date '2025-01-15' else date '2025-01-01' end
from generate_series(1, 10) n;
-- Alumno 2: beca total en M.
insert into public.beneficios (asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, motivo, vigente_desde)
values ('94400000-0000-4000-8000-000000000002', '94300000-0000-4000-8000-000000000002', '94200000-0000-4000-8000-0000000000a1',
  'beca', 'porcentaje', 100, 'Beca total de prueba', '2025-01-01');
-- Alumno 4: archivado. Alumno 6: también en la familia del alumno 7 (cuenta ambigua).
update public.alumnos set archivado_en = now() where id = pg_temp.alumno(4);
insert into public.familia_alumnos (familia_id, alumno_id) values (pg_temp.familia(7), pg_temp.alumno(6));

-- Configuración M: activa desde enero, emite 5 días antes, vence el día 5,
-- parciales a revisión. S: desde el lunes 6 de enero, emite el mismo día,
-- vence 2 días después, prorratea. Fechas pasadas: se cargan directamente.
insert into public.configuraciones_emision (id, plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por) values
  ('94600000-0000-4000-8000-000000000001', '94200000-0000-4000-8000-0000000000a1', '2025-01-01', true, '2025-01-01', 5, 4, 'revision', 'd0000000-0000-4000-8000-000000000001'),
  ('94600000-0000-4000-8000-000000000002', '94200000-0000-4000-8000-0000000000a2', '2025-01-01', true, '2025-01-06', 0, 2, 'prorrateo', 'd0000000-0000-4000-8000-000000000001');

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
-- Alumno 3: cargo manual de enero ya emitido (cubre el período).
select public.admin_emitir_cargo('94400000-0000-4000-8000-000000000003', '2025-01-01', '2025-01-31', '2025-01-10', 4500, 'Acuerdo de enero', gen_random_uuid());
-- Alumno 5: cargo de enero emitido y anulado.
select public.admin_anular_cargo(public.admin_emitir_cargo('94400000-0000-4000-8000-000000000005', '2025-01-01', '2025-01-31', '2025-01-05', null, null, gen_random_uuid()), 'Emitido por error');
-- Créditos: alumno 7 cubre todo (MXN 80), alumno 8 una parte (MXN 20), alumno 9 nada.
select public.admin_registrar_pago(pg_temp.familia(7), 8000, '2024-12-20', 'efectivo', null, gen_random_uuid());
select public.admin_registrar_pago(pg_temp.familia(8), 2000, '2024-12-20', 'efectivo', null, gen_random_uuid());
reset role;

-- ─── Permisos ──────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_vista_emision('2024-12-27')$$, '42501', null, 'una familia no ve la vista previa');
select throws_ok($$select public.admin_crear_lote_emision('2024-12-27', null, null, gen_random_uuid())$$, '42501', null, 'una familia no crea lotes');
select throws_ok($$select public.admin_guardar_configuracion_emision('94200000-0000-4000-8000-0000000000a1', '2027-01-01', true, '2027-01-01', 5, 4, 'revision')$$,
  '42501', null, 'una familia no configura la emisión');
select is((select count(*)::int from public.configuraciones_emision), 0, 'una familia no lee las configuraciones');
select throws_ok($$select public.servicio_ejecutar_programador('2024-12-27')$$, '42501', null, 'una familia no ejecuta el programador');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_procesar_lote(gen_random_uuid())$$, '42501', null, 'un responsable no procesa lotes');
select is((select count(*)::int from public.emisiones), 0, 'un responsable no lee emisiones');
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.servicio_ejecutar_programador('2024-12-27')$$, '42501', null,
  'la administración tampoco ejecuta el programador con su sesión: solo el servidor');
reset role;
set local role anon;
select throws_ok($$select public.admin_pausar_programador(false)$$, '42501', null, 'anon no reanuda el programador');
reset role;

-- ─── Configuración ─────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_guardar_configuracion_emision('94200000-0000-4000-8000-0000000000a1', '2025-01-01', true, '2025-01-01', 5, 4, 'revision')$$,
  'P0001', 'La configuración rige desde hoy o una fecha posterior.', 'un cambio de configuración no rige hacia atrás');
select throws_ok($$select public.admin_guardar_configuracion_emision('94200000-0000-4000-8000-0000000000a1', '2027-01-01', true, '2027-01-02', 5, 4, 'revision')$$,
  'P0001', 'El primer período de un plan mensual empieza el día 1.', 'el inicio mensual es un día 1');
select throws_ok($$select public.admin_guardar_configuracion_emision('94200000-0000-4000-8000-0000000000a2', '2027-01-01', true, '2027-01-05', 0, 2, 'revision')$$,
  'P0001', 'El primer período de un plan semanal empieza un lunes.', 'el inicio semanal es un lunes');
select throws_ok($$select public.admin_guardar_configuracion_emision('94200000-0000-4000-8000-0000000000a2', '2027-01-01', true, '2027-01-04', 7, 2, 'revision')$$,
  'P0001', 'En un plan semanal la anticipación va de 0 a 6 días.', 'la anticipación semanal es menor que una semana');
select throws_ok($$select public.admin_guardar_configuracion_emision('94200000-0000-4000-8000-0000000000a3', '2027-01-01', true, '2027-01-01', 0, 2, 'revision')$$,
  'P0001', 'La emisión automática solo está disponible para planes mensuales o semanales.', 'un plan sin frecuencia confirmada no se automatiza');
select throws_ok($$select public.admin_guardar_configuracion_emision('94200000-0000-4000-8000-0000000000a1', '2027-01-01', true, '2027-01-01', 5, 4, 'redondear')$$,
  'P0001', 'Elige qué hacer con los períodos parciales.', 'solo reglas de parciales soportadas');
reset role;
select throws_ok($$update public.configuraciones_emision set dias_vencimiento = 9 where id = '94600000-0000-4000-8000-000000000001'$$,
  'P0001', null, 'una versión guardada no se modifica');

-- ─── Pausa ─────────────────────────────────────────────────────────────────
set local role service_role;
select is(public.servicio_ejecutar_programador('2024-12-27') ->> 'pausado', 'true', 'el programador empieza en pausa');
reset role;
select is((select count(*)::int from public.lotes_emision), 0, 'en pausa no crea lotes');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.como('d0000000-0000-4000-8000-000000000004');
select public.admin_pausar_programador(false, 25);
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
reset role;

-- ─── Vista previa de enero ─────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.vista', public.admin_vista_emision('2024-12-27')::text, true);
select results_eq(
  $$select (t ->> 'candidatos')::int, (t ->> 'emitir')::int, (t ->> 'cubierto')::int, (t ->> 'beca')::int, (t ->> 'omitido')::int,
      (t ->> 'revision')::int, (t ->> 'cuenta_ambigua')::int
    from (select current_setting('prueba.vista')::jsonb -> 'totales' as t) x$$,
  $$values (220, 215, 1, 1, 2, 1, 1)$$,
  'la vista previa de enero clasifica los 220 candidatos'
);
select is((current_setting('prueba.vista')::jsonb -> 'totales' ->> 'importe_centavos')::int, 215 * 5000, 'con el total a emitir');
select is((current_setting('prueba.vista')::jsonb -> 'totales' ->> 'saldo_aplicado_centavos')::int, 5000 + 2000,
  'y el saldo que se aplicaría');
select is((select count(*)::int from public.emisiones), 0, 'la vista previa no escribe nada');
reset role;

-- ─── Ejecución programada de enero ─────────────────────────────────────────
set local role service_role;
select cmp_ok(pg_temp.programar('2024-12-26'), '=', 1, 'el 26 de diciembre todavía no toca enero');
reset role;
select is((select count(*)::int from public.emisiones), 0, 'sin candidatos antes de la anticipación');
set local role service_role;
select cmp_ok(pg_temp.programar('2024-12-27'), '>=', 9, 'enero se procesa en lotes de 25');
reset role;
select results_eq(
  $$select estado, count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a1' group by estado order by estado$$,
  $$values ('beca'::text, 1), ('cubierto', 1), ('emitido', 215), ('omitido', 2), ('revision', 1)$$,
  'enero: 215 emitidos, uno cubierto, una beca, dos omitidos y uno en revisión'
);
select is((select count(*)::int from public.cargos where plan_id = '94200000-0000-4000-8000-0000000000a1' and anulado_en is null
  and periodo_desde = '2025-01-01'), 216, 'hay un cargo vigente de enero por alumno cobrable, sin duplicados');
select results_eq(
  $$select importe_centavos, vence_el, modo, emitido_por from public.cargos
    where alumno_id = pg_temp.alumno(100) and plan_id = '94200000-0000-4000-8000-0000000000a1'$$,
  $$values (5000, '2025-01-05'::date, 'calculado'::text, '00000000-0000-4000-8000-00000000e301'::uuid)$$,
  'el cargo usa la tarifa, el vencimiento configurado y la identidad del programador'
);
select is((pg_temp.emision(1, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).motivo,
  'El plan cubre del 15/01/2025 al 31/01/2025, no el período completo. La configuración deja los períodos parciales para revisión.',
  'el período parcial queda en revisión con su motivo');
select is((pg_temp.emision(2, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).estado, 'beca', 'la beca total se registra sin cargo');
select is((select count(*)::int from public.cargos where alumno_id = pg_temp.alumno(2)), 0, 'el alumno becado no tiene cargo');
select is((pg_temp.emision(3, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).cargo_id, (pg_temp.cargo(3, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).id,
  'el cargo manual equivalente cubre el período');
select is((pg_temp.emision(4, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).motivo, 'El alumno está archivado.', 'el alumno archivado se omite');
select matches((pg_temp.emision(5, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).motivo, '^Hay un cargo anulado',
  'un cargo anulado exige revisión explícita para reemitir');
select is((select count(*)::int from public.cargos where alumno_id = pg_temp.alumno(5) and anulado_en is null), 0, 'y no se reemite solo');
select results_eq(
  $$select estado, aplicado_centavos from public.operaciones_saldo where cargo_id = (pg_temp.cargo(6, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).id$$,
  $$values ('revision'::text, 0)$$,
  'con la cuenta ambigua el cargo se emite y el saldo queda en revisión'
);
select results_eq(
  $$select n, e.estado, e.aplicado_centavos, e.pendiente_centavos from generate_series(7, 9) n,
      lateral pg_temp.emision(n, '94200000-0000-4000-8000-0000000000a1', '2025-01-01') e order by n$$,
  $$values (7, 'emitido'::text, 5000, 0), (8, 'emitido'::text, 2000, 3000), (9, 'emitido'::text, 0, 5000)$$,
  'crédito total, parcial y nulo aplicados al emitir'
);
select is((select count(*)::int from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id
  where p.familia_id = pg_temp.familia(7) and a.cargo_id <> (pg_temp.cargo(7, '94200000-0000-4000-8000-0000000000a1', '2025-01-01')).id), 0,
  'el crédito de una familia no paga cargos de otra');

-- Repetir la ejecución del mismo día no duplica nada.
set local role service_role;
select is((public.servicio_ejecutar_programador('2024-12-27') ->> 'procesados')::int, 0, 'una segunda ejecución del día no procesa nada');
reset role;
select is((select count(*)::int from public.lotes_emision where origen = 'programado'), 1,
  'un solo lote programado por día, y el día sin candidatos no deja un lote vacío');
select results_eq($$select ultima_fecha_referencia, ultima_ejecucion_en is not null from public.programador_emision$$,
  $$values ('2024-12-27'::date, true)$$, 'queda la marca de la última ejecución');
select is((select count(*)::int from public.cargos where plan_id = '94200000-0000-4000-8000-0000000000a1' and periodo_desde = '2025-01-01' and anulado_en is null), 216,
  'ni cargos repetidos');
select is((select count(*)::int from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id where p.familia_id = pg_temp.familia(7)), 1,
  'ni aplicaciones repetidas');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.lote_manual', public.admin_crear_lote_emision('2024-12-27', null, null, gen_random_uuid())::text, true);
reset role;
select is((select candidatos from public.lotes_emision where id = current_setting('prueba.lote_manual')::uuid), 0,
  'un lote manual de la misma fecha no repite candidatos ya procesados');

-- ─── Semanas, cambio de tarifa y prorrateo ─────────────────────────────────
set local role service_role;
select pg_temp.programar('2025-01-06');
reset role;
select results_eq(
  $$select estado, count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a2' and periodo_desde = '2025-01-06'
    group by estado order by estado$$,
  $$values ('omitido'::text, 1), ('revision', 8)$$,
  'la semana con cambio de tarifa queda en revisión; el archivado se omite y el alumno 10 todavía no tiene el plan'
);
select matches((pg_temp.emision(2, '94200000-0000-4000-8000-0000000000a2', '2025-01-06')).motivo, 'La tarifa cambia dentro del período',
  'con el motivo del cálculo');
set local role service_role;
select pg_temp.programar('2025-01-13');
reset role;
select is((select count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a2' and periodo_desde = '2025-01-13' and estado = 'emitido'),
  9, 'la semana siguiente se emite para los nueve alumnos activos, el 10 incluido');
select results_eq(
  $$select periodo_desde, periodo_hasta, importe_centavos, modo, motivo_importe, vence_el from public.cargos
    where alumno_id = pg_temp.alumno(10) and plan_id = '94200000-0000-4000-8000-0000000000a2'$$,
  $$values ('2025-01-15'::date, '2025-01-19'::date, 857, 'manual'::text, 'Prorrateo automático: 5 de 7 días del período.'::text, '2025-01-15'::date)$$,
  'el período parcial se prorratea por días cuando la configuración lo pide'
);
select is((pg_temp.cargo(3, '94200000-0000-4000-8000-0000000000a2', '2025-01-13')).importe_centavos, 1200, 'la semana usa la tarifa nueva');

-- Febrero (cambio de mes) y la semana que cruza a febrero.
set local role service_role;
select pg_temp.programar('2025-01-27');
reset role;
select is((select count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a2' and periodo_desde = '2025-01-27'
  and periodo_hasta = '2025-02-02' and estado = 'emitido'), 9, 'la semana del 27 de enero al 2 de febrero se emite entera');
select is((select count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a1' and periodo_desde = '2025-02-01'), 220,
  'el 27 de enero ya toca febrero (cinco días antes)');
select is((pg_temp.emision(1, '94200000-0000-4000-8000-0000000000a1', '2025-02-01')).estado, 'emitido',
  'en febrero el alumno 1 tiene el mes completo y se emite');

-- ─── Falla parcial y reintento ─────────────────────────────────────────────
-- Una falla inesperada al insertar el cargo de un alumno no detiene el lote.
create function pg_temp.fallar() returns trigger language plpgsql as $$
begin
  if new.alumno_id = '94000000-0000-4000-8000-000000000050'::uuid then
    raise exception 'Falla simulada de la base';
  end if;
  return new;
end;
$$;
create trigger falla_simulada before insert on public.cargos for each row execute function pg_temp.fallar();
-- Marzo cambia la tarifa y, con una versión nueva, el vencimiento.
insert into public.configuraciones_emision (plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
values ('94200000-0000-4000-8000-0000000000a1', '2025-03-01', true, '2025-01-01', 5, 9, 'revision', 'd0000000-0000-4000-8000-000000000001');
set local role service_role;
select pg_temp.programar('2025-02-24');
reset role;
select results_eq(
  $$select estado, motivo from public.emisiones where alumno_id = pg_temp.alumno(50) and periodo_desde = '2025-03-01'$$,
  $$values ('fallido'::text, 'Falla simulada de la base'::text)$$,
  'la falla queda registrada en su candidato'
);
select is((select count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a1' and periodo_desde = '2025-03-01' and estado = 'emitido'),
  217, 'el resto de marzo se emite igual (el alumno 1 ya tiene el mes completo y el 3 y el 5 no tienen cargo de marzo)');
select is((select count(*)::int from public.cargos where alumno_id = pg_temp.alumno(50) and periodo_desde = '2025-03-01'), 0,
  'el candidato fallido no deja un cargo a medias');
select results_eq(
  $$select importe_centavos, vence_el from public.cargos where alumno_id = pg_temp.alumno(100) and periodo_desde = '2025-03-01'$$,
  $$values (6000, '2025-03-10'::date)$$,
  'marzo usa la tarifa nueva y la versión de configuración que rige desde marzo'
);
drop trigger falla_simulada on public.cargos;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok(format($$select public.admin_reintentar_emision(%L, 'x')$$, (select id from public.emisiones where alumno_id = pg_temp.alumno(100) and periodo_desde = '2025-03-01')),
  'P0001', 'Solo se reintenta una emisión omitida, en revisión o fallida.', 'no se reintenta una emisión ya emitida');
select public.admin_reintentar_emision((select id from public.emisiones where alumno_id = pg_temp.alumno(50) and periodo_desde = '2025-03-01'), 'Falla corregida');
select is(public.admin_procesar_lote((select lote_id from public.emisiones where alumno_id = pg_temp.alumno(50) and periodo_desde = '2025-03-01')), 1,
  'el reintento procesa solo el candidato pendiente');
reset role;
select results_eq(
  $$select estado, intentos from public.emisiones where alumno_id = pg_temp.alumno(50) and periodo_desde = '2025-03-01'$$,
  $$values ('emitido'::text, 2::smallint)$$,
  'el reintento emite el cargo y cuenta los intentos'
);
select is((select count(*)::int from public.registro_cambios where entidad = 'emision' and accion = 'reintentar_emision'), 1, 'el reintento queda registrado');

-- ─── Pausa por plan y recuperación por período ─────────────────────────────
insert into public.configuraciones_emision (plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
values ('94200000-0000-4000-8000-0000000000a1', '2025-04-01', false, '2025-01-01', 5, 9, 'revision', 'd0000000-0000-4000-8000-000000000001');
set local role service_role;
select pg_temp.programar('2025-03-27');
reset role;
select is((select count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a1' and periodo_desde = '2025-04-01'), 0,
  'con el plan en pausa desde abril no se emite abril');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_crear_lote_emision('2025-03-27', '94200000-0000-4000-8000-0000000000a1', '2025-04-02', gen_random_uuid())$$,
  'P0001', 'El período debe empezar el 01/04/2025 (inicio del período de este plan).', 'la recuperación pide el inicio exacto del período');
select throws_ok($$select public.admin_crear_lote_emision('2025-03-27', '94200000-0000-4000-8000-0000000000a1', '2024-12-01', gen_random_uuid())$$,
  'P0001', 'El plan no tiene configuración de emisión para ese período.', 'no se recupera un período sin configuración');
select throws_ok($$select public.admin_crear_lote_emision('2099-01-01', null, null, gen_random_uuid())$$,
  'P0001', 'La fecha de la emisión es hoy o anterior.', 'la administración no adelanta el reloj');
select set_config('prueba.recuperacion', public.admin_crear_lote_emision('2025-03-27', '94200000-0000-4000-8000-0000000000a1', '2025-04-01', gen_random_uuid())::text, true);
select is((select candidatos from public.lotes_emision where id = current_setting('prueba.recuperacion')::uuid), 220,
  'la recuperación explícita de abril reúne a los 220 candidatos');
select is(public.admin_procesar_lote(current_setting('prueba.recuperacion')::uuid, 200) + public.admin_procesar_lote(current_setting('prueba.recuperacion')::uuid, 200), 220,
  'la administración procesa el lote de recuperación');
reset role;
select is((select count(*)::int from public.emisiones where plan_id = '94200000-0000-4000-8000-0000000000a1' and periodo_desde = '2025-04-01' and estado = 'emitido'),
  218, 'abril queda emitido por recuperación explícita (todos menos la beca y el archivado)');

-- ─── Anular y recuperar no reemite ─────────────────────────────────────────
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select public.admin_anular_cargo((pg_temp.cargo(9, '94200000-0000-4000-8000-0000000000a1', '2025-02-01')).id, 'Prueba de reemisión');
select set_config('prueba.recuperacion2', public.admin_crear_lote_emision('2025-03-27', '94200000-0000-4000-8000-0000000000a1', '2025-02-01', gen_random_uuid())::text, true);
reset role;
select is((select candidatos from public.lotes_emision where id = current_setting('prueba.recuperacion2')::uuid), 0,
  'recuperar un período ya procesado no vuelve a emitir un cargo anulado');
select is((select count(*)::int from public.cargos where alumno_id = pg_temp.alumno(9) and periodo_desde = '2025-02-01' and anulado_en is null), 0,
  'el cargo anulado sigue sin reemplazo hasta una emisión manual');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.vista2', public.admin_vista_emision('2025-03-27', '94200000-0000-4000-8000-0000000000a1', '2025-02-01')::text, true);
reset role;
select is((current_setting('prueba.vista2')::jsonb -> 'totales' ->> 'ya_procesado')::int, 220, 'la vista previa marca los candidatos ya procesados');

-- ─── Lectura familiar ──────────────────────────────────────────────────────
reset role;
insert into public.familia_miembros (familia_id, user_id) values (pg_temp.familia(7), 'b0000000-0000-4000-8000-000000000001');
set local role authenticated;
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.cargos where alumno_id = pg_temp.alumno(7) and plan_id = '94200000-0000-4000-8000-0000000000a1'), 4,
  'la familia ve los cargos mensuales emitidos de su alumno');
select is((select sum(a.importe_centavos)::int from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id
  where c.alumno_id = pg_temp.alumno(7) and a.origen = 'automatica'), 8000, 'y todo su saldo aplicado automáticamente');
select is((select count(*)::int from public.cargos where alumno_id = pg_temp.alumno(100)), 0, 'pero no los de otra familia');
select is((select count(*)::int from public.lotes_emision), 0, 'la familia no ve los lotes');
select is((select count(*)::int from public.resumen_lotes_emision), 0, 'ni su resumen');
reset role;

select results_eq(
  $$select emitidos, revisiones, becas, omitidos, cubiertos, importe_centavos from public.resumen_lotes_emision
    where origen = 'programado' and fecha_referencia = '2024-12-27'$$,
  $$values (215, 1, 1, 2, 1, 215 * 5000)$$,
  'el resumen del lote de enero cuadra con sus candidatos'
);
set local role anon;
select throws_ok($$select count(*) from public.resumen_lotes_emision$$, '42501', null, 'anon no lee el resumen');
reset role;

-- ─── El lote programado del día se amplía ─────────────────────────────────
-- Un alumno que recibe el plan semanal después de la ejecución del 27 de marzo
-- entra en el mismo lote cuando el programador vuelve a correr ese día.
insert into public.familias (id, nombre) values (pg_temp.familia(221), 'Familia Emisión 221');
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select pg_temp.alumno(221), 'Alumno 221', 'Emisión T021', c.id from public.categorias c where c.nombre = 'Prueba Juvenil';
insert into public.familia_alumnos (familia_id, alumno_id) values (pg_temp.familia(221), pg_temp.alumno(221));
insert into public.matriculas (id, alumno_id)
select '94300000-0000-4000-8000-000000000221', pg_temp.alumno(221);
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
values ('94500000-0000-4000-8000-000000000221', '94300000-0000-4000-8000-000000000221', '94200000-0000-4000-8000-0000000000a2', '2025-03-24');
select set_config('prueba.candidatos_0327', (select candidatos::text from public.lotes_emision where origen = 'programado' and fecha_referencia = '2025-03-27'), true);
set local role service_role;
select pg_temp.programar('2025-03-27');
reset role;
select results_eq(
  $$select count(*)::int, sum(candidatos)::int - current_setting('prueba.candidatos_0327')::int from public.lotes_emision
    where origen = 'programado' and fecha_referencia = '2025-03-27'$$,
  $$values (1, 1)$$,
  'la segunda ejecución del día suma el candidato nuevo al mismo lote'
);
select is((pg_temp.emision(221, '94200000-0000-4000-8000-0000000000a2', '2025-03-24')).estado, 'emitido', 'y lo emite');

-- ─── Corte del reporte ─────────────────────────────────────────────────────
-- Un cargo emitido por adelantado entra en el reporte desde el inicio de su
-- período; antes, el crédito de la familia sigue como saldo a favor al corte.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select results_eq(
  $$select (f ->> 'aplicado')::int, (f ->> 'a_favor')::int
    from jsonb_array_elements(public.admin_reporte_financiero('2024-12-31') -> 'familias') f where f ->> 'id' = pg_temp.familia(7)::text$$,
  $$values (0, 8000)$$,
  'al 31 de diciembre el cargo de enero todavía no entra en el corte'
);
select results_eq(
  $$select (f ->> 'aplicado')::int, (f ->> 'a_favor')::int
    from jsonb_array_elements(public.admin_reporte_financiero('2025-01-01') -> 'familias') f where f ->> 'id' = pg_temp.familia(7)::text$$,
  $$values (5000, 3000)$$,
  'desde el 1 de enero el reporte muestra el saldo aplicado al cargo de enero'
);
select is((select count(*)::int from jsonb_array_elements(public.admin_reporte_financiero('2025-01-01') -> 'cargos') c
  where c ->> 'plan' = 'Mensual T021 emisión'), 216, 'con los 216 cargos de enero');
reset role;
select is((select count(*)::int from public.movimientos_financieros m join public.pagos p on p.id = m.pago_id
  where p.familia_id in (select pg_temp.familia(n) from generate_series(1, 221) n)), 0,
  'emitir y aplicar saldo no registra movimientos en caja ni banco');

-- ─── Cuadre ────────────────────────────────────────────────────────────────
select is((select count(*)::int from (
    select alumno_id, plan_id, periodo_desde from public.cargos where anulado_en is null
      and alumno_id in (select pg_temp.alumno(n) from generate_series(1, 220) n)
    group by 1, 2, 3 having count(*) > 1) d), 0, 'ningún alumno tiene dos cargos vigentes del mismo plan y período');
select is((select count(*)::int from public.pagos p
  where p.familia_id in (select pg_temp.familia(n) from generate_series(1, 220) n)
    and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.pago_id = p.id) > p.importe_centavos), 0,
  'ningún pago se aplicó por encima de su importe');
select is((select count(*)::int from public.cargos c where c.alumno_id in (select pg_temp.alumno(n) from generate_series(1, 220) n)
  and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id) > c.importe_centavos), 0,
  'ningún cargo recibió más de su importe');

select * from finish();
rollback;
