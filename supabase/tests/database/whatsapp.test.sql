-- T025: canal de WhatsApp. Permisos y RLS, vínculo con código de un solo uso,
-- autorizaciones, reglas, cola con revalidación al enviar, presupuesto,
-- estados del webhook fuera de orden, conciliación, bot y depuración.
-- Datos ficticios con números +598…, tarifas propias de ese prefijo y una
-- fecha de 2030 para que el libro de presupuesto empiece vacío. Todo se
-- deshace al final.
begin;
create extension if not exists pgtap with schema extensions;
select plan(114);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
grant execute on function pg_temp.como(text) to authenticated, anon;

create function pg_temp.h(p_tel text, p_codigo text) returns text language sql immutable as $$
  select encode(sha256(convert_to(p_tel || ':' || p_codigo, 'UTF8')), 'hex')
$$;
grant execute on function pg_temp.h(text, text) to authenticated;

-- ─── Datos ─────────────────────────────────────────────────────────────────
-- F1 (Andrade como responsable) con dos alumnos y dos cargos; F2 (Benítez) con
-- un alumno y un cargo; F3 comparte número con F2.
insert into public.familias (id, nombre) values
  ('9e000000-0000-4000-8000-0000000000f1', 'Familia Wa Uno'),
  ('9e000000-0000-4000-8000-0000000000f2', 'Familia Wa Dos'),
  ('9e000000-0000-4000-8000-0000000000f3', 'Familia Wa Tres');
insert into public.familia_miembros (familia_id, user_id, vigente_desde) values
  ('9e000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000001', '2026-01-01'),
  ('9e000000-0000-4000-8000-0000000000f2', 'b0000000-0000-4000-8000-000000000001', '2026-01-01'),
  ('9e000000-0000-4000-8000-0000000000f3', 'b0000000-0000-4000-8000-000000000001', '2026-01-01');
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select ('9e000000-0000-4000-8000-0000000000a' || n)::uuid, (array['Ana', 'Beto', 'Ciro'])[n], 'Wa', (select id from public.categorias order by orden limit 1)
from generate_series(1, 3) n;
insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde) values
  ('9e000000-0000-4000-8000-0000000000f1', '9e000000-0000-4000-8000-0000000000a1', '2026-01-01'),
  ('9e000000-0000-4000-8000-0000000000f1', '9e000000-0000-4000-8000-0000000000a2', '2026-01-01'),
  ('9e000000-0000-4000-8000-0000000000f2', '9e000000-0000-4000-8000-0000000000a3', '2026-01-01');
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('9e000000-0000-4000-8000-0000000000b1', 'Plan Wa', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.matriculas (id, alumno_id, fecha_alta)
select ('9e000000-0000-4000-8000-0000000000c' || n)::uuid, ('9e000000-0000-4000-8000-0000000000a' || n)::uuid, '2026-01-01'
from generate_series(1, 3) n;
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select ('9e000000-0000-4000-8000-0000000000d' || n)::uuid, ('9e000000-0000-4000-8000-0000000000c' || n)::uuid, '9e000000-0000-4000-8000-0000000000b1', '2026-01-01'
from generate_series(1, 3) n;
insert into public.cargos (area_id, id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
  modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, ('9e000000-0000-4000-8000-0000000000e' || n)::uuid, ('9e000000-0000-4000-8000-0000000000c' || n)::uuid,
  ('9e000000-0000-4000-8000-0000000000a' || n)::uuid, ('9e000000-0000-4000-8000-0000000000d' || n)::uuid,
  '9e000000-0000-4000-8000-0000000000b1', 'Plan Wa', '2030-06-01', '2030-06-30', '2030-06-20',
  'manual', 'Dato ficticio', 4500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from generate_series(1, 3) n;
-- Tarifas de prueba propias del prefijo +598: los números de la prueba no son de Ecuador.
insert into public.wa_tarifas (mercado, prefijo, categoria, micros, vigente_desde, fuente_url, verificada_en, nota) values
  ('Prueba SQL', '+598', 'service', 0, '2030-01-01', 'https://business.whatsapp.com/products/platform-pricing', '2026-12-20', 'Dato de prueba'),
  ('Prueba SQL', '+598', 'utility', 11300, '2030-01-01', 'https://business.whatsapp.com/products/platform-pricing', '2026-12-20', 'Dato de prueba');

-- ─── Modos y permisos ──────────────────────────────────────────────────────
select throws_ok($$update public.wa_configuracion set modo = 'produccion'$$, '23514', null, 'el modo producción no existe en la base');

set local role anon;
select throws_ok($$select count(*) from public.wa_envios$$, '42501', null, 'una sesión anónima no lee la cola');
select throws_ok($$select public.familia_wa_baja('9e000000-0000-4000-8000-000000000000')$$, '42501', null, 'ni llama a funciones de familia');
reset role;

set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.wa_envios), 0, 'una familia no ve la cola');
select is((select count(*)::int from public.wa_configuracion), 0, 'ni la configuración');
select throws_ok($$select * from public.servicio_wa_tomar(1)$$, '42501', null, 'ni toma envíos');
select throws_ok($$select public.servicio_wa_bot_identidad('+598980000001')$$, '42501', null, 'ni consulta como el bot');
select throws_ok($$select public.admin_wa_pausar(true, 'x')$$, '42501', null, 'ni pausa el canal');
select throws_ok($$select count(*) from public.wa_desafios$$, '42501', null, 'ni lee los desafíos');

