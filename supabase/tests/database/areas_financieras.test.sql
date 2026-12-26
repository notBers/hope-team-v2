-- Separación total entre el área del equipo y la comercial (tienda y taller):
-- lectura, operación, aplicación de dinero, comprobantes, emisión y permisos de
-- quien solo consulta. Datos ficticios; todo se deshace al final.
begin;
-- admin_registrar_pago es interna (la compone admin_cobrar); se concede solo
-- dentro de esta transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(145);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.usuario(p text) returns void language sql as $$
  select pg_temp.como(case p
    when 'equipo' then 'd0000000-0000-4000-8000-000000000001'
    when 'comercial' then 'd0000000-0000-4000-8000-000000000002'
    when 'general' then 'd0000000-0000-4000-8000-000000000003'
    when 'ambas' then 'd0000000-0000-4000-8000-000000000004'
    when 'consulta' then '96100000-0000-4000-8000-0000000000c2'
    when 'familia' then '96100000-0000-4000-8000-0000000000c1' end)
$$;
create function pg_temp.hoy() returns date language sql stable security definer as $$ select privado.hoy() $$;
create temp table ids (k text primary key, v uuid);
grant select, insert on ids to authenticated, anon;
create function pg_temp.id(p text) returns uuid language sql stable as $$
  select case p
    when 'fam' then '96100000-0000-4000-8000-0000000000f1'::uuid
    when 'eq' then '0a000000-0000-4000-8000-000000000001'::uuid
    when 'com' then '0a000000-0000-4000-8000-000000000002'::uuid
    when 'caja_eq' then 'e4000000-0000-4000-8000-000000000002'::uuid
    when 'caja_com' then 'e4000000-0000-4000-8000-000000000003'::uuid
    else (select v from ids where k = p) end
