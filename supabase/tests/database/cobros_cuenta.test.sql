-- T027 (PR C): pestaña Cobros y cuenta familiar. Solo la administración lee;
-- un cargo compartido se cuenta una vez y aparece en la cuenta de cada familia
-- vigente; al revocar un vínculo deja de aparecer; un cargo sin familia vigente
-- se señala. Los totales cubren todo el filtro y coinciden con una consulta
-- independiente y con saldos_familias; las páginas no repiten ni pierden filas,
-- también con volumen. Todo se deshace al final.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.id(p_nombre text) returns uuid language sql stable as $$ select current_setting('t27c.' || p_nombre)::uuid $$;
create function pg_temp.guardar(p_nombre text, p_valor text) returns text language sql as $$ select set_config('t27c.' || p_nombre, p_valor, true) $$;
-- Identificadores de las filas de todas las páginas, en orden.
create function pg_temp.paginas(p_texto text, p_familia uuid, p_limite int, p_vencidos boolean default false, p_saldados boolean default false)
returns uuid[] language plpgsql as $$
declare v_ids uuid[] := '{}'; v_desde int := 0; v jsonb;
begin
  loop
    v := public.admin_cobros(p_texto, p_familia, p_vencidos, false, null, p_saldados, p_limite, v_desde);
    exit when jsonb_array_length(v -> 'filas') = 0;
    v_ids := v_ids || array(select (f ->> 'cargo_id')::uuid from jsonb_array_elements(v -> 'filas') f);
    v_desde := v_desde + p_limite;
  end loop;
  return v_ids;
end $$;
create function pg_temp.saldo_libre(p text) returns integer language sql stable security definer as $$ select privado.saldo_libre(pg_temp.id(p), '0a000000-0000-4000-8000-000000000001') $$;
create function pg_temp.dato(p jsonb, p_clave text) returns bigint language sql immutable as $$ select (p ->> p_clave)::bigint $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ─── Datos ficticios ────────────────────────────────────────────────────────
-- Uno y Dos comparten a Caro; Ajena tiene a Beto y un usuario propio; Hugo
-- perdió su único vínculo. Uno además tiene un pedido de la tienda.
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '97280000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 't27c.ajena@ejemplo.test', now(), now());
select pg_temp.guardar(n, v) from (values
  ('uno', '97280000-0000-4000-8000-0000000000f1'), ('dos', '97280000-0000-4000-8000-0000000000f2'), ('ajena', '97280000-0000-4000-8000-0000000000f3'),
  ('ana', '97280000-0000-4000-8000-0000000000a1'), ('caro', '97280000-0000-4000-8000-0000000000a2'),
  ('beto', '97280000-0000-4000-8000-0000000000a3'), ('hugo', '97280000-0000-4000-8000-0000000000a4'),
  ('plan', '97280000-0000-4000-8000-0000000000b1'), ('admin', 'd0000000-0000-4000-8000-000000000004')) v (n, v);
insert into public.familias (id, nombre) values (pg_temp.id('uno'), 'Familia Tecobro Uno'), (pg_temp.id('dos'), 'Familia Tecobro Dos'), (pg_temp.id('ajena'), 'Familia Tecobro Ajena');
insert into public.familia_miembros (familia_id, user_id) values (pg_temp.id('ajena'), '97280000-0000-4000-8000-000000000001');
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select pg_temp.id(n), initcap(n), 'Tecobro', (select id from public.categorias where nombre = 'Prueba Juvenil') from unnest(array['ana', 'caro', 'beto', 'hugo']) n;
insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde, revocado_en) values
  (pg_temp.id('uno'), pg_temp.id('ana'), '2024-01-01', null), (pg_temp.id('uno'), pg_temp.id('caro'), '2024-01-01', null),
  (pg_temp.id('dos'), pg_temp.id('caro'), '2024-01-01', null), (pg_temp.id('ajena'), pg_temp.id('beto'), '2024-01-01', null),
  (pg_temp.id('dos'), pg_temp.id('hugo'), '2024-01-01', '2024-06-01');