-- ─── Vínculo con código ────────────────────────────────────────────────────
select isnt(public.familia_wa_crear_desafio('9e000000-0000-4000-8000-0000000000f1', '+598980000001', array['cobros', 'consultas'], pg_temp.h('+598980000001', '111111')),
  null, 'la familia pide un código para su número');
select throws_ok($$select public.familia_wa_crear_desafio('9e000000-0000-4000-8000-0000000000f2', '+598980000009', array['cobros'], repeat('a', 64))$$,
  '42501', null, 'no para otra familia');
select throws_ok($$select public.familia_wa_crear_desafio('9e000000-0000-4000-8000-0000000000f1', '0991234567', array['cobros'], repeat('a', 64))$$,
  'P0001', null, 'el número va en E.164');
select throws_ok($$select public.familia_wa_crear_desafio('9e000000-0000-4000-8000-0000000000f1', '+598980000002', array['spam'], repeat('a', 64))$$,
  'P0001', null, 'solo tipos de mensaje conocidos');
select public.familia_wa_crear_desafio('9e000000-0000-4000-8000-0000000000f1', '+59898000000' || n, array['cobros'], repeat('b', 64)) from generate_series(2, 5) n;
select throws_ok($$select public.familia_wa_crear_desafio('9e000000-0000-4000-8000-0000000000f1', '+598980000006', array['cobros'], repeat('c', 64))$$,
  'P0001', 'Pediste demasiados códigos. Espera una hora e inténtalo de nuevo.', 'máximo cinco códigos por hora y cuenta');
reset role;

select is(public.servicio_wa_verificar_codigo('+598980000001', pg_temp.h('+598980000001', '999999')), 'incorrecto', 'un código equivocado no vincula');
select is((select intentos from public.wa_desafios where telefono = '+598980000001'), 1, 'y cuenta un intento');
select is(public.servicio_wa_verificar_codigo('+598980000077', pg_temp.h('+598980000077', '111111')), 'incorrecto', 'el código vale solo desde el número indicado');
select is(public.servicio_wa_verificar_codigo('+598980000001', pg_temp.h('+598980000001', '111111')), 'verificado', 'el código correcto desde ese número vincula');
select is(public.servicio_wa_verificar_codigo('+598980000001', pg_temp.h('+598980000001', '111111')), 'usado', 'el código es de un solo uso');
select results_eq($$select finalidad, otorgado, origen from public.wa_consentimientos c join public.wa_contactos k on k.id = c.contacto_id
    where k.telefono = '+598980000001' order by finalidad$$,
  $$values ('cobros'::text, true, 'portal'::text), ('consultas', true, 'portal')$$, 'las autorizaciones pedidas en el portal quedan registradas');
-- Vencido y anulado por intentos.
insert into public.wa_desafios (familia_id, user_id, telefono, codigo_hash, finalidades, creado_en, expira_en)
values ('9e000000-0000-4000-8000-0000000000f2', 'b0000000-0000-4000-8000-000000000001', '+598980000010', pg_temp.h('+598980000010', '222222'),
  array['cobros'], now() - interval '1 hour', now() - interval '45 minutes');
select is(public.servicio_wa_verificar_codigo('+598980000010', pg_temp.h('+598980000010', '222222')), 'vencido', 'un código vencido no vincula');
insert into public.wa_desafios (familia_id, user_id, telefono, codigo_hash, finalidades, expira_en)
values ('9e000000-0000-4000-8000-0000000000f2', 'b0000000-0000-4000-8000-000000000001', '+598980000011', pg_temp.h('+598980000011', '333333'),
  array['cobros', 'consultas'], now() + interval '15 minutes');
select public.servicio_wa_verificar_codigo('+598980000011', pg_temp.h('+598980000011', x)) from unnest(array['1', '2', '3', '4', '5']) x;
select is(public.servicio_wa_verificar_codigo('+598980000011', pg_temp.h('+598980000011', '333333')), 'anulado', 'cinco intentos fallidos anulan el código');

-- Contactos directos para el resto de la prueba: F2 y F3 comparten un número;
-- un número de F2 sin autorización de consultas; uno de F1 para cobros (+59897).
insert into public.wa_contactos (id, familia_id, user_id, telefono) values
  ('9e000000-0000-4000-8000-000000000c01', '9e000000-0000-4000-8000-0000000000f2', 'b0000000-0000-4000-8000-000000000001', '+598980000020'),
  ('9e000000-0000-4000-8000-000000000c02', '9e000000-0000-4000-8000-0000000000f3', 'b0000000-0000-4000-8000-000000000001', '+598980000020'),
  ('9e000000-0000-4000-8000-000000000c03', '9e000000-0000-4000-8000-0000000000f2', 'b0000000-0000-4000-8000-000000000001', '+598980000021'),
  ('9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000001', '+598970000001');