$$;
create function pg_temp.guardar(p text, x uuid) returns uuid language sql as $$ insert into ids values (p, x) returning v $$;
create function pg_temp.pendiente(p text) returns integer language sql volatile security definer as $$
  select importe_centavos - privado.aplicado_a_cargo(id) from public.cargos where id = pg_temp.id(p) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users (id, aud, role, email) values
  ('96100000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'areas.familia@ejemplo.test'),
  ('96100000-0000-4000-8000-0000000000c2', 'authenticated', 'authenticated', 'areas.consulta@ejemplo.test');
insert into public.administradores (user_id, nombre, general) values ('96100000-0000-4000-8000-0000000000c2', 'Solo consulta', false);
insert into public.administrador_areas (user_id, area_id, nivel) values
  ('96100000-0000-4000-8000-0000000000c2', pg_temp.id('eq'), 'consulta'),
  ('96100000-0000-4000-8000-0000000000c2', pg_temp.id('com'), 'consulta');
insert into public.familias (id, nombre) values (pg_temp.id('fam'), 'Familia Áreas');
insert into public.familia_miembros (familia_id, user_id) values (pg_temp.id('fam'), '96100000-0000-4000-8000-0000000000c1');
insert into public.alumnos (id, nombres, apellidos, categoria_id) values ('96100000-0000-4000-8000-0000000000a1', 'Ana', 'Áreas', 'e0000000-0000-4000-8000-000000000002');
insert into public.familia_alumnos (familia_id, alumno_id) values (pg_temp.id('fam'), '96100000-0000-4000-8000-0000000000a1');
insert into public.matriculas (id, alumno_id) values ('96100000-0000-4000-8000-0000000000e1', '96100000-0000-4000-8000-0000000000a1');

-- ─── Cada área arma sus propios datos ──────────────────────────────────────
set local role authenticated;
select pg_temp.usuario('equipo');
select pg_temp.guardar('plan_eq', public.admin_guardar_plan(null, 'Mensualidad áreas equipo', 'mensualidad', 'mensual'));
select public.admin_crear_tarifa(pg_temp.id('plan_eq'), 6000, pg_temp.hoy());
select pg_temp.guardar('asig_eq', public.admin_asignar_plan('96100000-0000-4000-8000-0000000000a1', pg_temp.id('plan_eq'), pg_temp.hoy()));
select pg_temp.guardar('cargo_eq', public.admin_cargo_manual(pg_temp.id('fam'), pg_temp.id('eq'), 'Inscripción', 5000, pg_temp.hoy() + 5, 'Alta', gen_random_uuid()));
select pg_temp.guardar('pago_eq', public.admin_registrar_pago(pg_temp.id('fam'), 8000, pg_temp.hoy(), 'transferencia', 'AREA-EQ-1', gen_random_uuid()));
select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_eq'), pg_temp.id('caja_eq'), pg_temp.hoy(), gen_random_uuid());
select public.admin_aplicar_pago(pg_temp.id('pago_eq'), pg_temp.id('cargo_eq'), 2000, gen_random_uuid());

select pg_temp.usuario('comercial');
select pg_temp.guardar('plan_com', public.admin_guardar_plan(null, 'Servicio áreas comercial', 'servicio', 'mensual'));
select public.admin_crear_tarifa(pg_temp.id('plan_com'), 4000, pg_temp.hoy());
select pg_temp.guardar('asig_com', public.admin_asignar_plan('96100000-0000-4000-8000-0000000000a1', pg_temp.id('plan_com'), pg_temp.hoy()));
select pg_temp.guardar('cargo_com', public.admin_cargo_manual(pg_temp.id('fam'), pg_temp.id('com'), 'Refacción', 3000, pg_temp.hoy() + 5, 'Venta de mostrador', gen_random_uuid()));
select pg_temp.guardar('pago_com', public.admin_registrar_pago(pg_temp.id('fam'), 1000, pg_temp.hoy(), 'efectivo', null, gen_random_uuid()));
select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago_com'), pg_temp.id('caja_com'), pg_temp.hoy(), gen_random_uuid());
select public.admin_aplicar_pago(pg_temp.id('pago_com'), pg_temp.id('cargo_com'), 1000, gen_random_uuid());
select pg_temp.guardar('producto', public.admin_guardar_producto(null, 'Guantes áreas', null));
select pg_temp.guardar('variante', public.admin_guardar_variante(null, pg_temp.id('producto'), 'M', 500, 5));
select pg_temp.guardar('voucher', public.admin_crear_voucher(pg_temp.id('fam'), null, null, 'mecanico', 'Cambio de cadena', 'Truena', pg_temp.hoy(), gen_random_uuid()));
select pg_temp.usuario('familia');
select pg_temp.guardar('pedido', (public.familia_confirmar_pedido(pg_temp.id('fam'),
  jsonb_build_array(jsonb_build_object('variante', pg_temp.id('variante'), 'cantidad', 1)), 500, gen_random_uuid()) ->> 'pedido_id')::uuid);

-- ─── Lectura: cada quien ve solo su área ───────────────────────────────────
create temp table lecturas (que text, sql text);
insert into lecturas values
  ('cargos', 'select count(*) from public.cargos where area_id = $1'),
  ('pagos', 'select count(*) from public.pagos where area_id = $1'),
  ('aplicaciones', 'select count(*) from public.aplicaciones_pago where area_id = $1'),
  ('cuentas', 'select count(*) from public.cuentas_financieras where area_id = $1'),
  ('movimientos', 'select count(*) from public.movimientos_financieros where area_id = $1'),
  ('planes', 'select count(*) from public.planes where area_id = $1'),
  ('tarifas', 'select count(*) from public.tarifas t join public.planes p on p.id = t.plan_id where p.area_id = $1'),
  ('registro', 'select count(*) from public.registro_cambios where area_id = $1');
grant select on lecturas to authenticated;
create function pg_temp.contar(p_sql text, p_area uuid) returns bigint language plpgsql as $$
declare v bigint; begin execute p_sql into v using p_area; return v; end $$;
grant execute on function pg_temp.contar(text, uuid) to authenticated;

select pg_temp.usuario('equipo');
select is(pg_temp.contar(sql, pg_temp.id('com')), 0::bigint, 'el equipo no lee ' || que || ' comerciales') from lecturas;
select ok(pg_temp.contar(sql, pg_temp.id('eq')) > 0, 'el equipo lee sus ' || que) from lecturas;
select is((select count(*)::int from public.pedidos), 0, 'el equipo no lee pedidos');
select is((select count(*)::int from public.vouchers), 0, 'el equipo no lee vouchers');
select is((select count(*)::int from public.inventario_movimientos), 0, 'el equipo no lee el inventario');
select pg_temp.usuario('comercial');
select is(pg_temp.contar(sql, pg_temp.id('eq')), 0::bigint, 'lo comercial no lee ' || que || ' del equipo') from lecturas;
select ok(pg_temp.contar(sql, pg_temp.id('com')) > 0, 'lo comercial lee sus ' || que) from lecturas;
select ok((select count(*) from public.pedidos) > 0 and (select count(*) from public.vouchers) > 0 and (select count(*) from public.inventario_movimientos) > 0,
  'lo comercial lee pedidos, vouchers e inventario');
select pg_temp.usuario('general');
select is(pg_temp.contar(sql, pg_temp.id('eq')) + pg_temp.contar(sql, pg_temp.id('com')), 0::bigint, 'la administración general sin áreas no lee ' || que)
  from lecturas where que <> 'registro';
select is((select count(*)::int from public.pedidos), 0, 'ni pedidos');
select throws_ok($$select public.admin_reporte_financiero(pg_temp.hoy())$$, '42501', null, 'ni el reporte');
select throws_ok($$select public.admin_cargo_manual(pg_temp.id('fam'), pg_temp.id('eq'), 'x', 100, pg_temp.hoy(), 'x', gen_random_uuid())$$, '42501', null, 'ni emite cargos');
select pg_temp.usuario('ambas');
select ok(pg_temp.contar(sql, pg_temp.id('eq')) > 0 and pg_temp.contar(sql, pg_temp.id('com')) > 0, 'con las dos áreas se leen ' || que) from lecturas;

-- ─── Funciones de lectura con el área de otro ──────────────────────────────
select pg_temp.usuario('equipo');
select throws_ok($$select public.admin_reporte_financiero(pg_temp.hoy(), pg_temp.id('com'))$$, '42501', 'Tu cuenta no consulta esta área.', 'el equipo no pide el reporte comercial');
select throws_ok($$select public.admin_cuenta_familia(pg_temp.id('fam'), pg_temp.id('com'))$$, '42501', 'Tu cuenta no consulta esta área.', 'ni la cuenta comercial de una familia');
select is((public.admin_reporte_financiero(pg_temp.hoy()) #>> '{totales,pagos_validados}')::int,
  (select sum(importe_centavos)::int from public.pagos where estado = 'validado' and fecha_pago <= pg_temp.hoy()), 'su reporte solo suma dinero del equipo');
select ok(public.admin_reporte_financiero(pg_temp.hoy())::text not like '%Refacción%', 'sin conceptos comerciales en el reporte');
select pg_temp.usuario('comercial');
select throws_ok($$select public.admin_reporte_financiero(pg_temp.hoy(), pg_temp.id('eq'))$$, '42501', 'Tu cuenta no consulta esta área.', 'lo comercial no pide el reporte del equipo');
select throws_ok($$select public.admin_cuenta_familia(pg_temp.id('fam'), pg_temp.id('eq'))$$, '42501', 'Tu cuenta no consulta esta área.', 'ni la cuenta del equipo');

-- ─── Operación con registros de otra área ──────────────────────────────────
create temp table ajenas (quien text, que text, sql text);
insert into ajenas
select q.quien, o.que, format(o.sql, q.otra)
from (values ('equipo', 'com'), ('comercial', 'eq')) q (quien, otra)
cross join (values
  ('crear cargos', $$select public.admin_cargo_manual(pg_temp.id('fam'), pg_temp.id('%1$s'), 'x', 100, pg_temp.hoy(), 'x', gen_random_uuid())$$),
  ('anular cargos', $$select public.admin_anular_cargo(pg_temp.id('cargo_%1$s'), 'x')$$),
  ('aplicar pagos', $$select public.admin_aplicar_pago(pg_temp.id('pago_%1$s'), pg_temp.id('cargo_%1$s'), 100, gen_random_uuid())$$),
  ('aplicar saldo', $$select public.admin_aplicar_saldo(pg_temp.id('cargo_%1$s'), gen_random_uuid())$$),
  ('anular pagos', $$select public.admin_anular_pago(pg_temp.id('pago_%1$s'), 'x', gen_random_uuid())$$),
  ('dar notas de crédito', $$select public.admin_nota_credito(pg_temp.id('cargo_%1$s'), 100, 'x', gen_random_uuid())$$),
  ('devolver dinero', $$select public.admin_devolver_saldo(pg_temp.id('pago_%1$s'), 100, pg_temp.id('caja_%1$s'), pg_temp.hoy(), 'x', gen_random_uuid())$$),
  ('registrar movimientos', $$select public.admin_registrar_movimiento(pg_temp.id('caja_%1$s'), 'gasto', pg_temp.hoy(), 'x', null, -100, gen_random_uuid())$$),
  ('crear cuentas', $$select public.admin_crear_cuenta_financiera('Ajena', 'caja', pg_temp.id('%1$s'))$$),
  ('programar tarifas', $$select public.admin_crear_tarifa(pg_temp.id('plan_%1$s'), 100, pg_temp.hoy() + 30)$$),
  ('asignar planes', $$select public.admin_asignar_plan('96100000-0000-4000-8000-0000000000a1', pg_temp.id('plan_%1$s'), pg_temp.hoy() + 400)$$),
  ('archivar planes', $$select public.admin_archivar_plan(pg_temp.id('plan_%1$s'), true)$$),
  ('emitir cargos de plan', $$select public.admin_emitir_cargo(pg_temp.id('asig_%1$s'), date_trunc('month', pg_temp.hoy() + 40)::date, (date_trunc('month', pg_temp.hoy() + 40) + interval '1 month - 1 day')::date, pg_temp.hoy() + 45, null, null, gen_random_uuid())$$)
) o (que, sql);
grant select on ajenas to authenticated;
select pg_temp.usuario('equipo');
select throws_ok(sql, '42501', null, 'el equipo no puede ' || que || ' de lo comercial') from ajenas where quien = 'equipo';
select pg_temp.usuario('comercial');
select throws_ok(sql, '42501', null, 'lo comercial no puede ' || que || ' del equipo') from ajenas where quien = 'comercial';

-- ─── Quien solo consulta lee y no escribe ──────────────────────────────────
select pg_temp.usuario('consulta');
select ok(pg_temp.contar(sql, pg_temp.id('eq')) > 0 and pg_temp.contar(sql, pg_temp.id('com')) > 0, 'consulta lee ' || que) from lecturas;
select lives_ok($$select public.admin_reporte_financiero(pg_temp.hoy())$$, 'consulta saca el reporte');
select throws_ok(sql, '42501', null, 'consulta no puede ' || que || ' (' || quien || ')') from ajenas;
select throws_ok($$select public.admin_guardar_plan(null, 'x', 'servicio', 'unica', pg_temp.id('eq'))$$, '42501', null, 'consulta no crea planes');
select throws_ok($$select public.admin_guardar_producto(null, 'x', null)$$, '42501', null, 'consulta no crea productos');
select throws_ok($$select public.guardar_bicicleta(null, pg_temp.id('fam'), null, '{"marca":"x","modelo":"y"}')$$, '42501', null, 'consulta no guarda bicicletas');
reset role;
insert into public.sesiones (id, tipo, titulo, categoria_ids, ubicacion_id, inicio, fin, creado_por)
values ('96100000-0000-4000-8000-000000000051', 'entrenamiento', 'Sesión áreas', array['e0000000-0000-4000-8000-000000000002']::uuid[],
  'e2000000-0000-4000-8000-000000000001', now() + interval '2 days', now() + interval '2 days 1 hour', 'd0000000-0000-4000-8000-000000000001');
set local role authenticated;
select pg_temp.usuario('consulta');
select throws_ok($$select public.guardar_cronograma('96100000-0000-4000-8000-000000000051', 0, 'Plan')$$, '42501', 'Tu cuenta solo consulta esta área.', 'consulta no escribe el plan de la sesión');

-- ─── El dinero no cruza de área ────────────────────────────────────────────
select pg_temp.usuario('ambas');
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('pago_eq'), pg_temp.id('cargo_com'), 100, gen_random_uuid())$$, 'P0001',
  'El pago y el cargo son de áreas distintas: el dinero del equipo no paga tienda ni taller, ni al revés.', 'ni con las dos áreas se aplica cruzado');
