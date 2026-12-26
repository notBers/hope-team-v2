-- T027 (PR A): propuesta de distribución, cierre único, saldo a favor, pagos de
-- oficina, evidencias y correcciones. Datos de 2024 propios de la prueba. Todo
-- se deshace al final.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
-- El escenario compra en la tienda con cargos atrasados a propósito: aquí no aplica el bloqueo por adeudo (lo prueba servicios.test.sql).
update public.areas_financieras set bloquea_vencidos = false where id = '0a000000-0000-4000-8000-000000000002';
select no_plan();

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.id(p_nombre text) returns uuid language sql stable as $$ select current_setting('t27.' || p_nombre)::uuid $$;
create function pg_temp.guardar(p_nombre text, p_valor text) returns text language sql as $$ select set_config('t27.' || p_nombre, p_valor, true) $$;
-- «cargo:importe:pendiente» → línea. Sin pendiente, el actual.
create function pg_temp.lineas(variadic p text[]) returns jsonb language sql stable security definer as $$
  select coalesce(jsonb_agg(jsonb_build_object('cargo_id', c.id, 'importe_centavos', split_part(x, ':', 2)::int,
    'pendiente_centavos', coalesce(nullif(split_part(x, ':', 3), '')::int, c.importe_centavos - privado.aplicado_a_cargo(c.id)),
    'en_revision_otros_centavos', coalesce(nullif(split_part(x, ':', 4), '')::int, 0)) order by n), '[]')
  from unnest(p) with ordinality as u (x, n) join public.cargos c on c.id = pg_temp.id(split_part(x, ':', 1))
$$;
create function pg_temp.pendiente(p_cargo text) returns integer language sql stable security definer as $$
  select importe_centavos - privado.aplicado_a_cargo(id) from public.cargos where id = pg_temp.id(p_cargo)
$$;
create function pg_temp.credito(p_familia text) returns integer language sql stable security definer as $$ select privado.saldo_libre(pg_temp.id(p_familia), '0a000000-0000-4000-8000-000000000002') $$;
create function pg_temp.huella(p text) returns text language sql immutable as $$ select md5(p) || md5(p || 'x') $$;
-- Sube un archivo ficticio y lo envía como lo hace el servidor.
create function pg_temp.enviar(p_nombre text, p_importe int, p_modo text, p_credito int, p_lineas jsonb, p_familia text default 'fam',
  p_usuario uuid default '97270000-0000-4000-8000-000000000001', p_sustituye uuid default null, p_clave uuid default null, p_archivo text default null)
returns uuid language plpgsql security definer as $$
declare v record; v_ruta text := pg_temp.id(p_familia) || '/' || gen_random_uuid() || '.pdf';
begin
  insert into storage.objects (bucket_id, name, metadata) values ('comprobantes-pagos', v_ruta, '{"mimetype":"application/pdf","size":2048}');
  select * into v from public.familia_enviar_comprobante(p_usuario, pg_temp.id(p_familia), v_ruta, p_nombre || '.pdf', p_importe, '2024-03-02',
    'T27-' || p_nombre, pg_temp.huella(coalesce(p_archivo, p_nombre)), p_modo, p_credito, p_lineas, p_sustituye, coalesce(p_clave, gen_random_uuid()), '0a000000-0000-4000-8000-000000000002');
  perform pg_temp.guardar(p_nombre, v.pago_id::text);
  return v.pago_id;
end $$;
-- Cierre con cuenta y fecha habituales.
create function pg_temp.cerrar(p_pago text, p_recibido int, p_credito int, p_lineas jsonb, p_explicacion text default null,
  p_clave uuid default gen_random_uuid(), p_coincidencia text default null, p_cuenta uuid default null, p_sin_asiento text default null)
returns jsonb language sql as $$
  select public.admin_cerrar_comprobante(pg_temp.id(p_pago), p_recibido, p_credito, p_lineas,
    case when p_sin_asiento is null then coalesce(p_cuenta, pg_temp.id('banco')) else p_cuenta end, '2024-03-03',
    p_sin_asiento, p_explicacion, null, p_coincidencia, p_clave)
$$;
-- Foto de todo lo que mueve dinero, para probar que un fallo no deja nada.
create function pg_temp.foto() returns text language sql stable security definer as $$
  select md5(concat_ws('|',
    (select string_agg(p::text, ',' order by p.id) from public.pagos p),
    (select string_agg(a::text, ',' order by a.id) from public.aplicaciones_pago a),
    (select string_agg(m::text, ',' order by m.id) from public.movimientos_financieros m),
    (select string_agg(o::text, ',' order by o.id) from public.operaciones_cobro o),
    (select string_agg(c::text, ',' order by c.id) from public.cargos c),
    (select count(*) from public.registro_cambios), (select count(*) from public.pagos_confirmaciones),
    (select string_agg(k::text, ',' order by k.clave) from privado.contadores k)))
$$;
create function pg_temp.reporte(p_total text) returns bigint language sql as $$
  select (public.admin_reporte_financiero('2024-12-31') -> 'totales' ->> p_total)::bigint
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role, anon;

-- ─── Datos: dos familias que comparten a Caro, y una tercera ajena ──────────
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at) select '00000000-0000-0000-0000-000000000000', x, 'authenticated', 'authenticated', e, now(), now()
from (values ('97270000-0000-4000-8000-000000000001'::uuid, 't27.uno@ejemplo.test'), ('97270000-0000-4000-8000-000000000002'::uuid, 't27.dos@ejemplo.test')) v (x, e);
select pg_temp.guardar(n, v) from (values
  ('fam', '97270000-0000-4000-8000-0000000000f1'), ('otra', '97270000-0000-4000-8000-0000000000f2'),
  ('ana', '97270000-0000-4000-8000-0000000000a1'), ('luis', '97270000-0000-4000-8000-0000000000a2'),
  ('caro', '97270000-0000-4000-8000-0000000000a3'), ('beto', '97270000-0000-4000-8000-0000000000a4')) v (n, v);
insert into public.familias (id, nombre) values (pg_temp.id('fam'), 'Familia T27'), (pg_temp.id('otra'), 'Familia T27 Dos');
insert into public.familia_miembros (familia_id, user_id) values
  (pg_temp.id('fam'), '97270000-0000-4000-8000-000000000001'), (pg_temp.id('otra'), '97270000-0000-4000-8000-000000000002');
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select pg_temp.id(n), n, 'T27', (select id from public.categorias where nombre = 'Prueba Juvenil') from unnest(array['ana', 'luis', 'caro', 'beto']) n;
insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde) values
  (pg_temp.id('fam'), pg_temp.id('ana'), '2024-01-01'), (pg_temp.id('fam'), pg_temp.id('luis'), '2024-01-01'), (pg_temp.id('fam'), pg_temp.id('caro'), '2024-01-01'),
  (pg_temp.id('otra'), pg_temp.id('caro'), '2024-01-01'), (pg_temp.id('otra'), pg_temp.id('beto'), '2024-01-01');