insert into public.wa_consentimientos (contacto_id, finalidad, otorgado, origen, actor, texto_version)
select c, f, true, 'portal', 'b0000000-0000-4000-8000-000000000001', 'C1'
from unnest(array['9e000000-0000-4000-8000-000000000c01', '9e000000-0000-4000-8000-000000000c02']::uuid[]) c, unnest(array['cobros', 'consultas']) f;
insert into public.wa_consentimientos (contacto_id, finalidad, otorgado, origen, actor, texto_version) values
  ('9e000000-0000-4000-8000-000000000c03', 'cobros', true, 'portal', 'b0000000-0000-4000-8000-000000000001', 'C1'),
  ('9e000000-0000-4000-8000-000000000c04', 'cobros', true, 'portal', 'a0000000-0000-4000-8000-000000000001', 'C1');

-- ─── Autorizaciones y aislamiento ──────────────────────────────────────────
select throws_ok($$insert into public.wa_consentimientos (contacto_id, finalidad, otorgado, origen, texto_version)
    values ('9e000000-0000-4000-8000-000000000c03', 'consultas', true, 'administracion', 'C1')$$,
  '23514', null, 'la administración no puede autorizar en nombre de una familia');
select throws_ok($$update public.wa_consentimientos set otorgado = false where contacto_id = '9e000000-0000-4000-8000-000000000c03'$$,
  null, null, 'el registro de autorizaciones no se modifica');

set local role authenticated;
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.wa_contactos where telefono like '+59898%' or telefono like '+59897%'), 3, 'cada familia ve solo sus números');
select throws_ok($$select public.familia_wa_consentimiento((select id from public.wa_contactos where telefono = '+598980000001'), 'agenda', true)$$,
  'P0002', null, 'no cambia autorizaciones de otra familia');
select lives_ok($$select public.familia_wa_consentimiento('9e000000-0000-4000-8000-000000000c03', 'consultas', false)$$, 'retira una autorización');
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.wa_contactos where telefono like '+59898%' or telefono like '+59897%'), 2, 'la otra familia ve los suyos');
select throws_ok($$select public.familia_wa_consentimiento('9e000000-0000-4000-8000-000000000c03', 'consultas', true)$$, 'P0002', null,
  'ni autoriza números ajenos');
reset role;

-- ─── Bot: identidad revalidada en cada consulta ────────────────────────────
select is(public.servicio_wa_bot_identidad('+598980000020') ->> 'estado', 'ambiguo', 'un número compartido por dos familias es ambiguo');
select is(public.servicio_wa_bot_consulta('+598980000020', 'saldo', null, now()) ->> 'estado', 'ambiguo', 'y no devuelve datos');
select is(public.servicio_wa_bot_identidad('+598980000021') ->> 'estado', 'sin_consentimiento', 'sin autorización de consultas no hay datos');
select is(public.servicio_wa_bot_identidad('+598980009999') ->> 'estado', 'desconocido', 'un número sin vínculo es desconocido');
select is(public.servicio_wa_bot_identidad('+598980000001') ->> 'estado', 'ok', 'un número vinculado y autorizado se identifica');
select is(jsonb_array_length(public.servicio_wa_bot_identidad('+598980000001') -> 'alumnos'), 2, 'con los alumnos de su cuenta');
select is(public.servicio_wa_bot_consulta('+598980000001', 'saldo', null, now()) -> 'datos' -> 0 ->> 'pendiente', '9000', 'saldo de su cuenta: dos cargos');
select is(public.servicio_wa_bot_consulta('+598980000001', 'asistencia', '9e000000-0000-4000-8000-0000000000a3', now()) ->> 'estado', 'alumno_ajeno',
  'no consulta un alumno de otra familia');
select is(public.servicio_wa_entrada('wamid.sql.1', '+598980000001', 'text', 'hola', null, now()), true, 'una entrada nueva se registra');
select is(public.servicio_wa_entrada('wamid.sql.1', '+598980000001', 'text', 'hola', null, now()), false, 'la misma entrada reenviada se descarta');

-- ─── Plantillas y reglas ───────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_wa_guardar_plantilla('prueba_wa_sql', 'es', 'utility', 'cobros', 'Hola {{1}}, saldo {{2}} {{3}}.', array['familia', 'saldo'])$$,
  'P0001', null, 'las variables coinciden con los marcadores');
select throws_ok($$select public.admin_wa_guardar_plantilla('prueba_wa_sql', 'es', 'utility', 'cobros', 'Hola {{1}}.', array['lugar'])$$,
  'P0001', null, 'solo variables permitidas para el propósito');