select is((public.admin_aplicar_saldo(pg_temp.id('cargo_com'), gen_random_uuid()) ->> 'aplicado_centavos')::int, 0, 'el saldo del equipo no cubre un cargo comercial');
select throws_ok($$select public.admin_registrar_pago(pg_temp.id('fam'), 100, pg_temp.hoy(), 'efectivo', null, gen_random_uuid())$$,
  'P0001', 'Elige el área: equipo o tienda y taller.', 'con dos áreas hay que elegir');
select pg_temp.guardar('suelto_eq', public.admin_registrar_pago(pg_temp.id('fam'), 700, pg_temp.hoy(), 'efectivo', null, gen_random_uuid(), null, pg_temp.id('eq')));
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('suelto_eq'), pg_temp.id('caja_com'), pg_temp.hoy(), gen_random_uuid())$$,
  'P0001', null, 'un pago del equipo no entra en una cuenta comercial');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago_eq'), 100, pg_temp.id('caja_com'), pg_temp.hoy(), 'x', gen_random_uuid())$$,
  'P0001', 'El dinero debe salir de una cuenta de la misma área.', 'ni se devuelve desde una cuenta comercial');
select pg_temp.usuario('comercial');
select pg_temp.guardar('emitido_com', public.admin_emitir_cargo(pg_temp.id('asig_com'), date_trunc('month', pg_temp.hoy() + 40)::date,
  (date_trunc('month', pg_temp.hoy() + 40) + interval '1 month - 1 day')::date, pg_temp.hoy() + 45, null, null, gen_random_uuid()));