insert into public.matriculas (id, alumno_id)
select ('97280000-0000-4000-8000-0000000000e' || k)::uuid, pg_temp.id(n)
from (values (1, 'ana'), (2, 'caro'), (3, 'beto'), (4, 'hugo')) v (k, n);
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values (pg_temp.id('plan'), 'Plan Tecobro', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select ('97280000-0000-4000-8000-0000000000c' || k)::uuid, ('97280000-0000-4000-8000-0000000000e' || k)::uuid, pg_temp.id('plan'), '2024-01-01' from generate_series(1, 4) k;

-- Cargos: el vencimiento del primero de Ana es antiguo, el último es futuro.
create function pg_temp.cargo(p_nombre text, p_k int, p_desde date, p_vence date, p_importe int) returns text language plpgsql as $$
declare v_id uuid;
begin
  insert into public.cargos (area_id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
    modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
  select '0a000000-0000-4000-8000-000000000001'::uuid, m.id, m.alumno_id, ('97280000-0000-4000-8000-0000000000c' || p_k)::uuid, pg_temp.id('plan'), 'Plan Tecobro', p_desde,
    (p_desde + interval '1 month - 1 day')::date, p_vence, 'manual', 'Dato ficticio', p_importe, pg_temp.id('admin'), gen_random_uuid()
  from public.matriculas m where m.id = ('97280000-0000-4000-8000-0000000000e' || p_k)::uuid
  returning id into v_id;
  return pg_temp.guardar(p_nombre, v_id::text);
end $$;
select pg_temp.cargo('ana1', 1, '2024-01-01', '2024-01-05', 5000);
select pg_temp.cargo('ana2', 1, '2024-02-01', '2024-02-05', 5000);
select pg_temp.cargo('ana3', 1, '2024-03-01', '2024-03-05', 5000);
select pg_temp.cargo('anafut', 1, (privado.hoy() + 40 - extract(day from privado.hoy() + 40)::int + 1), (privado.hoy() + 45), 5000);
select pg_temp.cargo('caro1', 2, '2024-01-01', '2024-01-05', 4000);
select pg_temp.cargo('caro2', 2, '2024-02-01', '2024-02-05', 4000);
select pg_temp.cargo('beto1', 3, '2024-01-01', '2024-01-05', 3000);
select pg_temp.cargo('hugo1', 4, '2024-01-01', '2024-01-05', 2000);
update public.cargos set anulado_en = now(), anulado_por = pg_temp.id('admin'), motivo_anulacion = 'Ficticio' where id = pg_temp.id('ana3');
-- Pedido de la tienda de Uno.
insert into public.pedidos (area_id, id, familia_id, total_centavos, reserva_vence_en, confirmado_por, clave_operacion)
values ('0a000000-0000-4000-8000-000000000002', '97280000-0000-4000-8000-0000000000d1', pg_temp.id('uno'), 1500, now() + interval '3 days', pg_temp.id('admin'), gen_random_uuid());
insert into public.cargos (area_id, id, familia_id, pedido_id, origen, plan_nombre, periodo_desde, periodo_hasta, vence_el, modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
values ('0a000000-0000-4000-8000-000000000002', '97280000-0000-4000-8000-0000000000d2', pg_temp.id('uno'), '97280000-0000-4000-8000-0000000000d1', 'tienda', 'Tienda', '2024-03-10', '2024-03-10', '2024-03-12', 'manual', 'Pedido', 1500, pg_temp.id('admin'), gen_random_uuid());

-- Pagos validados de Uno: ana1 pagado completo, ana2 a medias (con una
-- corrección), y 700 de saldo a favor. Un comprobante en revisión y uno observado.
insert into public.pagos (id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, estado, registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion, area_id)
values ('97280000-0000-4000-8000-000000000101', pg_temp.id('uno'), 'administracion', 'transferencia', 8200, 8200, '2024-02-10', 'validado', pg_temp.id('admin'), pg_temp.id('admin'), now(), 728000001, gen_random_uuid(), '0a000000-0000-4000-8000-000000000001');
insert into public.aplicaciones_pago (id, pago_id, cargo_id, importe_centavos, creado_por, clave_operacion) values
  ('97280000-0000-4000-8000-000000000201', '97280000-0000-4000-8000-000000000101', pg_temp.id('ana1'), 5000, pg_temp.id('admin'), gen_random_uuid()),
  ('97280000-0000-4000-8000-000000000202', '97280000-0000-4000-8000-000000000101', pg_temp.id('ana2'), 3000, pg_temp.id('admin'), gen_random_uuid());
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, creado_por, clave_operacion) values
  ('97280000-0000-4000-8000-000000000101', pg_temp.id('ana2'), -3000, '97280000-0000-4000-8000-000000000202', 'Corrección ficticia', pg_temp.id('admin'), gen_random_uuid());
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion) values
  ('97280000-0000-4000-8000-000000000101', pg_temp.id('ana2'), 2500, pg_temp.id('admin'), gen_random_uuid());
insert into public.pagos (familia_id, origen, medio, importe_declarado_centavos, fecha_pago, estado, registrado_por, clave_operacion, observacion, revisado_por, revisado_en, area_id)
values (pg_temp.id('uno'), 'administracion', 'transferencia', 1200, '2024-03-01', 'en_revision', pg_temp.id('admin'), gen_random_uuid(), null, null, null, '0a000000-0000-4000-8000-000000000001'),
  (pg_temp.id('uno'), 'administracion', 'transferencia', 900, '2024-03-02', 'observado', pg_temp.id('admin'), gen_random_uuid(), 'Falta la referencia', pg_temp.id('admin'), now(), '0a000000-0000-4000-8000-000000000001');

-- ─── Acceso ─────────────────────────────────────────────────────────────────
set local role anon;
select throws_ok($$ select public.admin_cobros() $$, '42501', null, 'Sin sesión no se leen los cobros');
set local role authenticated;
select pg_temp.como('97280000-0000-4000-8000-000000000001');
select throws_ok($$ select public.admin_cobros() $$, '42501', null, 'Una familia no lee los cobros globales');
select throws_ok($$ select public.admin_cobros(p_familia := pg_temp.id('ajena')) $$, '42501', null, 'Ni siquiera los de su propia cuenta por esta vía');
select throws_ok($$ select public.admin_cuenta_familia(pg_temp.id('ajena')) $$, '42501', null, 'Una familia no lee la cabecera de una cuenta');
select pg_temp.como('d0000000-0000-4000-8000-000000000004');
select throws_ok($$ select public.admin_cobros(p_origen := 'otro') $$, 'P0001', 'Elige un origen válido.', 'El origen se valida');
select throws_ok($$ select public.admin_cuenta_familia('97280000-0000-4000-8000-0000000000ff') $$, 'P0001', 'No existe esa familia.', 'Una familia inexistente se rechaza');

-- ─── Vista global ───────────────────────────────────────────────────────────
select pg_temp.guardar('g', public.admin_cobros('tecobro')::text);
select is(pg_temp.dato(current_setting('t27c.g')::jsonb, 'total'), 7::bigint, 'Siete cargos por cobrar: el compartido una sola vez; ni el pagado ni el anulado');
select is(pg_temp.dato(current_setting('t27c.g')::jsonb, 'pendiente_centavos'), (2500 + 5000 + 4000 + 4000 + 3000 + 2000 + 1500)::bigint,
  'El pendiente total suma cada cargo una vez, con la corrección descontada');
select is(pg_temp.dato(current_setting('t27c.g')::jsonb, 'vencido_centavos'), (2500 + 4000 + 4000 + 3000 + 2000 + 1500)::bigint, 'Lo vencido excluye el cargo futuro');
select is((select count(*)::int from jsonb_array_elements(current_setting('t27c.g')::jsonb -> 'filas') f where f ->> 'cargo_id' = pg_temp.id('caro1')::text), 1,
  'El cargo compartido es una sola fila');
select is((select jsonb_array_length(f -> 'familias') from jsonb_array_elements(current_setting('t27c.g')::jsonb -> 'filas') f where f ->> 'cargo_id' = pg_temp.id('caro1')::text), 2,
  'y nombra a sus dos familias');
select is((select f -> 'familias' from jsonb_array_elements(current_setting('t27c.g')::jsonb -> 'filas') f where f ->> 'cargo_id' = pg_temp.id('hugo1')::text), '[]'::jsonb,
  'Un cargo sin vínculo vigente queda sin familia para señalarlo');
select is((select array_agg(f ->> 'cargo_id' order by n) from jsonb_array_elements(current_setting('t27c.g')::jsonb -> 'filas') with ordinality x (f, n)),
  array(select c.id::text from public.cargos c where c.id in (pg_temp.id('ana2'), pg_temp.id('anafut'), pg_temp.id('caro1'), pg_temp.id('caro2'), pg_temp.id('beto1'), pg_temp.id('hugo1'), '97280000-0000-4000-8000-0000000000d2')
    order by c.vence_el, c.emitido_en, c.id),
  'Orden estable: vencimiento, emisión e identificador');
select is((select (f ->> 'dias_vencido')::int from jsonb_array_elements(current_setting('t27c.g')::jsonb -> 'filas') f where f ->> 'cargo_id' = pg_temp.id('beto1')::text),
  (current_setting('t27c.g')::jsonb ->> 'hoy')::date - date '2024-01-05', 'Días vencidos contados desde hoy en Quito');
select is((select (f ->> 'aplicado_centavos')::int from jsonb_array_elements(current_setting('t27c.g')::jsonb -> 'filas') f where f ->> 'cargo_id' = pg_temp.id('ana2')::text), 2500,
  'Lo aplicado es la suma vigente de aplicaciones y correcciones');

-- Búsqueda por familia, por alumno y por pedido.
select is(pg_temp.dato(public.admin_cobros('tecobro dos'), 'total'), 2::bigint, 'Buscar una familia encuentra los cargos de su alumno compartido');
select is(pg_temp.dato(public.admin_cobros('beto tecobro'), 'total'), 1::bigint, 'Buscar un alumno, en cualquier orden y sin tildes');
select is(pg_temp.dato(public.admin_cobros('P-' || lpad((select numero::text from public.pedidos where id = '97280000-0000-4000-8000-0000000000d1'), 6, '0')), 'total'), 1::bigint,
  'Buscar el número de pedido');
-- Filtros combinados.
select is(pg_temp.dato(public.admin_cobros('tecobro', p_vencidos := true), 'total'), 6::bigint, 'Vencidos');
select is(pg_temp.dato(public.admin_cobros('tecobro', p_parciales := true), 'total'), 1::bigint, 'Con pago parcial: solo ana2');
select is(pg_temp.dato(public.admin_cobros('tecobro', p_origen := 'tienda'), 'total'), 1::bigint, 'Origen tienda');
select is(pg_temp.dato(public.admin_cobros('tecobro', p_origen := 'academia', p_vencidos := true, p_parciales := true), 'total'), 1::bigint, 'Filtros combinados');
select is(pg_temp.dato(public.admin_cobros('tecobro', p_saldados := true), 'total'), 2::bigint, 'Pagados y anulados en su propia lista');
select is(pg_temp.dato(public.admin_cobros('nadie-coincide-tecobro'), 'total'), 0::bigint, 'Sin coincidencias: total cero');
select is(public.admin_cobros('nadie-coincide-tecobro') -> 'filas', '[]'::jsonb, 'y lista vacía');

-- ─── Cuenta de cada familia ─────────────────────────────────────────────────
select is(pg_temp.dato(public.admin_cobros(p_familia := pg_temp.id('uno')), 'total'), 5::bigint, 'Uno: ana2, anafut, caro1, caro2 y su pedido');
select is(pg_temp.dato(public.admin_cobros(p_familia := pg_temp.id('dos')), 'total'), 2::bigint, 'Dos: solo los de Caro, no los de Ana ni el de Hugo revocado');
select is(pg_temp.dato(public.admin_cobros(p_familia := pg_temp.id('ajena')), 'total'), 1::bigint, 'Ajena: solo Beto');
select is(pg_temp.dato(public.admin_cobros(p_familia := pg_temp.id('uno'), p_origen := 'tienda'), 'total'), 1::bigint, 'El pedido queda en su familia');
-- Conciliación: la deuda de cada cuenta coincide con saldos_familias.
select is(
  (select array_agg(pg_temp.dato(public.admin_cobros(p_familia := f.id, p_limite := 1), 'pendiente_centavos') order by f.nombre) from public.familias f where f.nombre like 'Familia Tecobro%'),
  (select array_agg(s.pendiente_alumnos order by f.nombre) from public.saldos_familias() s join public.familias f on f.id = s.familia_id where f.nombre like 'Familia Tecobro%'),
  'La deuda de cada cuenta coincide con saldos_familias');

select pg_temp.guardar('cu', public.admin_cuenta_familia(pg_temp.id('uno'))::text);
select pg_temp.guardar('uno_deuda', public.admin_cobros(p_familia := pg_temp.id('uno'), p_limite := 1)::text);
select is(pg_temp.dato(current_setting('t27c.cu')::jsonb, 'credito_centavos'), 700::bigint, 'Saldo a favor: lo validado sin aplicar');
select is(pg_temp.dato(current_setting('t27c.cu')::jsonb, 'credito_centavos'), pg_temp.saldo_libre('uno')::bigint, 'igual que el saldo libre del cobro');
select is(pg_temp.dato(current_setting('t27c.cu')::jsonb, 'en_revision_centavos'), 1200::bigint, 'En revisión: lo declarado, separado de la deuda');
select is(pg_temp.dato(current_setting('t27c.cu')::jsonb, 'observados'), 1::bigint, 'Los observados se cuentan aparte');
select is((select (a ->> 'compartido')::boolean from jsonb_array_elements(current_setting('t27c.cu')::jsonb -> 'alumnos') a where a ->> 'id' = pg_temp.id('caro')::text), true,
  'El alumno compartido se señala');
select is((select (a ->> 'compartido')::boolean from jsonb_array_elements(current_setting('t27c.cu')::jsonb -> 'alumnos') a where a ->> 'id' = pg_temp.id('ana')::text), false, 'el propio no');

-- La consulta de saldo por WhatsApp (sin red) da lo mismo que la cuenta.
reset role;
insert into public.familia_miembros (familia_id, user_id) values (pg_temp.id('uno'), '97280000-0000-4000-8000-000000000001');
insert into public.wa_contactos (id, familia_id, user_id, telefono)
values ('97280000-0000-4000-8000-000000000c01', pg_temp.id('uno'), '97280000-0000-4000-8000-000000000001', '+598970002801');
insert into public.wa_consentimientos (contacto_id, finalidad, otorgado, origen, actor, texto_version)
values ('97280000-0000-4000-8000-000000000c01', 'consultas', true, 'portal', '97280000-0000-4000-8000-000000000001', 'C1');
select is((select sum((x ->> 'pendiente')::bigint)::bigint from jsonb_array_elements(public.servicio_wa_bot_consulta('+598970002801', 'saldo', null, now()) -> 'datos') x),
  pg_temp.dato(current_setting('t27c.uno_deuda')::jsonb, 'pendiente_centavos'), 'WhatsApp: el pendiente coincide con la cuenta');
select is((select sum((x ->> 'a_favor')::bigint)::bigint from jsonb_array_elements(public.servicio_wa_bot_consulta('+598970002801', 'saldo', null, now()) -> 'datos') x), 700::bigint, 'WhatsApp: el saldo a favor coincide');
select is((select sum((x ->> 'vencidos')::bigint)::bigint from jsonb_array_elements(public.servicio_wa_bot_consulta('+598970002801', 'saldo', null, now()) -> 'datos') x),
  pg_temp.dato(public.admin_cobros(p_familia := pg_temp.id('uno'), p_vencidos := true), 'total'), 'WhatsApp: los vencidos coinciden');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000004');

-- Revocar un vínculo saca el cargo de esa cuenta, sin tocar la otra ni el total global.
reset role;
update public.familia_alumnos set revocado_en = now() - interval '1 minute' where familia_id = pg_temp.id('dos') and alumno_id = pg_temp.id('caro');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000004');
select is(pg_temp.dato(public.admin_cobros(p_familia := pg_temp.id('dos')), 'total'), 0::bigint, 'Tras revocar, Dos ya no ve los cargos de Caro');
select is(pg_temp.dato(public.admin_cobros(p_familia := pg_temp.id('uno')), 'total'), 5::bigint, 'Uno los conserva');
select is(pg_temp.dato(public.admin_cobros('tecobro'), 'total'), 7::bigint, 'y el total global no cambia');
select is((select jsonb_array_length(f -> 'familias') from jsonb_array_elements(public.admin_cobros('tecobro') -> 'filas') f where f ->> 'cargo_id' = pg_temp.id('caro1')::text), 1,
  'El cargo ya nombra solo a Uno');
select is(public.admin_cuenta_familia(pg_temp.id('dos')) -> 'alumnos', '[]'::jsonb, 'Dos queda sin alumnos vigentes');

-- ─── Páginas ────────────────────────────────────────────────────────────────
select is(pg_temp.paginas('tecobro', null, 2), pg_temp.paginas('tecobro', null, 100), 'Por páginas de 2 se recorre lo mismo y en el mismo orden');
select is(pg_temp.dato(public.admin_cobros('tecobro', p_limite := 2, p_desplazamiento := 4), 'total'), 7::bigint, 'El total no depende de la página');
select is(public.admin_cobros('tecobro', p_limite := 2, p_desplazamiento := 400) -> 'filas', '[]'::jsonb, 'Una página fuera de rango vuelve vacía con el total real');
select is(jsonb_array_length(public.admin_cobros(p_limite := 5000) -> 'filas') <= 100, true, 'El límite se acota a 100');

-- ─── Volumen: 200 alumnos con 6 cargos, aplicaciones y correcciones ─────────
reset role;
insert into public.familias (id, nombre)
select ('97281000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, 'Familia Volcobro ' || i from generate_series(1, 120) i;
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select ('97282000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, 'Alumno ' || i, 'Volcobro', (select id from public.categorias where nombre = 'Prueba Juvenil') from generate_series(1, 200) i;
-- Cada alumno en una familia; los 40 primeros, también en la siguiente (compartidos); los 10 últimos, revocados.
insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde, revocado_en)
select ('97281000-0000-4000-8000-' || lpad(to_hex(1 + (i - 1) % 120), 12, '0'))::uuid, ('97282000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, '2024-01-01',
  case when i > 190 then '2024-06-01'::timestamptz end from generate_series(1, 200) i;
insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde)
select ('97281000-0000-4000-8000-' || lpad(to_hex(1 + i % 120), 12, '0'))::uuid, ('97282000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, '2024-01-01' from generate_series(1, 40) i;
insert into public.matriculas (id, alumno_id)
select ('97283000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, ('97282000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid from generate_series(1, 200) i;
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select ('97284000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, ('97283000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, pg_temp.id('plan'), '2024-01-01' from generate_series(1, 200) i;
insert into public.cargos (area_id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el, modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, ('97283000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, ('97282000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid,
  ('97284000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, pg_temp.id('plan'), 'Plan Tecobro', make_date(2024, m, 1), (make_date(2024, m, 1) + interval '1 month - 1 day')::date,
  -- Muchos comparten vencimiento, para probar el desempate.
  make_date(2024, m, 5), 'manual', 'Dato ficticio', 1000 + (i % 9) * 250, pg_temp.id('admin'), gen_random_uuid()
from generate_series(1, 200) i, generate_series(1, 6) m;
insert into public.pagos (area_id, id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, estado, registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, ('97285000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, ('97281000-0000-4000-8000-' || lpad(to_hex(1 + (i - 1) % 120), 12, '0'))::uuid, 'administracion', 'efectivo',
  6000, 6000, '2024-07-01', 'validado', pg_temp.id('admin'), pg_temp.id('admin'), now(), 728100000 + i, gen_random_uuid() from generate_series(1, 200) i;
-- Cada pago: completo al primer mes, 400 al segundo (parcial) y, en la mitad, corregido.
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select ('97285000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, c.id, case when c.periodo_desde = '2024-01-01' then c.importe_centavos else 400 end, pg_temp.id('admin'), gen_random_uuid()
from generate_series(1, 200) i join public.cargos c on c.alumno_id = ('97282000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid and c.periodo_desde in ('2024-01-01', '2024-02-01');
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, creado_por, clave_operacion)
select a.pago_id, a.cargo_id, -a.importe_centavos, a.id, 'Corrección ficticia', pg_temp.id('admin'), gen_random_uuid()
from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id join public.alumnos al on al.id = c.alumno_id
where al.apellidos = 'Volcobro' and c.periodo_desde = '2024-02-01' and substr(al.nombres, 8)::int % 2 = 0;
-- Como haría el autovacuum en una base real tras una carga.
analyze public.cargos, public.aplicaciones_pago, public.familia_alumnos, public.familias, public.alumnos, public.pagos;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000004');

select ok((select count(*) from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id join public.alumnos al on al.id = c.alumno_id where al.apellidos = 'Volcobro')
  + (select count(*) from public.cargos c join public.alumnos al on al.id = c.alumno_id where al.apellidos = 'Volcobro') > 1000, 'Más de mil operaciones de volumen');
-- Totales frente a una consulta independiente por cargo.
select is(pg_temp.dato(public.admin_cobros('volcobro'), 'total'),
  (select count(*) from public.cargos c join public.alumnos al on al.id = c.alumno_id
   where al.apellidos = 'Volcobro' and c.importe_centavos > (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id)),
  'Volumen: cuenta de cargos abiertos igual a la consulta independiente');
select is(pg_temp.dato(public.admin_cobros('volcobro'), 'pendiente_centavos'),
  (select sum(c.importe_centavos - (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id))::bigint
   from public.cargos c join public.alumnos al on al.id = c.alumno_id where al.apellidos = 'Volcobro'),
  'Volumen: pendiente igual a la consulta independiente');
select is(pg_temp.dato(public.admin_cobros('volcobro', p_parciales := true), 'total'), 100::bigint, 'Volumen: 100 parciales (los no corregidos)');
select is(pg_temp.dato(public.admin_cobros('volcobro', p_saldados := true), 'total'), 200::bigint, 'Volumen: 200 pagados');
select is((select count(distinct x) from unnest(pg_temp.paginas('volcobro', null, 25)) x)::int, (select cardinality(pg_temp.paginas('volcobro', null, 25))),
  'Volumen: las páginas de 25 no repiten filas');
select is(cardinality(pg_temp.paginas('volcobro', null, 25))::bigint, pg_temp.dato(public.admin_cobros('volcobro'), 'total'), 'ni pierden ninguna');
select is(pg_temp.paginas('volcobro', null, 25), pg_temp.paginas('volcobro', null, 100), 'y el orden no depende del tamaño de página');
select is(
  (select sum(pg_temp.dato(public.admin_cobros(p_familia := f.id, p_limite := 1), 'pendiente_centavos'))::bigint from public.familias f where f.nombre like 'Familia Volcobro%'),
  (select sum(s.pendiente_alumnos)::bigint from public.saldos_familias() s join public.familias f on f.id = s.familia_id where f.nombre like 'Familia Volcobro%'),
  'Volumen: la suma por cuentas coincide con saldos_familias (los compartidos cuentan en cada familia)');
select is(
  (select sum(pg_temp.dato(public.admin_cobros(p_familia := f.id, p_limite := 1), 'pendiente_centavos'))::bigint from public.familias f where f.nombre like 'Familia Volcobro%')
    - pg_temp.dato(public.admin_cobros('volcobro'), 'pendiente_centavos'),
  (select sum(c.importe_centavos - (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id))::bigint
   from public.cargos c join public.alumnos al on al.id = c.alumno_id where al.apellidos = 'Volcobro' and substr(al.nombres, 8)::int <= 40)
  - (select sum(c.importe_centavos - (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id))::bigint
   from public.cargos c join public.alumnos al on al.id = c.alumno_id where al.apellidos = 'Volcobro' and substr(al.nombres, 8)::int > 190),
  'Volumen: la vista global cuenta una vez lo compartido y conserva lo revocado sin familia');
select is((select count(*)::int from jsonb_array_elements(public.admin_cobros('volcobro', p_limite := 100, p_desplazamiento := 0) -> 'filas') f
  where f -> 'familias' = '[]'::jsonb), (select count(*)::int from jsonb_array_elements(public.admin_cobros('volcobro', p_limite := 100) -> 'filas') f
  where (f ->> 'alumno') ~ 'Alumno (19[1-9]|200) Volcobro'), 'Volumen: los alumnos revocados salen sin familia');

select * from finish();
rollback;