insert into public.matriculas (id, alumno_id)
select ('97270000-0000-4000-8000-0000000000e' || k)::uuid, pg_temp.id(n)
from (values (1, 'ana'), (2, 'luis'), (3, 'caro'), (4, 'beto')) v (k, n);
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('97270000-0000-4000-8000-0000000000b1', 'Plan T27', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000002');
insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('97270000-0000-4000-8000-0000000000b1', 6000, '2024-01-01');
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select ('97270000-0000-4000-8000-0000000000c' || k)::uuid, ('97270000-0000-4000-8000-0000000000e' || k)::uuid, '97270000-0000-4000-8000-0000000000b1', '2024-01-01' from generate_series(1, 4) k;

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
create function pg_temp.emitir(p_nombre text, p_k int, p_mes date, p_importe int default null) returns text language sql as $$
  select pg_temp.guardar(p_nombre, public.admin_emitir_cargo(('97270000-0000-4000-8000-0000000000c' || p_k)::uuid, p_mes,
    (p_mes + interval '1 month - 1 day')::date, p_mes + 4, p_importe, case when p_importe is not null then 'Importe de prueba' end, gen_random_uuid())::text)
$$;
select pg_temp.guardar('banco', public.admin_crear_cuenta_financiera('Banco T27', 'banco')::text), pg_temp.guardar('caja', public.admin_crear_cuenta_financiera('Caja T27', 'caja')::text);
select pg_temp.emitir('c_ana', 1, '2024-01-01'), pg_temp.emitir('c_luis', 2, '2024-01-01', 4000),
  pg_temp.emitir('c_caro', 3, '2024-01-01'), pg_temp.emitir('c_beto', 4, '2024-01-01');
select pg_temp.guardar('producto', public.admin_guardar_producto(null, 'Gorra T27', null)::text);
select pg_temp.guardar('variante', public.admin_guardar_variante(null, pg_temp.id('producto'), 'Única', 1000, 20)::text);
create function pg_temp.pedir(p_nombre text) returns text language plpgsql as $$
declare v jsonb; v_antes text := current_setting('request.jwt.claims');
begin
  perform pg_temp.como('97270000-0000-4000-8000-000000000001');
  v := public.familia_confirmar_pedido(pg_temp.id('fam'), jsonb_build_array(jsonb_build_object('variante', pg_temp.id('variante'), 'cantidad', 1)), 1000, gen_random_uuid());
  perform set_config('request.jwt.claims', v_antes, true);
  perform pg_temp.guardar('ped_' || p_nombre, v ->> 'pedido_id');
  return pg_temp.guardar(p_nombre, v ->> 'cargo_id');
end $$;
select pg_temp.pedir('c_ped');

-- ─── Permisos ──────────────────────────────────────────────────────────────
reset role;
select ok(not has_function_privilege(r, 'public.familia_enviar_comprobante(uuid, uuid, text, text, integer, date, text, text, text, integer, jsonb, uuid, uuid, uuid)', 'execute'),
  r || ' no envía comprobantes sin pasar por el servidor') from unnest(array['anon', 'authenticated']) r;
select ok(not has_function_privilege(r, 'public.servicio_comprobantes_huerfanos(integer)', 'execute'), r || ' no lista archivos huérfanos') from unnest(array['anon', 'authenticated']) r;
create temp table llamadas (sql text);
insert into llamadas values
  ($$select public.admin_cerrar_comprobante(gen_random_uuid(), 1, 1, '[]', null, null, null, null, null, null, gen_random_uuid())$$),
  ($$select public.admin_cobrar(gen_random_uuid(), 'efectivo', '2024-01-01', null, 1, 1, '[]', null, null, null, null, null, null, gen_random_uuid())$$),
  ($$select public.admin_aplicar_credito(gen_random_uuid(), 1, '[]', null, gen_random_uuid())$$),
  ($$select public.admin_reasignar_pago(gen_random_uuid(), '{}', '[]', 'x', null, gen_random_uuid())$$),
  ($$select public.admin_vincular_comprobante(gen_random_uuid(), gen_random_uuid(), null, null, gen_random_uuid())$$),
  ($$select public.admin_reabrir_comprobante(gen_random_uuid(), 'x', gen_random_uuid())$$),
  ($$select public.admin_vista_cobro('97270000-0000-4000-8000-0000000000f1')$$);
grant select on llamadas to anon, authenticated;
set local role anon;
select throws_ok(sql, '42501', null, 'una visita no puede: ' || left(sql, 45)) from llamadas;
set local role authenticated;
select pg_temp.como('97270000-0000-4000-8000-000000000001');
select throws_ok(sql, '42501', null, 'una familia no puede: ' || left(sql, 45)) from llamadas;
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok(sql, '42501', null, 'un entrenador no puede: ' || left(sql, 45)) from llamadas;
select throws_ok(format('insert into public.%I default values', t), '42501', null, 'nadie escribe directamente en ' || t)
from unnest(array['propuestas_pago', 'propuesta_lineas', 'operaciones_cobro', 'operacion_cobro_aplicaciones']) t;
select throws_ok('select * from privado.politicas_cobro', '42501', null, 'las políticas no se leen por la API');
reset role;

-- ─── Propuesta: reglas y rechazos ───────────────────────────────────────────
select pg_temp.guardar('foto', pg_temp.foto());
select throws_ok(format('select pg_temp.enviar(%L, %s, %L, %s, %s)', 'mal', i, m, c, l), 'P0001', e, d) from (values
  (10000, 'cargos', 0, $$pg_temp.lineas('c_ana:6000')$$, 'La distribución suma $60.00 y transferiste $100.00. Ajusta los importes o marca el resto como saldo a favor.', 'un excedente sin marcar se rechaza'),
  (5000, 'cargos', 0, $$pg_temp.lineas('c_ana:6000')$$, 'La distribución suma $60.00 y transferiste $50.00. Ajusta los importes o marca el resto como saldo a favor.', 'no se reparte más de lo transferido'),
  (6000, 'cargos', 6000, $$'[]'$$, 'Elige al menos un cargo.', 'cargos sin destinos'),
  (6000, 'anticipo', 6000, $$pg_temp.lineas('c_ana:6000')$$, 'Un anticipo o una ayuda no llevan cargos elegidos.', 'un anticipo no lleva cargos'),
  (6000, 'ayuda', 6000, $$'[]'$$, 'Al pedir ayuda, el importe queda por asignar.', 'la ayuda no se vuelve crédito'),
  (6000, 'cargos', -100, $$pg_temp.lineas('c_ana:6000')$$, 'El saldo a favor no puede ser negativo.', 'crédito negativo'),
  (6000, 'otro', 0, $$'[]'$$, 'Elige qué estás pagando, déjalo como anticipo o pide ayuda.', 'modo desconocido'),
  (6000, 'cargos', 0, $$pg_temp.lineas('c_ana:3000', 'c_ana:3000')$$, 'La distribución repite un cargo.', 'línea repetida'),
  (6000, 'cargos', 6000, $$pg_temp.lineas('c_ana:0')$$, 'Cada importe debe ser mayor que cero y como máximo $500,000.', 'línea en cero'),
  (6000, 'cargos', 6100, $$pg_temp.lineas('c_ana:-100')$$, 'Cada importe debe ser mayor que cero y como máximo $500,000.', 'línea negativa'),
  (6000, 'cargos', 0, $$jsonb_build_array(jsonb_build_object('cargo_id', pg_temp.id('c_ana'), 'importe_centavos', 6000.5))$$, 'La distribución no es válida. Recarga la página.', 'sin decimales'),
  (6000, 'cargos', 0, $$jsonb_build_array(jsonb_build_object('cargo_id', pg_temp.id('c_ana'), 'importe_centavos', '6000'))$$, 'La distribución no es válida. Recarga la página.', 'sin texto en los importes'),
  (6000, 'cargos', 0, $$'{"a":1}'$$, 'La distribución no es válida. Recarga la página.', 'forma inesperada')
) v (i, m, c, l, e, d);
select throws_ok($$select pg_temp.enviar('mal', 6000, 'cargos', 0, pg_temp.lineas('c_beto:6000'))$$, '42501', 'Uno de los cargos no pertenece a esa cuenta familiar.', 'un cargo ajeno se rechaza');
select throws_ok($$select pg_temp.enviar('mal', 6000, 'cargos', 0, jsonb_build_array(jsonb_build_object('cargo_id', gen_random_uuid(), 'importe_centavos', 6000)))$$,
  '42501', 'Uno de los cargos no pertenece a esa cuenta familiar.', 'un cargo inexistente responde igual que uno ajeno');
select throws_ok($$select pg_temp.enviar('mal', 1000, 'cargos', 0, pg_temp.lineas('c_ped:1000'), 'otra', '97270000-0000-4000-8000-000000000002')$$,
  '42501', 'Uno de los cargos no pertenece a esa cuenta familiar.', 'un pedido solo lo paga su familia');
select throws_ok($$select pg_temp.enviar('mal', 6000, 'cargos', 0, pg_temp.lineas('c_ana:6000'), 'fam', '97270000-0000-4000-8000-000000000002')$$,
  '42501', 'No puedes enviar pagos para esa familia.', 'un usuario de otra familia no envía');
select throws_ok($$select pg_temp.enviar('mal', 7000, 'cargos', 0, pg_temp.lineas('c_ana:7000'))$$, 'HTM02', null, 'no se propone más que el pendiente');
select is(pg_temp.foto(), current_setting('t27.foto'), 'ningún rechazo deja rastro');

-- ─── Ejemplo de la ficha: 100 = Ana 60 + Luis 25 + pedido 10 + 5 a favor ─────
select pg_temp.guardar('k_p1', gen_random_uuid()::text);
select pg_temp.enviar('p1', 10000, 'cargos', 500, pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000'), p_clave => pg_temp.id('k_p1'));
select results_eq($$select modo, declarado_centavos, lineas_centavos, credito_centavos, por_asignar_centavos from public.propuestas_pago where pago_id = pg_temp.id('p1')$$,
  $$values ('cargos'::text, 10000, 9500, 500, 0)$$, 'la propuesta guarda lo que pidió la familia');
select results_eq($$select pg_temp.pendiente('c_ana'), pg_temp.pendiente('c_luis'), pg_temp.pendiente('c_ped'), pg_temp.credito('fam')$$,
  $$values (6000, 4000, 1000, 0)$$, 'un comprobante pendiente no reduce ninguna deuda ni crea crédito');
select is((select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('p1')), 0, 'ni entra en caja');
select is(pg_temp.enviar('p1', 10000, 'cargos', 500, pg_temp.lineas('c_ped:1000', 'c_luis:2500', 'c_ana:6000'), p_clave => pg_temp.id('k_p1')), pg_temp.id('p1'),
  'repetir el envío devuelve el mismo pago aunque cambie el orden de las líneas');
select throws_ok($$select pg_temp.enviar('p1', 10000, 'cargos', 0, pg_temp.lineas('c_ana:6000', 'c_luis:3000', 'c_ped:1000'), p_clave => pg_temp.id('k_p1'))$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave con otro reparto se rechaza');
select throws_ok($$select pg_temp.enviar('p1b', 10000, 'anticipo', 10000, '[]', p_archivo => 'p1')$$, 'P0001', null, 'el mismo archivo no se envía dos veces');
select is(privado.reclamo_en_pausa(pg_temp.id('fam'), pg_temp.id('c_ana')), true, 'el reclamo de un cargo en revisión se pausa');
select is(privado.reclamo_en_pausa(pg_temp.id('fam'), pg_temp.id('c_caro')), false, 'el de un cargo sin comprobante no');

-- Una versión anterior de la aplicación no puede validar saltándose el reparto.
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select throws_ok($q$do $x$ begin perform public.admin_validar_pago(pg_temp.id('p1'), 10000); set constraints all immediate; end $x$$q$,
  'P0001', 'Este comprobante tiene una distribución propuesta. Revísala y confirma todo junto.', 'la validación antigua no salta la propuesta');
set constraints all deferred;

-- Lectura de la propuesta por perfil.
select pg_temp.como('97270000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.propuesta_lineas), 3, 'la familia lee su propuesta');
select is((select count(*)::int from public.operaciones_cobro), 0, 'la familia no lee operaciones');
select pg_temp.como('97270000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.propuestas_pago) + (select count(*)::int from public.propuesta_lineas), 0, 'otra familia no lee la propuesta');
select throws_ok($$select public.resultado_pago(pg_temp.id('p1'))$$, 'P0001', 'No existe ese pago.', 'ni su resultado');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.propuestas_pago) + (select count(*)::int from public.propuesta_lineas), 0, 'un entrenador no lee propuestas');

-- Vista previa administrativa.
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select pg_temp.guardar('vista', public.admin_vista_cobro(null, pg_temp.id('p1'))::text);
select results_eq($$select c ->> 'cargo_id', (c ->> 'propuesto_centavos')::int, (c ->> 'pendiente_centavos')::int, c ->> 'estado'
    from jsonb_array_elements(current_setting('t27.vista')::jsonb -> 'cargos') c where c ->> 'propuesto_centavos' is not null order by 2$$,
  $$select pg_temp.id(n)::text, p, q, 'vigente' from (values ('c_ped', 1000, 1000), ('c_luis', 2500, 4000), ('c_ana', 6000, 6000)) v (n, p, q)$$,
  'la vista reúne lo pedido y lo pendiente');
select is(jsonb_array_length(current_setting('t27.vista')::jsonb -> 'cargos'), 4, 'y ofrece el resto de cargos de la cuenta, sin los ajenos');
select is((current_setting('t27.vista')::jsonb ->> 'en_revision_centavos')::int, 10000, 'con el importe en revisión aparte');

-- ─── Cierre ────────────────────────────────────────────────────────────────
select pg_temp.guardar('foto', pg_temp.foto());
select throws_ok(format('select pg_temp.cerrar(%L, %s, %s, %s, %s)', 'p1', r, c, l, x), 'P0001', e, d) from (values
  (10000, '0', $$pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000')$$, 'null', 'La distribución suma $95.00 y se recibieron $100.00. Ajusta los importes o el saldo a favor.', 'no hay remanente implícito'),
  (10000, 'null', $$pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000')$$, 'null', 'Indica cuánto queda como saldo a favor, aunque sea cero.', 'el saldo a favor se escribe'),
  (9000, '0', $$pg_temp.lineas('c_ana:6000', 'c_luis:2000', 'c_ped:1000')$$, 'null', 'Lo aprobado es distinto de lo que pidió la familia. Explícale el cambio.', 'otro importe exige explicación'),
  (10000, '0', $$pg_temp.lineas('c_ana:6000', 'c_luis:3000', 'c_ped:1000')$$, 'null', 'Lo aprobado es distinto de lo que pidió la familia. Explícale el cambio.', 'otro reparto exige explicación'),
  (10000, '10000', $$'[]'$$, 'null', 'Lo aprobado es distinto de lo que pidió la familia. Explícale el cambio.', 'volverlo anticipo exige explicación')
) v (r, c, l, x, e, d);
select throws_ok($$select pg_temp.cerrar('p1', 10000, 500, pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000'), p_cuenta => pg_temp.id('caja'))$$,
  'P0001', 'Una transferencia se registra en una cuenta bancaria.', 'una cuenta incompatible deshace todo');
select throws_ok($$select public.admin_cerrar_comprobante(pg_temp.id('p1'), 10000, 500, pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000'), null, null, null, null, null, null, gen_random_uuid())$$,
  'P0001', 'Elige la cuenta donde entró el dinero o explica por qué queda pendiente.', 'nunca pasa solo a quedar sin asiento');
select throws_ok($$select pg_temp.cerrar('p1', 10000, 500, pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000'), p_cuenta => pg_temp.id('banco'), p_sin_asiento => 'x')$$,
  'P0001', 'Elige una cuenta o deja el registro pendiente, no las dos cosas.', 'cuenta y pendiente se excluyen');
select throws_ok($$select pg_temp.cerrar('p1', 10000, 4000, pg_temp.lineas('c_beto:6000'), 'x')$$, 'HTM02', null, 'tampoco administración cruza familias');
select throws_ok($$select pg_temp.cerrar('p1', 10000, 500, pg_temp.lineas('c_ana:6000:5999', 'c_luis:2500', 'c_ped:1000'))$$, 'HTM02', null, 'un saldo visto distinto detiene el cierre');
select is(pg_temp.foto(), current_setting('t27.foto'), 'ningún cierre rechazado cambia nada, ni la numeración de recibos');

-- Fallos provocados en cada paso: después de validar, en la segunda línea, en
-- el asiento y al guardar la operación.
reset role;
create function pg_temp.romper() returns trigger language plpgsql as $$ begin raise exception 'corte simulado' using errcode = 'XX000'; end $$;
create function pg_temp.probar_corte(p_tabla text, p_cuando text) returns text language plpgsql as $$
declare v text;
begin
  execute format('create trigger corte before insert on public.%I for each row %s execute function pg_temp.romper()', p_tabla, p_cuando);
  perform pg_temp.como('d0000000-0000-4000-8000-000000000002');
  begin
    perform pg_temp.cerrar('p1', 10000, 500, pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000'));
    v := 'sin fallo';
  exception when sqlstate 'XX000' then v := sqlerrm; end;
  execute format('drop trigger corte on public.%I', p_tabla);
  return v;
end $$;
select is(pg_temp.probar_corte(t, w), 'corte simulado', 'corte en ' || d) from (values
  ('aplicaciones_pago', format('when (new.cargo_id = %L)', pg_temp.id('c_ana')), 'la primera línea, tras validar'),
  ('aplicaciones_pago', format('when (new.cargo_id = %L)', pg_temp.id('c_luis')), 'la segunda línea'),
  ('movimientos_financieros', '', 'el asiento'),
  ('operaciones_cobro', '', 'la operación'),
  ('operacion_cobro_aplicaciones', '', 'los enlaces')) v (t, w, d);
select is(pg_temp.foto(), current_setting('t27.foto'), 'un fallo intermedio no deja una distribución incompleta');

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select pg_temp.guardar('validados', pg_temp.reporte('pagos_validados')::text), pg_temp.guardar('ingresos', pg_temp.reporte('ingresos_pagos')::text);
select pg_temp.guardar('k_c1', gen_random_uuid()::text);
select pg_temp.guardar('r1', pg_temp.cerrar('p1', 10000, 500, pg_temp.lineas('c_ana:6000', 'c_luis:2500', 'c_ped:1000'), p_clave => pg_temp.id('k_c1'))::text);
select results_eq($$select pg_temp.pendiente('c_ana'), pg_temp.pendiente('c_luis'), pg_temp.pendiente('c_ped'), pg_temp.credito('fam')$$,
  $$values (0, 1500, 0, 500)$$, 'el cierre deja 15 de Luis y 5 a favor');
select results_eq($$select count(*)::int, sum(importe_centavos)::int from public.movimientos_financieros where pago_id = pg_temp.id('p1')$$,
  $$values (1, 10000)$$, 'un solo ingreso por los 100');
select is(pg_temp.reporte('pagos_validados') - current_setting('t27.validados')::bigint, 10000::bigint, 'el reporte suma un pago de 100');
select is(pg_temp.reporte('ingresos_pagos') - current_setting('t27.ingresos')::bigint, 10000::bigint, 'y un ingreso de 100');
select is(pg_temp.reporte('pagos_descuadrados'), 0::bigint, 'sin descuadres');
select is(pg_temp.cerrar('p1', 10000, 500, pg_temp.lineas('c_ana:6000:6000', 'c_luis:2500:4000', 'c_ped:1000:1000'), p_clave => pg_temp.id('k_c1')) - 'repetido',
  current_setting('t27.r1')::jsonb - 'repetido', 'repetir tras perder la respuesta devuelve lo mismo');
select throws_ok($$select pg_temp.cerrar('p1', 10000, 1500, pg_temp.lineas('c_ana:6000:6000', 'c_luis:2500:4000'), 'x', p_clave => pg_temp.id('k_c1'))$$,
  'P0001', 'Esta clave de operación ya se usó para otra operación. Recarga la página.', 'la misma clave con cambios se rechaza');
select throws_ok($$select pg_temp.cerrar('p1', 10000, 10000, '[]', 'x')$$, 'P0001', 'El pago ya fue revisado. Recarga la página.', 'otra clave no lo cierra de nuevo');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('p1'), pg_temp.id('banco'), '2024-03-03', gen_random_uuid())$$,
  'P0001', 'Este pago ya está registrado en caja o banco.', 'Caja no lo registra otra vez');
select lives_ok('set constraints all immediate', 'todas las garantías se cumplen al confirmar');
set constraints all deferred;

-- ─── Cambios entre el envío y el cierre ─────────────────────────────────────
reset role;
select is(privado.reclamo_en_pausa(pg_temp.id('fam'), pg_temp.id('c_luis')), false, 'al resolver, el reclamo vuelve');
select pg_temp.enviar('p2', 7500, 'cargos', 0, pg_temp.lineas('c_luis:1500', 'c_caro:6000'));
select pg_temp.enviar('q1', 6000, 'cargos', 0, pg_temp.lineas('c_caro:6000'), 'otra', '97270000-0000-4000-8000-000000000002');
set local role authenticated;
select pg_temp.como('97270000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.pagos where familia_id = pg_temp.id('otra')) + (select count(*)::int from public.propuesta_lineas l
  join public.propuestas_pago p on p.id = l.propuesta_id where p.pago_id = pg_temp.id('q1')), 0, 'el cargo compartido no revela el comprobante de la otra familia');
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
create function pg_temp.detalle(p_sql text) returns jsonb language plpgsql as $$
declare v text; begin execute p_sql; return null; exception when sqlstate 'HTM02' then get stacked diagnostics v = pg_exception_detail; return v; end $$;
select is(pg_temp.detalle($$select pg_temp.cerrar('p2', 7500, 0, pg_temp.lineas('c_luis:1500', 'c_caro:6000'))$$) -> 0 ->> 'motivo', 'otro_comprobante',
  'otro comprobante para el mismo cargo se muestra antes de confirmar');
select pg_temp.cerrar('q1', 6000, 0, pg_temp.lineas('c_caro:6000:6000:6000'));
select is(pg_temp.detalle($$select pg_temp.cerrar('p2', 7500, 0, pg_temp.lineas('c_luis:1500', 'c_caro:6000:6000:6000'))$$) #>> '{0,ahora,pendiente_centavos}', '0',
  'si otra familia ya pagó el cargo compartido, el conflicto dice cuánto queda');
select throws_ok($$select pg_temp.cerrar('p2', 7500, 0, pg_temp.lineas('c_luis:1500', 'c_caro:6000'))$$, 'HTM02', null, 'aunque se refresque, no se cobra dos veces');
select lives_ok($$select pg_temp.cerrar('p2', 7500, 6000, pg_temp.lineas('c_luis:1500'), 'Caro ya estaba pagada: queda a favor.')$$, 'con explicación se ajusta');
select is(pg_temp.credito('fam'), 6500, 'el excedente aprobado queda a favor');

-- ─── Saldo a favor ─────────────────────────────────────────────────────────
-- La emisión consume saldo; un pedido cancelado lo devuelve.
select pg_temp.guardar('ingresos', pg_temp.reporte('ingresos_pagos')::text), pg_temp.guardar('recibos', (select count(*)::text from public.pagos where recibo_numero is not null));
select pg_temp.emitir('c_ana2', 1, '2024-02-01');
select is(pg_temp.pendiente('c_ana2'), 0, 'la emisión sigue aplicando el saldo automáticamente');
select throws_ok($$select public.admin_aplicar_credito(pg_temp.id('fam'), 6500, pg_temp.lineas('c_ana2:100:6000'), null, gen_random_uuid())$$,
  'HTM02', 'El saldo a favor cambió desde que lo revisaste. No se aplicó nada.', 'crédito ya consumido por la emisión: hay que refrescar');
-- 10 más de anticipo en oficina: dos fuentes, 5 y 10.
select pg_temp.guardar('of', public.admin_cobrar(pg_temp.id('fam'), 'efectivo', '2024-04-01', null, 1000, 1000, '[]', pg_temp.id('caja'), '2024-04-01', null, null, null, null, gen_random_uuid()) ->> 'pago_id');
select pg_temp.emitir('c_luis2', 2, '2024-02-01', 4000);
select is(pg_temp.credito('fam'), 0, 'la emisión tomó las dos fuentes');
select pg_temp.guardar('a_luis2', (select id::text from public.aplicaciones_pago where cargo_id = pg_temp.id('c_luis2') and pago_id = pg_temp.id('of')));
select public.admin_reasignar_pago(pg_temp.id('of'), array[pg_temp.id('a_luis2')], '[]', 'Se liberó para elegir destino', null, gen_random_uuid());
select is(pg_temp.credito('fam'), 1000, 'liberar una aplicación devuelve saldo');
select pg_temp.enviar('ant', 700, 'anticipo', 700, '[]') from (select set_config('role', 'postgres', true)) x;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select pg_temp.cerrar('ant', 700, 700, '[]');
select is(pg_temp.credito('fam'), 1700, 'el anticipo aprobado se suma al saldo');
select pg_temp.guardar('ingresos', pg_temp.reporte('ingresos_pagos')::text), pg_temp.guardar('recibos', (select count(*)::text from public.pagos where recibo_numero is not null)),
  pg_temp.guardar('k_cr', gen_random_uuid()::text);
select throws_ok($$select public.admin_aplicar_credito(pg_temp.id('fam'), 1700, pg_temp.lineas('c_luis2:1800'), null, gen_random_uuid())$$, 'P0001', 'La cuenta solo tiene $17.00 a favor.', 'no se aplica más crédito del que hay');
select throws_ok($$select public.admin_aplicar_credito(pg_temp.id('otra'), 0, pg_temp.lineas('c_beto:100'), null, gen_random_uuid())$$, 'P0001', 'La cuenta solo tiene $0.00 a favor.', 'una familia no usa el dinero de otra');
select throws_ok($$select public.admin_aplicar_credito(pg_temp.id('fam'), 1700, pg_temp.lineas('c_beto:100'), null, gen_random_uuid())$$, 'HTM02', null, 'ni paga cargos ajenos');
select pg_temp.guardar('cr', public.admin_aplicar_credito(pg_temp.id('fam'), 1700, pg_temp.lineas('c_luis2:1500'), null, pg_temp.id('k_cr'))::text);
select results_eq($$select x ->> 'pago_id', (x ->> 'importe_centavos')::int from jsonb_array_elements(current_setting('t27.cr')::jsonb -> 'aplicaciones') x$$,
  $$values (pg_temp.id('ant')::text, 700), (pg_temp.id('of')::text, 800)$$, 'consume primero el pago más antiguo por fecha');
select is(pg_temp.reporte('ingresos_pagos'), current_setting('t27.ingresos')::bigint, 'aplicar saldo no es un ingreso');
select is((select count(*)::text from public.pagos where recibo_numero is not null), current_setting('t27.recibos'), 'ni emite recibos');
select is((public.admin_aplicar_credito(pg_temp.id('fam'), 1700, pg_temp.lineas('c_luis2:1500:' || (pg_temp.pendiente('c_luis2') + 1500)), null, pg_temp.id('k_cr')) ->> 'repetido')::boolean, true, 'el doble clic no aplica dos veces');
select is(pg_temp.credito('fam'), 200, 'queda el saldo correcto');

-- ─── Pago de oficina ───────────────────────────────────────────────────────
select pg_temp.emitir('c_beto2', 4, '2024-02-01');
select pg_temp.guardar('k_of', gen_random_uuid()::text);
select pg_temp.guardar('foto', pg_temp.foto());
select throws_ok($$select public.admin_cobrar(pg_temp.id('otra'), 'efectivo', '2024-04-02', null, 7000, 0, pg_temp.lineas('c_beto:6000', 'c_beto2:1000'), pg_temp.id('banco'), '2024-04-02', null, null, null, null, pg_temp.id('k_of'))$$,
  'P0001', 'Un pago en efectivo se registra en una caja.', 'efectivo en banco: nada se registra');
select is(pg_temp.foto(), current_setting('t27.foto'), 'el pago de oficina también es todo o nada');
select pg_temp.guardar('of2', public.admin_cobrar(pg_temp.id('otra'), 'transferencia', '2024-04-02', 'OF-778', 7000, 0, pg_temp.lineas('c_beto:6000', 'c_beto2:1000'), pg_temp.id('banco'), '2024-04-02', null, null, null, null, pg_temp.id('k_of')) ->> 'pago_id');
select results_eq($$select pg_temp.pendiente('c_beto'), pg_temp.pendiente('c_beto2'), (select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('of2'))$$,
  $$values (0, 5000, 1)$$, 'registra, distribuye y asienta en una operación');
select is(public.admin_cobrar(pg_temp.id('otra'), 'transferencia', '2024-04-02', 'OF-778', 7000, 0, pg_temp.lineas('c_beto:6000:6000', 'c_beto2:1000:6000'), pg_temp.id('banco'), '2024-04-02', null, null, null, null, pg_temp.id('k_of')) ->> 'pago_id',
  pg_temp.id('of2')::text, 'repetir la clave no registra otro pago');
select throws_ok($$select public.admin_cobrar(pg_temp.id('otra'), 'transferencia', '2024-04-02', 'of 778', 7000, 7000, '[]', pg_temp.id('banco'), '2024-04-02', null, null, null, null, gen_random_uuid())$$,
  'HTM01', null, 'otra clave con la misma transferencia pide motivo');

-- ─── Comprobante de un pago ya registrado ───────────────────────────────────
reset role;
select pg_temp.enviar('ev', 7000, 'cargos', 2000, pg_temp.lineas('c_beto2:5000'), 'otra', '97270000-0000-4000-8000-000000000002');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select pg_temp.guardar('ingresos', pg_temp.reporte('ingresos_pagos')::text), pg_temp.guardar('recibos', (select count(*)::text from public.pagos where recibo_numero is not null));
select throws_ok($$select public.admin_vincular_comprobante(pg_temp.id('ev'), pg_temp.id('of'), null, null, gen_random_uuid())$$, 'P0001',
  'Elige un pago vigente que la administración registró para esta misma cuenta y área.', 'no se vincula al pago de otra familia');
select throws_ok($$select public.admin_vincular_comprobante(pg_temp.id('ev'), pg_temp.id('q1'), null, null, gen_random_uuid())$$, 'P0001', null, 'ni al pago que ya trae su comprobante');
select pg_temp.guardar('k_ev', gen_random_uuid()::text);
select is(public.admin_vincular_comprobante(pg_temp.id('ev'), pg_temp.id('of2'), null, null, pg_temp.id('k_ev')) ->> 'tipo', 'evidencia', 'el comprobante queda como evidencia');
select is((public.admin_vincular_comprobante(pg_temp.id('ev'), pg_temp.id('of2'), null, null, pg_temp.id('k_ev')) ->> 'repetido')::boolean, true, 'repetir devuelve lo mismo');
select results_eq($$select pg_temp.reporte('ingresos_pagos'), (select count(*)::text from public.pagos where recibo_numero is not null), pg_temp.pendiente('c_beto2'), pg_temp.credito('otra')$$,
  $$values (current_setting('t27.ingresos')::bigint, current_setting('t27.recibos'), 5000, 0)$$, 'sin otro ingreso, recibo, aplicación ni crédito');
select throws_ok($$select pg_temp.cerrar('ev', 7000, 7000, '[]', 'x')$$, 'P0001', 'El pago ya fue revisado. Recarga la página.', 'una evidencia ya no se cierra');
reset role;
select throws_ok($$select pg_temp.enviar('ev2', 7000, 'anticipo', 7000, '[]', 'otra', '97270000-0000-4000-8000-000000000002', p_archivo => 'ev')$$, 'P0001', null, 'ese archivo tampoco se reenvía');
-- El mismo archivo desde otra familia: ella no se entera; la administración sí.
select lives_ok($$select pg_temp.enviar('ev3', 7000, 'anticipo', 7000, '[]', p_archivo => 'ev')$$, 'otra familia puede enviar el mismo archivo sin recibir pistas');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select is(public.admin_vista_cobro(null, pg_temp.id('ev3')) #>> '{coincidencias,0,otra_familia}', 'true', 'la revisión avisa que ese dinero ya está en otra cuenta');
select throws_ok($$select pg_temp.cerrar('ev3', 7000, 7000, '[]')$$, 'HTM01', null, 'una transferencia no genera dos ingresos sin una decisión motivada');
select public.admin_observar_pago(pg_temp.id('ev3'), 'Es el comprobante de otro pago.');
select throws_ok($$select public.admin_reabrir_comprobante(pg_temp.id('ev3'), 'x', gen_random_uuid())$$, 'P0001', 'Solo se reabre un comprobante vinculado a otro pago.', 'un observado no se reabre');
select public.admin_anular_pago(pg_temp.id('of2'), 'Se registró en la cuenta equivocada', gen_random_uuid());
select lives_ok($$select public.admin_reabrir_comprobante(pg_temp.id('ev'), 'El pago de oficina se anuló', gen_random_uuid())$$, 'si el pago se anula, el comprobante vuelve a revisión');
select results_eq($$select estado, vinculado_a, revisado_por from public.pagos where id = pg_temp.id('ev')$$, $$values ('en_revision'::text, null::uuid, null::uuid)$$, 'con su archivo y su propuesta');
select lives_ok($$select pg_temp.cerrar('ev', 7000, 0, pg_temp.lineas('c_beto:1000', 'c_beto2:6000'), 'Se anuló el registro de oficina y se reparte de nuevo.')$$, 'y se cierra como cualquier otro');
select is((select count(*)::int from public.movimientos_financieros m where m.pago_id in (pg_temp.id('ev'), pg_temp.id('of2'))), 3, 'ingreso, reversión e ingreso nuevo');
select is((select sum(m.importe_centavos)::int from public.movimientos_financieros m where m.pago_id in (pg_temp.id('ev'), pg_temp.id('of2'))), 7000, 'el neto es una sola transferencia');

-- ─── Observación y nuevo envío ──────────────────────────────────────────────
reset role;
select pg_temp.enviar('obs', 900, 'anticipo', 900, '[]');
select is(privado.reclamo_en_pausa(pg_temp.id('fam'), pg_temp.id('c_luis2')), false, 'un anticipo no pausa reclamos');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select public.admin_observar_pago(pg_temp.id('obs'), 'La imagen está cortada.');
reset role;
select throws_ok($$select pg_temp.enviar('obs2', 900, 'ayuda', 0, '[]', p_sustituye => pg_temp.id('p1'))$$, 'P0001', 'El comprobante que corriges no está esperando corrección.', 'no se corrige un pago ya validado');
select throws_ok($$select pg_temp.enviar('obs2', 900, 'ayuda', 0, '[]', 'otra', '97270000-0000-4000-8000-000000000002', pg_temp.id('obs'))$$, 'P0001', 'El comprobante que corriges no está esperando corrección.', 'ni el de otra familia');
select lives_ok($$select pg_temp.enviar('obs2', 900, 'ayuda', 0, '[]', p_sustituye => pg_temp.id('obs'), p_archivo => 'obs')$$, 'el nuevo envío queda unido al observado y puede traer el mismo archivo');
select throws_ok($$select pg_temp.enviar('obs3', 900, 'ayuda', 0, '[]', p_sustituye => pg_temp.id('obs'))$$, 'P0001', 'Ya enviaste otro comprobante para esa corrección.', 'una corrección se responde una vez');
select results_eq($$select estado, nombre_original from public.pagos where id = pg_temp.id('obs')$$, $$values ('observado'::text, 'obs.pdf'::text)$$, 'el envío anterior se conserva');
select is(privado.reclamo_en_pausa(pg_temp.id('fam'), pg_temp.id('c_luis2')), true, 'pedir ayuda pausa los reclamos de la cuenta');
select is(privado.reclamo_en_pausa(pg_temp.id('otra'), pg_temp.id('c_beto')), false, 'no los de otra cuenta');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select lives_ok($$select pg_temp.cerrar('obs2', 900, 0, pg_temp.lineas('c_luis2:900'))$$, 'la ayuda se resuelve eligiendo destinos, sin explicación obligatoria');

-- ─── Asiento pendiente ─────────────────────────────────────────────────────
reset role;
select pg_temp.enviar('sin', 800, 'anticipo', 800, '[]');
update privado.politicas_cobro set asiento_pendiente = false;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select throws_ok($$select pg_temp.cerrar('sin', 800, 800, '[]', p_sin_asiento => 'Falta identificar el banco')$$, 'P0001', 'Elige la cuenta donde entró el dinero.', 'con la política estricta no se cierra sin cuenta');
reset role;
update privado.politicas_cobro set asiento_pendiente = true;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select is((pg_temp.cerrar('sin', 800, 800, '[]', p_sin_asiento => 'Falta identificar el banco') ->> 'asiento_pendiente')::boolean, true, 'con la excepción queda pendiente');
select results_eq($$select f ->> 'motivo_pendiente', f ->> 'responsable' from jsonb_array_elements(public.admin_pagos_por_registrar(100) -> 'filas') f where f ->> 'id' = pg_temp.id('sin')::text$$,
  $$values ('Falta identificar el banco'::text, 'ursu.comercial@ejemplo.test'::text)$$, 'Caja y bancos muestra la tarea con motivo y responsable');
select public.admin_registrar_pago_en_cuenta(pg_temp.id('sin'), pg_temp.id('banco'), '2024-05-01', gen_random_uuid());
select is((select count(*)::int from jsonb_array_elements(public.admin_pagos_por_registrar(100) -> 'filas') f where f ->> 'id' = pg_temp.id('sin')::text), 0, 'al registrarlo, la tarea desaparece');

-- ─── Tienda ────────────────────────────────────────────────────────────────
-- Se gasta el saldo para que el pedido nazca pendiente.
select public.admin_aplicar_credito(pg_temp.id('fam'), pg_temp.credito('fam'), pg_temp.lineas('c_luis2:' || least(pg_temp.credito('fam'), pg_temp.pendiente('c_luis2'))), null, gen_random_uuid());
select pg_temp.emitir('c_ana3', 1, '2024-03-01');
select is(pg_temp.credito('fam'), 0, 'sin saldo');
select pg_temp.pedir('c_ped2'), pg_temp.pedir('c_ped3');
reset role;
select pg_temp.enviar('mix', 3000, 'cargos', 0, pg_temp.lineas('c_ana3:1000', 'c_ped2:1000', 'c_ped3:1000'));
select is((select count(*)::int from public.pedidos where id in (pg_temp.id('ped_c_ped2'), pg_temp.id('ped_c_ped3')) and reserva_vence_en > now() + interval '4 days'), 0, 'la propuesta no prorroga la reserva');
update public.pedidos set reserva_vence_en = now() - interval '1 minute', confirmado_en = now() - interval '4 days' where id = pg_temp.id('ped_c_ped2');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select is(pg_temp.detalle($$select pg_temp.cerrar('mix', 3000, 0, pg_temp.lineas('c_ana3:1000', 'c_ped2:1000', 'c_ped3:1000'))$$) -> 0 ->> 'motivo', 'reserva_vencida',
  'un pedido vencido se detecta aunque nadie lo haya liberado');
select public.admin_cancelar_pedido(pg_temp.id('ped_c_ped2'), 'Venció', gen_random_uuid());
select is(pg_temp.detalle($$select pg_temp.cerrar('mix', 3000, 0, pg_temp.lineas('c_ana3:1000', 'c_ped2:1000', 'c_ped3:1000'))$$) -> 0 ->> 'motivo', 'anulado', 'y cancelado, también');
select is(jsonb_array_length(pg_temp.detalle($$select pg_temp.cerrar('mix', 3000, 0, pg_temp.lineas('c_ana3:1000', 'c_ped2:1000', 'c_ped3:1000'))$$)), 1, 'los demás destinos no se marcan');
select lives_ok($$select pg_temp.cerrar('mix', 3000, 1000, pg_temp.lineas('c_ana3:1000', 'c_ped3:1000'), 'El pedido venció: ese importe queda a favor.')$$, 'el resto del reparto se confirma');
select public.admin_cancelar_pedido(pg_temp.id('ped_c_ped3'), 'Sin talla', gen_random_uuid());
select results_eq($$select pg_temp.pendiente('c_ana3'), pg_temp.credito('fam'), (select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('mix'))$$,
  $$values (5000, 2000, 1)$$, 'cancelar después libera solo ese destino y conserva el ingreso');

-- ─── Corrección y anulación ────────────────────────────────────────────────
select pg_temp.guardar('propuesta', (select md5(string_agg(l::text, ',' order by l.cargo_id)) from public.propuesta_lineas l join public.propuestas_pago p on p.id = l.propuesta_id where p.pago_id = pg_temp.id('mix')));
select pg_temp.guardar('a_ana3', (select id::text from public.aplicaciones_pago where pago_id = pg_temp.id('mix') and cargo_id = pg_temp.id('c_ana3')));
select throws_ok($$select public.admin_reasignar_pago(pg_temp.id('p1'), array[pg_temp.id('a_ana3')], '[]', 'x', null, gen_random_uuid())$$, 'P0001', null, 'no se corrige la aplicación de otro pago');
select throws_ok($$select public.admin_reasignar_pago(pg_temp.id('mix'), array[pg_temp.id('a_ana3')], pg_temp.lineas('c_luis2:3001:' || pg_temp.pendiente('c_luis2')), 'x', null, gen_random_uuid())$$, null, null, 'ni se reasigna más de lo que tiene el pago');
select pg_temp.guardar('k_re', gen_random_uuid()::text), pg_temp.guardar('v_ana3', pg_temp.pendiente('c_ana3')::text);
select pg_temp.guardar('re', public.admin_reasignar_pago(pg_temp.id('mix'), array[pg_temp.id('a_ana3')], pg_temp.lineas('c_ana3:2500'), 'Va todo a Ana', 'Movimos tu saldo a Ana.', pg_temp.id('k_re'))::text);
select results_eq($$select pg_temp.pendiente('c_ana3'), pg_temp.credito('fam')$$, $$values (3500, 500)$$, 'compensa y reaplica en una operación, también sobre el mismo cargo');
select is((public.admin_reasignar_pago(pg_temp.id('mix'), array[pg_temp.id('a_ana3')], pg_temp.lineas('c_ana3:2500:5000'), 'Va todo a Ana', 'Movimos tu saldo a Ana.', pg_temp.id('k_re')) ->> 'repetido')::boolean, true, 'repetir no vuelve a mover');
select is((select count(*)::int from public.aplicaciones_pago where pago_id = pg_temp.id('mix')), 5, 'el historial conserva originales y compensaciones');
select is((select md5(string_agg(l::text, ',' order by l.cargo_id)) from public.propuesta_lineas l join public.propuestas_pago p on p.id = l.propuesta_id where p.pago_id = pg_temp.id('mix')), current_setting('t27.propuesta'), 'la propuesta original no cambia');
select is((select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('mix')), 1, 'ni el ingreso');
-- Una emisión posterior toma el saldo; anular el pago revierte también eso.
select pg_temp.emitir('c_caro2', 3, '2024-02-01');
select public.admin_aplicar_saldo(pg_temp.id('c_caro2'), gen_random_uuid());
select pg_temp.emitir('c_ana4', 1, '2024-04-01');
select is(pg_temp.pendiente('c_ana4'), 5500, 'el saldo del pago cubre parte del cargo nuevo');
select public.admin_anular_pago(pg_temp.id('mix'), 'El dinero no llegó', gen_random_uuid());
select results_eq($$select pg_temp.pendiente('c_ana3'), pg_temp.pendiente('c_ana4'), pg_temp.credito('fam'), (select sum(importe_centavos)::int from public.movimientos_financieros where pago_id = pg_temp.id('mix'))$$,
  $$values (6000, 6000, 0, 0)$$, 'anular revierte todas las aplicaciones, también las automáticas, y el ingreso una vez');
select throws_ok($$select pg_temp.cerrar('mix', 3000, 3000, '[]', 'x')$$, 'P0001', 'El pago ya fue revisado. Recarga la página.', 'un pago anulado no se vuelve a cerrar');

-- ─── Lo que lee la familia después ──────────────────────────────────────────
select pg_temp.como('97270000-0000-4000-8000-000000000001');
select results_eq($$select (r ->> 'recibido_centavos')::int, (r ->> 'credito_aprobado_centavos')::int, r #>> '{explicaciones,0,texto}' from public.resultado_pago(pg_temp.id('p2')) r$$,
  $$values (7500, 6000, 'Caro ya estaba pagada: queda a favor.'::text)$$, 'la familia lee lo aprobado y su explicación');
select results_eq($$select (l ->> 'pedido_centavos')::int, (l ->> 'aprobado_centavos')::int from jsonb_array_elements(public.resultado_pago(pg_temp.id('p2')) -> 'lineas') l order by 1$$,
  $$values (1500, 1500), (6000, 0)$$, 'línea por línea');
select ok(public.resultado_pago(pg_temp.id('mix'))::text !~ 'Va todo a Ana', 'sin el motivo interno de la corrección');
reset role;
update public.familia_alumnos set revocado_en = now() - interval '1 second' where familia_id = pg_temp.id('fam') and alumno_id = pg_temp.id('caro');
set local role authenticated;
select pg_temp.como('97270000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.propuesta_lineas where cargo_id = pg_temp.id('c_caro')), 0, 'sin vínculo con el alumno, la línea deja de leerse');
select is((select count(*)::int from jsonb_array_elements(public.resultado_pago(pg_temp.id('p2')) -> 'lineas') l where l ->> 'cargo_id' is null and l ->> 'concepto' is null), 1, 'y el resultado conserva el importe sin identificar el cargo');
reset role;
select throws_ok($$select pg_temp.enviar('rev', 100, 'cargos', 0, pg_temp.lineas('c_caro2:100'))$$, '42501', null, 'ni puede proponer pagos para ese alumno');

-- ─── Inmutabilidad y cuadre final ──────────────────────────────────────────
select throws_ok(q, 'P0001', null, 'inmutable: ' || q) from unnest(array[
  'update public.propuestas_pago set modo = modo', 'delete from public.propuesta_lineas', 'update public.operaciones_cobro set nota = null',
  'delete from public.operacion_cobro_aplicaciones']) q;
select throws_ok($q$do $x$ begin
  insert into public.propuestas_pago (pago_id, modo, declarado_centavos, lineas_centavos, credito_centavos, por_asignar_centavos, huella, enviada_por)
  select id, 'cargos', 700, 600, 100, 0, md5('x'), registrado_por from public.pagos where id = pg_temp.id('of');
  set constraints all immediate; end $x$$q$, 'P0001', 'La distribución propuesta no coincide con el comprobante.', 'la base rechaza una propuesta que no suma');
set constraints all deferred;
select throws_ok($q$do $x$ begin
  insert into public.operaciones_cobro (area_id, clave_operacion, huella, tipo, familia_id, aplicado_centavos, resultado, creado_por)
  values ('0a000000-0000-4000-8000-000000000002', gen_random_uuid(), md5('x'), 'credito', pg_temp.id('fam'), 100, '{}', 'd0000000-0000-4000-8000-000000000002');
  set constraints all immediate; end $x$$q$, 'P0001', 'La operación no coincide con sus aplicaciones.', 'y una operación que no coincide con sus aplicaciones');
set constraints all deferred;
select is_empty($$select p.id from public.pagos p where p.estado = 'validado' and privado.aplicado_de_pago(p.id) not between 0 and p.importe_centavos
  union all select c.id from public.cargos c where privado.aplicado_a_cargo(c.id) not between 0 and c.importe_centavos
  union all select p.id from public.pagos p where p.estado <> 'validado' and privado.aplicado_de_pago(p.id) <> 0$$, 'ningún pago ni cargo queda fuera de sus límites');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select is(pg_temp.reporte('pagos_validados'), pg_temp.reporte('pagos_aplicado') + pg_temp.reporte('saldo_a_favor'), 'el reporte cuadra: validado = aplicado + a favor');
select is(pg_temp.reporte('pagos_descuadrados'), 0::bigint, 'cada pago está en caja una vez o ninguna');
select lives_ok('set constraints all immediate', 'las garantías diferidas se cumplen');
select * from finish();
rollback;