select is(pg_temp.pendiente('emitido_com'), 4000, 'al emitir, el saldo a favor del equipo no se aplica a lo comercial');
select pg_temp.usuario('equipo');
select pg_temp.guardar('emitido_eq', public.admin_emitir_cargo(pg_temp.id('asig_eq'), date_trunc('month', pg_temp.hoy() + 40)::date,
  (date_trunc('month', pg_temp.hoy() + 40) + interval '1 month - 1 day')::date, pg_temp.hoy() + 45, null, null, gen_random_uuid()));
select is(pg_temp.pendiente('emitido_eq'), 0, 'y sí al cargo de su propia área');

-- Ni escribiendo las tablas como dueño de la base: claves foráneas compuestas.
reset role;
select throws_ok($$insert into public.aplicaciones_pago (area_id, pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
  values (pg_temp.id('eq'), pg_temp.id('pago_eq'), pg_temp.id('cargo_com'), 100, 'd0000000-0000-4000-8000-000000000004', gen_random_uuid())$$,
  '23503', null, 'no se inserta una aplicación cruzada con el área del pago');
select throws_ok($$insert into public.aplicaciones_pago (area_id, pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
  values (pg_temp.id('com'), pg_temp.id('pago_eq'), pg_temp.id('cargo_com'), 100, 'd0000000-0000-4000-8000-000000000004', gen_random_uuid())$$,
  '23503', null, 'ni con el área del cargo');
select throws_ok($$insert into public.movimientos_financieros (area_id, cuenta_id, tipo, fecha, concepto, importe_centavos, pago_id, registrado_por, clave_operacion)
  values (pg_temp.id('com'), pg_temp.id('caja_com'), 'ingreso', pg_temp.hoy(), 'x', 700, pg_temp.id('suelto_eq'), 'd0000000-0000-4000-8000-000000000004', gen_random_uuid())$$,
  '23503', null, 'ni un ingreso cruzado en caja');

-- ─── Comprobantes ──────────────────────────────────────────────────────────
insert into storage.objects (bucket_id, name, metadata)
select 'comprobantes-pagos', pg_temp.id('fam') || '/96100000-0000-4000-8000-00000000000' || n || '.pdf', '{"mimetype":"application/pdf","size":2048}'
from generate_series(1, 3) n;
create function pg_temp.enviar(p_n int, p_importe int, p_lineas jsonb, p_area uuid) returns uuid language sql as $$
  select pago_id from public.familia_enviar_comprobante('96100000-0000-4000-8000-0000000000c1', pg_temp.id('fam'),
    pg_temp.id('fam') || '/96100000-0000-4000-8000-00000000000' || p_n || '.pdf', 'c.pdf', p_importe, pg_temp.hoy(), 'AREA-C' || p_n, repeat('a', 64),
    case when p_lineas = '[]' then 'anticipo' else 'cargos' end, case when p_lineas = '[]' then p_importe else 0 end, p_lineas, null, gen_random_uuid(), p_area)
$$;
select throws_ok($$select pg_temp.enviar(1, 200, jsonb_build_array(
    jsonb_build_object('cargo_id', pg_temp.id('cargo_eq'), 'importe_centavos', 100), jsonb_build_object('cargo_id', pg_temp.id('cargo_com'), 'importe_centavos', 100)), null)$$,
  'P0001', 'Un comprobante no puede mezclar pagos al equipo con pagos a la tienda o el taller. Envía uno por cada transferencia.', 'un comprobante no mezcla áreas');
select throws_ok($$select pg_temp.enviar(1, 100, jsonb_build_array(jsonb_build_object('cargo_id', pg_temp.id('cargo_com'), 'importe_centavos', 100)), pg_temp.id('eq'))$$,
  'P0001', null, 'ni se envía al equipo para pagar un cargo comercial');
select pg_temp.guardar('comp_eq', pg_temp.enviar(2, 1234, '[]', pg_temp.id('eq')));
select results_eq($$select (x ->> 'otra_area')::boolean, x ->> 'motivo', x -> 'importe_centavos', x -> 'recibo_numero', x -> 'referencia'
    from jsonb_array_elements(privado.consultar_coincidencias(pg_temp.id('fam'), 'transferencia', 1234, pg_temp.hoy(), 'OTRA', repeat('a', 64), null, pg_temp.id('com'))) x$$,
  $$values (true, 'archivo', 'null'::jsonb, 'null'::jsonb, 'null'::jsonb)$$, 'el mismo archivo en otra área se avisa sin importe, recibo ni referencia');

-- ─── Emisión por área ──────────────────────────────────────────────────────
-- Los acuerdos de prueba rigen desde el día 1 para que este mes ya toque emitirlo.
reset role;
update public.tarifas set vigente_desde = date_trunc('month', privado.hoy())::date where plan_id in (pg_temp.id('plan_eq'), pg_temp.id('plan_com'));
update public.matricula_planes set vigente_desde = date_trunc('month', privado.hoy())::date where id in (pg_temp.id('asig_eq'), pg_temp.id('asig_com'));
insert into public.configuraciones_emision (plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
select p, date_trunc('month', privado.hoy())::date, true, date_trunc('month', privado.hoy())::date, 0, 4, 'revision', 'd0000000-0000-4000-8000-000000000004'
from unnest(array[pg_temp.id('plan_eq'), pg_temp.id('plan_com')]) p;
set local role authenticated;
select pg_temp.usuario('equipo');
select throws_ok($$select public.admin_guardar_configuracion_emision(pg_temp.id('plan_com'), pg_temp.hoy(), true, date_trunc('month', pg_temp.hoy())::date, 0, 4, 'revision')$$,
  '42501', null, 'el equipo no configura la emisión comercial');
select pg_temp.usuario('comercial');
select throws_ok($$select public.admin_vista_emision(pg_temp.hoy(), p_area => pg_temp.id('eq'))$$,
  '42501', null, 'lo comercial no ve la emisión del equipo');
select pg_temp.usuario('equipo');
select pg_temp.guardar('lote', public.admin_crear_lote_emision(pg_temp.hoy(), null, null, gen_random_uuid()));
select pg_temp.usuario('comercial');
select is(public.admin_procesar_lote(pg_temp.id('lote'), 100), 0, 'lo comercial no emite nada de un lote del equipo');
select pg_temp.usuario('equipo');
select public.admin_procesar_lote(pg_temp.id('lote'), 100);
reset role;
select is((select count(*)::int from public.cargos where plan_id = pg_temp.id('plan_com') and periodo_desde = date_trunc('month', pg_temp.hoy())::date), 0,
  'la emisión manual del equipo no emite planes comerciales');
select ok((select count(*) from public.cargos where plan_id = pg_temp.id('plan_eq') and periodo_desde = date_trunc('month', pg_temp.hoy())::date) = 1,
  'y sí los suyos');

-- ─── Invitaciones de personal ──────────────────────────────────────────────
set local role authenticated;
select pg_temp.usuario('comercial');
select pg_temp.guardar('inv', (select invitacion_id from public.invitar_personal('areas.mecanico@ejemplo.test', '{"rol":"mecanico","nombre":"Nuevo mecánico"}')));
select pg_temp.usuario('equipo');
select throws_ok($$select public.admin_cancelar_invitacion(pg_temp.id('inv'))$$, '42501', null, 'el equipo no cancela la invitación de un mecánico');
select pg_temp.usuario('comercial');
select lives_ok($$select public.admin_cancelar_invitacion(pg_temp.id('inv'))$$, 'quien lleva el taller sí');
reset role;

select * from finish();
rollback;