create temporary table plantilla as select public.admin_wa_guardar_plantilla('prueba_wa_sql', 'es', 'utility', 'cobros', 'Hola {{1}}, saldo {{2}}.', array['familia', 'saldo']) id;
grant select on plantilla to authenticated;
create temporary table regla as select public.admin_wa_guardar_regla(null, null, 'Cobro SQL', 'cobros', $j${
  "disparador": {"tipo": "fecha", "fecha": "2030-06-15", "hora": "09:00"},
  "audiencia": {"tipo": "grupo", "union": "y", "elementos": [{"tipo": "condicion", "campo": "deuda", "op": "mayor_o_igual", "valor": 100}]},
  "exclusiones": null, "plantilla": "prueba_wa_sql",
  "calendario": {"desde": null, "hasta": null, "dias": [1,2,3,4,5,6,7], "hora_desde": "08:00", "hora_hasta": "19:00", "silencios": []},
  "frecuencia": {"intervalo_dias": 3, "maximo": 1}}$j$::jsonb, null) r;
grant select on regla to authenticated;
select throws_ok($$select public.admin_wa_guardar_regla(null, null, 'Mala', 'cobros', '{"disparador": {"tipo": "sql", "consulta": "select 1"}}'::jsonb, null)$$,
  'P0001', null, 'una definición fuera del catálogo se rechaza en la base');
select throws_ok($$select public.admin_wa_guardar_regla(null, null, 'Mala', 'cobros', $j${
  "disparador": {"tipo": "fecha", "fecha": "2030-06-15", "hora": "09:00"},
  "audiencia": {"tipo": "grupo", "union": "y", "elementos": [{"tipo": "condicion", "campo": "telefono", "op": "en", "valor": ["x"]}]},
  "exclusiones": null, "plantilla": "prueba_wa_sql",
  "calendario": {"desde": null, "hasta": null, "dias": [1], "hora_desde": "08:00", "hora_hasta": "19:00", "silencios": []},
  "frecuencia": {"intervalo_dias": 3, "maximo": 1}}$j$::jsonb, null)$$, 'P0001', null, 'y un campo de audiencia desconocido también');
select throws_ok(format($$select public.admin_wa_estado_regla(%L, 1, 'activar')$$, (select (r ->> 'regla') from regla)), 'P0001', null,
  'no se activa sin plantilla aprobada');
select lives_ok(format($$select public.admin_wa_estado_plantilla(%L, 'aprobada', 'Aprobada en la consola de Meta')$$, (select id from plantilla)),
  'la administración registra la aprobación de Meta');
select throws_ok(format($$select public.admin_wa_estado_regla(%L, 7, 'activar')$$, (select (r ->> 'regla') from regla)), 'P0001',
  'Otra persona cambió la regla. Recarga la página.', 'una versión vieja no cambia el estado');
select is(public.admin_wa_estado_regla((select (r ->> 'regla')::uuid from regla), 1, 'activar'), 'activa', 'con plantilla aprobada se activa');
reset role;

-- ─── Cola: planificar, revalidar y enviar ──────────────────────────────────
create function pg_temp.envio(p_clave text, p_contacto uuid, p_familia uuid, p_tel text, p_unidad text, p_refs uuid[],
  p_prog timestamptz default '2030-06-15 14:00+00', p_caduca timestamptz default '2030-06-16 14:00+00') returns jsonb language sql as $$
  select jsonb_build_object('clave', p_clave, 'regla', (select r ->> 'regla' from regla), 'version', 1,
    'familia', p_familia, 'contacto', p_contacto, 'telefono', p_tel, 'unidad', p_unidad,
    'ocurrencia', '2030-06-15 14:00+00', 'referencias', to_jsonb(p_refs), 'referencia_inicio', null,
    'ventana', '{"dias":[1,2,3,4,5,6,7],"hora_desde":"08:00","hora_hasta":"19:00","silencios":[]}'::jsonb,
    'programado_para', p_prog, 'caduca_en', p_caduca, 'variables', jsonb_build_object('familia', 'Familia Wa', 'saldo', '$45.00'))
$$;

select is(public.servicio_wa_encolar(jsonb_build_array(
    pg_temp.envio('whatsapp:cobros:fecha:2030-06-15:c04:a', '9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f1', '+598970000001',
      'fecha:2030-06-15', array['9e000000-0000-4000-8000-0000000000e1', '9e000000-0000-4000-8000-0000000000e2']::uuid[])), '[]') ->> 'insertados',
  '1', 'un envío nuevo entra en la cola');
select is(public.servicio_wa_encolar(jsonb_build_array(
    pg_temp.envio('whatsapp:cobros:fecha:2030-06-15:c04:a', '9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f1', '+598970000001',
      'fecha:2030-06-15', array['9e000000-0000-4000-8000-0000000000e1']::uuid[])), '[]') ->> 'duplicados',
  '1', 'la misma clave no se duplica');
select is(public.servicio_wa_encolar(jsonb_build_array(
    pg_temp.envio('whatsapp:cobros:fecha:2030-06-15:c04:b', '9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f1', '+598970000001',
      'fecha:2030-06-15', array['9e000000-0000-4000-8000-0000000000e1']::uuid[])), '[]') ->> 'rechazados',
  '1', 'otra clave para la misma ocurrencia supera el máximo y se rechaza');
select is(public.servicio_wa_encolar(jsonb_build_array(
    pg_temp.envio('whatsapp:cobros:fecha:2030-06-15:x', '9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f2', '+598970000001',
      'fecha:2030-06-15:x', array[]::uuid[])), '[]') ->> 'rechazados',
  '1', 'un contacto que no es de esa familia se rechaza');

-- Fuera del horario de la regla, espera.
select is((select count(*)::int from public.servicio_wa_tomar(10, '2030-06-15 02:00+00')), 0, 'a las 21:00 de Quito no sale nada');
select is((select estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-15:c04:a'), 'pendiente', 'y el envío sigue pendiente');
-- Pausa global.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select public.admin_wa_pausar(true, 'Revisión');
reset role;
select is((select count(*)::int from public.servicio_wa_tomar(10, '2030-06-15 15:00+00')), 0, 'con el canal en pausa no sale nada');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select public.admin_wa_pausar(false, null);
reset role;

-- Presupuesto: el tope (1 centavo = 10.000 micros) no alcanza para 11.300.
update public.wa_configuracion set alerta_centavos = 1, tope_centavos = 1;
select is((select count(*)::int from public.servicio_wa_tomar(10, '2030-06-15 15:00+00') t where t.telefono = '+598970000001'), 0, 'sin presupuesto no sale');
select is((select motivo from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-15:c04:a'), 'presupuesto_insuficiente', 'y queda omitido con el motivo');
update public.wa_configuracion set alerta_centavos = 1500, tope_centavos = 2500;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select lives_ok($$select public.admin_wa_reintentar_envio((select id from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-15:c04:a'))$$,
  'la administración lo devuelve a la cola');
reset role;

-- Toma: reserva el coste y abre un intento.
create temporary table toma as select * from public.servicio_wa_tomar(10, '2030-06-15 15:00+00') t where t.telefono = '+598970000001';
select is((select count(*)::int from toma), 1, 'con presupuesto, se toma');
select is((select plantilla ->> 'clave' from toma), 'prueba_wa_sql', 'con su plantilla aprobada');
select results_eq($$select estado, reserva_estado, costo_micros from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-15:c04:a'$$,
  $$values ('enviando'::text, 'reservada'::text, 11300::bigint)$$, 'en curso con el coste reservado');
select is((select reservado_micros from public.wa_presupuesto where mes = '2030-06-01' and simulado), 11300::bigint, 'el libro del mes reserva el coste');
select is(public.servicio_wa_resultado((select envio_id from toma), 1, 'aceptado', 'wamid.sql.envio.1', null, null, 200, '2030-06-15 15:00:01+00'), 'ok',
  'el canal acepta el mensaje');
select is(public.servicio_wa_estado('wamid.sql.envio.1', 'delivered', '2030-06-15 15:00:05+00', null, true, 'utility', null), 'aplicado', 'llega «entregado»');
select is(public.servicio_wa_estado('wamid.sql.envio.1', 'delivered', '2030-06-15 15:00:05+00', null, true, 'utility', null), 'duplicado', 'un estado repetido se descarta');
select is(public.servicio_wa_estado('wamid.sql.envio.1', 'sent', '2030-06-15 15:00:02+00', null, true, 'utility', null), 'aplicado', '«enviado» llega tarde');
select results_eq($$select estado, reserva_estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-15:c04:a'$$,
  $$values ('entregado'::text, 'consumida'::text)$$, 'el estado no retrocede y el coste se consume');
select results_eq($$select reservado_micros, consumido_micros from public.wa_presupuesto where mes = '2030-06-01' and simulado$$,
  $$values (0::bigint, 11300::bigint)$$, 'el libro pasa la reserva a consumo');

-- Un pago entre la planificación y el envío detiene el recordatorio.
select public.servicio_wa_encolar(jsonb_build_array(
  pg_temp.envio('whatsapp:cobros:fecha:2030-06-16:c04', '9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f1', '+598970000001',
    'fecha:2030-06-16', array['9e000000-0000-4000-8000-0000000000e1', '9e000000-0000-4000-8000-0000000000e2']::uuid[],
    '2030-06-16 14:00+00', '2030-06-17 14:00+00')), '[]');
insert into public.pagos (id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, estado, registrado_por,
  revisado_por, revisado_en, clave_operacion, recibo_numero, area_id)
values ('9e000000-0000-4000-8000-0000000001a1', '9e000000-0000-4000-8000-0000000000f1', 'administracion', 'transferencia', 9000, 9000, '2030-06-15', 'validado',
  'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', now(), gen_random_uuid(),
  (select coalesce(max(recibo_numero), 0) + 1 from public.pagos), '0a000000-0000-4000-8000-000000000001');
insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
select '9e000000-0000-4000-8000-0000000001a1', c, 4500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from unnest(array['9e000000-0000-4000-8000-0000000000e1', '9e000000-0000-4000-8000-0000000000e2']::uuid[]) c;
select is((select count(*)::int from public.servicio_wa_tomar(10, '2030-06-16 15:00+00') t where t.telefono = '+598970000001'), 0,
  'pagado entre la planificación y el envío: no sale');
select is((select motivo from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-16:c04'), 'deuda_saldada', 'y queda omitido por deuda saldada');

-- Una regla en pausa retiene sus envíos; archivada, los cancela.
select public.servicio_wa_encolar(jsonb_build_array(
  pg_temp.envio('whatsapp:cobros:fecha:2030-06-17:c01', '9e000000-0000-4000-8000-000000000c03', '9e000000-0000-4000-8000-0000000000f2', '+598980000021',
    'fecha:2030-06-17', array['9e000000-0000-4000-8000-0000000000e3']::uuid[], '2030-06-17 14:00+00', '2030-06-18 14:00+00')), '[]');
update public.wa_reglas set estado = 'pausada' where id = (select (r ->> 'regla')::uuid from regla);
select is((select count(*)::int from public.servicio_wa_tomar(10, '2030-06-17 15:00+00') t where t.telefono = '+598980000021'), 0, 'regla en pausa: espera');
select is((select estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-17:c01'), 'pendiente', 'sin perder el envío');
update public.wa_reglas set estado = 'activa' where id = (select (r ->> 'regla')::uuid from regla);

-- La baja de un número cancela sus envíos pendientes al instante.
set local role authenticated;
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select lives_ok($$select public.familia_wa_baja('9e000000-0000-4000-8000-000000000c03')$$, 'la familia da de baja su número');
reset role;
select results_eq($$select estado, motivo from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-17:c01'$$,
  $$values ('cancelado'::text, 'baja'::text)$$, 'y sus envíos pendientes se cancelan');
select is(public.servicio_wa_bot_identidad('+598980000021') ->> 'estado', 'baja', 'el bot lo reconoce como baja');
set local role authenticated;
select throws_ok($$select public.familia_wa_consentimiento('9e000000-0000-4000-8000-000000000c03', 'cobros', true)$$, 'P0001',
  'Ese número está dado de baja. Vincúlalo de nuevo para recibir mensajes.', 'un número dado de baja no se vuelve a autorizar sin vincularlo');
reset role;

-- Caducidad: lo que no sale a tiempo se omite.
select public.servicio_wa_encolar(jsonb_build_array(
  pg_temp.envio('whatsapp:cobros:fecha:2030-06-18:c04', '9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f1', '+598970000001',
    'fecha:2030-06-18', array[]::uuid[], '2030-06-18 14:00+00', '2030-06-18 16:00+00')), '[]');
-- La familia vuelve a tener deuda: un cargo nuevo sin pagar.
insert into public.cargos (id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
  modo, motivo_importe, importe_centavos, emitido_por, clave_operacion, area_id)
values ('9e000000-0000-4000-8000-0000000000e9', '9e000000-0000-4000-8000-0000000000c1', '9e000000-0000-4000-8000-0000000000a1',
  '9e000000-0000-4000-8000-0000000000d1', '9e000000-0000-4000-8000-0000000000b1', 'Plan Wa', '2030-07-01', '2030-07-31', '2030-07-10',
  'manual', 'Dato ficticio', 4500, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid(), '0a000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.servicio_wa_tomar(10, '2030-06-18 17:00+00') t where t.telefono = '+598970000001'), 0, 'después de caducar no sale');
select is((select motivo from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-18:c04'), 'caducado', 'y queda omitido por caducado');

-- Reintentos: error temporal con espera creciente; error permanente; plazo vencido.
create function pg_temp.nuevo(p_clave text, p_dia text) returns void language sql as $$
  select null::void from (select public.servicio_wa_encolar(jsonb_build_array(
    pg_temp.envio(p_clave, '9e000000-0000-4000-8000-000000000c04', '9e000000-0000-4000-8000-0000000000f1', '+598970000001',
      'fecha:' || p_dia, array[]::uuid[], (p_dia || ' 14:00+00')::timestamptz, (p_dia || ' 23:00+00')::timestamptz)), '[]')) x
$$;
select pg_temp.nuevo('whatsapp:cobros:fecha:2030-06-19:c04', '2030-06-19');
create temporary table t1 as select * from public.servicio_wa_tomar(10, '2030-06-19 14:00+00') t where t.telefono = '+598970000001';
select is(public.servicio_wa_resultado((select envio_id from t1), 1, 'transitorio', null, 'meta_130429', 'Límite', 429, '2030-06-19 14:00:01+00'), 'ok', 'el resultado transitorio se registra');
select results_eq($$select estado, proximo_intento_en, reserva_estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-19:c04'$$,
  $$values ('pendiente'::text, '2030-06-19 14:01:01+00'::timestamptz, null::text)$$, 'un error temporal libera la reserva y espera un minuto');
select is((select count(*)::int from public.servicio_wa_tomar(10, '2030-06-19 14:00:30+00') t where t.telefono = '+598970000001'), 0, 'antes de la espera no se repite');
create temporary table t2 as select * from public.servicio_wa_tomar(10, '2030-06-19 14:02+00') t where t.telefono = '+598970000001';
select is((select intento from t2), 2, 'después se toma en el segundo intento');
select is(public.servicio_wa_resultado((select envio_id from t2), 2, 'transitorio', null, null, null, 503, '2030-06-19 14:02:01+00'), 'ok', 'el segundo transitorio se registra');
select is((select proximo_intento_en from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-19:c04'), '2030-06-19 14:06:01+00'::timestamptz,
  'la segunda espera es de cuatro minutos');
select is(public.servicio_wa_resultado((select envio_id from t2), 2, 'aceptado', 'wamid.x', null, null, 200, now()), 'tardio', 'un cierre repetido se ignora');

select pg_temp.nuevo('whatsapp:cobros:fecha:2030-06-20:c04', '2030-06-20');
create temporary table t3 as select * from public.servicio_wa_tomar(10, '2030-06-20 14:00+00') t where t.telefono = '+598970000001';
select is(public.servicio_wa_resultado((select envio_id from t3), 1, 'permanente', null, 'meta_131026', 'No entregable', 400, '2030-06-20 14:00:01+00'), 'ok', 'el fallo permanente se registra');
select results_eq($$select estado, motivo from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-20:c04'$$,
  $$values ('fallido'::text, 'meta_131026'::text)$$, 'un error permanente no se reintenta');

-- Respuesta perdida: el plazo vence y queda por conciliar; una respuesta tardía lo resuelve.
select pg_temp.nuevo('whatsapp:cobros:fecha:2030-06-21:c04', '2030-06-21');
create temporary table t4 as select * from public.servicio_wa_tomar(10, '2030-06-21 14:00+00') t where t.telefono = '+598970000001';
-- Cada toma vigila primero los intentos sin cierre.
select count(*) from public.servicio_wa_tomar(1, '2030-06-21 14:03+00');
select results_eq($$select estado, motivo from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-21:c04'$$,
  $$values ('conciliar'::text, 'sin_respuesta'::text)$$, 'sin respuesta en el plazo, queda por conciliar y no se repite a ciegas');
select is((select resultado from public.wa_intentos where envio_id = (select envio_id from t4)), 'vencido', 'el intento se cierra como vencido');
select is(public.servicio_wa_resultado((select envio_id from t4), 1, 'aceptado', 'wamid.sql.tarde', null, null, 200, '2030-06-21 14:04+00'), 'ok',
  'una respuesta tardía de éxito resuelve la conciliación');
select is((select estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-21:c04'), 'aceptado', 'y el envío queda aceptado');

-- Conciliación sin noticias: vuelve a la cola con espera tras 15 minutos.
select pg_temp.nuevo('whatsapp:cobros:fecha:2030-06-22:c04', '2030-06-22');
create temporary table t5 as select * from public.servicio_wa_tomar(10, '2030-06-22 14:00+00') t where t.telefono = '+598970000001';
select is(public.servicio_wa_resultado((select envio_id from t5), 1, 'ambiguo', null, 'http_504', null, 504, '2030-06-22 14:00:01+00'), 'ok', 'la respuesta ambigua se registra');
select is((select estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-22:c04'), 'conciliar', 'una respuesta ambigua se concilia antes de repetir');
select count(*) from public.servicio_wa_tomar(1, '2030-06-22 14:16+00');
select results_eq($$select estado, motivo, reserva_estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-22:c04'$$,
  $$values ('pendiente'::text, 'reintento_tras_conciliar'::text, null::text)$$, 'sin estado del webhook en 15 minutos vuelve a la cola');

-- El estado del webhook llega antes que la respuesta (con la referencia del envío).
select pg_temp.nuevo('whatsapp:cobros:fecha:2030-06-23:c04', '2030-06-23');
create temporary table t6 as select * from public.servicio_wa_tomar(10, '2030-06-23 14:00+00') t where t.telefono = '+598970000001';
select is(public.servicio_wa_estado('wamid.sql.antes', 'delivered', '2030-06-23 14:00:02+00', (select envio_id from t6), true, 'utility', null), 'aplicado',
  'un estado con la referencia del envío lo correlaciona');
select is((select estado from public.wa_envios where clave = 'whatsapp:cobros:fecha:2030-06-23:c04'), 'entregado', 'y lo marca entregado');
select is(public.servicio_wa_resultado((select envio_id from t6), 1, 'aceptado', 'wamid.sql.antes', null, null, 200, '2030-06-23 14:00:03+00'), 'tardio',
  'la respuesta posterior no lo retrocede');
select is(public.servicio_wa_estado('wamid.sql.desconocido', 'read', now(), null, null, null, null), 'pendiente', 'un estado sin envío se guarda para después');

-- Respuestas del bot: categoría de servicio, sin regla, deduplicadas por clave.
select isnt(public.servicio_wa_respuesta('whatsapp:consultas:entrada-wamid.sql.1:+598980000001:0', '+598980000001', null, null,
  '{"tipo": "texto", "texto": "Hola"}'::jsonb, '2030-06-24 14:00+00'), null, 'la respuesta del bot entra en la cola');
select is(public.servicio_wa_respuesta('whatsapp:consultas:entrada-wamid.sql.1:+598980000001:0', '+598980000001', null, null,
  '{"tipo": "texto", "texto": "Hola"}'::jsonb, '2030-06-24 14:00+00'), null, 'una sola vez por entrada');
create temporary table t7 as select * from public.servicio_wa_tomar(10, '2030-06-24 14:00:01+00') t where t.telefono = '+598980000001';
select results_eq($$select categoria, plantilla is null, contenido ->> 'texto' from t7$$, $$values ('service'::text, true, 'Hola'::text)$$,
  'sale como mensaje de servicio con texto libre');

-- Depuración por retención: borra el texto, no el registro.
update public.wa_entradas set recibido_en = now() - interval '200 days' where wamid = 'wamid.sql.1';
select is((public.servicio_wa_depurar(now()) ->> 'entradas')::int >= 1, true, 'la depuración limpia entradas antiguas');
select results_eq($$select texto, telefono from public.wa_entradas where wamid = 'wamid.sql.1'$$, $$values (null::text, '+598980000001'::text)$$,
  'conserva el registro sin el contenido');

-- Configuración con versión y auditoría.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_wa_guardar_configuracion(999, 1500, 2500, 90, 10, null, null, 'Transferencia')$$, 'P0001', null,
  'una configuración vieja no pisa la actual');
select throws_ok($$select public.admin_wa_guardar_configuracion((select version from public.wa_configuracion), 3000, 2500, 90, 10, null, null, 'x')$$,
  'P0001', null, 'la alerta no supera el tope');
select throws_ok($$select public.admin_wa_cambiar_modo('produccion')$$, 'P0001', null, 'producción no se activa desde la administración');
select throws_ok($$select public.admin_wa_guardar_tarifa('Prueba SQL', '+598', 'service', 0, 0, false, '2030-03-01', null,
    'https://business.whatsapp.com/products/platform-pricing', '2026-12-20', null)$$, 'P0001', null, 'dos tarifas vigentes del mismo mercado no se solapan');
select throws_ok($$select public.admin_wa_guardar_tarifa('Prueba SQL', '+59396', 'utility', 100, 0, false, '2030-03-01', null, 'http://ejemplo.test', '2026-12-20', null)$$,
  'P0001', null, 'una tarifa exige una fuente https');
select ok((select count(*) from public.wa_auditoria where accion in ('pausar', 'reanudar', 'activar_regla')) >= 3, 'los cambios quedan auditados');
reset role;

-- ─── Volumen: 180 familias y más de 1.000 envíos en el historial ───────────
insert into public.familias (id, nombre)
select ('9e100000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid, 'Familia Volumen Wa ' || n from generate_series(1, 180) n;
insert into public.wa_envios (clave, simulado, proposito, categoria, familia_id, telefono, unidad, ocurrencia, programado_para, caduca_en, contenido, estado, creado_en)
select 'whatsapp:consultas:volumen-' || n, true, 'consultas', 'service',
  ('9e100000-0000-4000-8000-' || lpad(to_hex(1 + n % 180), 12, '0'))::uuid, '+59898' || lpad(n::text, 7, '0'), 'volumen:' || n,
  timestamptz '2029-01-01 12:00+00', timestamptz '2029-01-01 12:00+00', timestamptz '2029-01-02 12:00+00', '{"tipo":"texto","texto":"x"}',
  (array['entregado', 'leido', 'fallido', 'omitido'])[1 + n % 4],
  timestamptz '2029-01-01 12:00+00' + (n / 2) * interval '1 minute'
from generate_series(1, 1260) n;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select is((public.admin_wa_historial(null, null, null, 'Volumen Wa', null, null, 1, 25) ->> 'total')::int, 1260, 'el historial cuenta 1.260 envíos de 180 familias');
select is(jsonb_array_length(public.admin_wa_historial(null, null, null, 'Volumen Wa', null, null, 1, 25) -> 'filas'), 25, 'y devuelve una página de 25');
select is((public.admin_wa_historial('fallido', null, null, 'Volumen Wa', null, null, 1, 25) ->> 'total')::int, 315, 'filtra por estado en la base');
select is((select count(distinct f ->> 'id')::int from generate_series(1, 51) p,
    jsonb_array_elements(public.admin_wa_historial(null, null, null, 'Volumen Wa', null, null, p, 25) -> 'filas') f), 1260,
  'recorrer las 51 páginas no omite ni repite envíos aunque compartan hora');
select is(jsonb_array_length(public.admin_wa_historial(null, null, null, 'Volumen Wa', null, null, 1, 5000) -> 'filas'), 100, 'el tamaño de página tiene tope');
reset role;
select ok((select jsonb_array_length(public.servicio_wa_hechos(now(), now() + interval '1 day') -> 'familias')) >= 183,
  'los hechos para planificar incluyen las 180 familias de volumen y las de la prueba');

select * from finish();
rollback;
