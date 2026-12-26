-- T027 (PR B): lecturas de las pantallas de cobro. familia_destinos_pago solo
-- muestra la cuenta propia y sus propios comprobantes; los vinculados llegan al
-- historial de la administración y al de la familia. Todo se deshace al final.
begin;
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

-- ─── Destinos de la familia ────────────────────────────────────────────────
reset role;
-- La otra familia propone 30 a Caro, que comparten; la propia, 25 a Ana.
select pg_temp.enviar('de_otra', 3000, 'cargos', 0, pg_temp.lineas('c_caro:3000'), 'otra', '97270000-0000-4000-8000-000000000002');
select pg_temp.enviar('propio', 2500, 'cargos', 0, pg_temp.lineas('c_ana:2500'));
set local role authenticated;
select pg_temp.como('97270000-0000-4000-8000-000000000001');
create temp table vista_fam as select public.familia_destinos_pago(pg_temp.id('fam'), '0a000000-0000-4000-8000-000000000002') v;
grant select on vista_fam to authenticated;
select is((select jsonb_array_length(v -> 'cargos') from vista_fam), 4, 'la familia ve sus tres mensualidades y su pedido');
select is((select (e ->> 'en_revision_propio_centavos')::int from vista_fam, jsonb_array_elements(v -> 'cargos') e where e ->> 'cargo_id' = pg_temp.id('c_ana')::text),
  2500, 've lo que su propio comprobante propone para Ana');
select is((select (e ->> 'en_revision_propio_centavos')::int from vista_fam, jsonb_array_elements(v -> 'cargos') e where e ->> 'cargo_id' = pg_temp.id('c_caro')::text),
  0, 'no ve lo que otra familia propone para Caro');
select is((select (v ->> 'en_revision_centavos')::int from vista_fam), 2500, 'solo suma sus propios comprobantes en revisión');
select ok(not exists (select 1 from vista_fam, jsonb_array_elements(v -> 'cargos') e where e ->> 'cargo_id' = pg_temp.id('c_beto')::text),
  'no ve cargos de alumnos de otra familia');
select is((select v -> 'familia' ->> 'nombre' from vista_fam), 'Familia T27', 'devuelve el nombre de su cuenta');
select throws_ok($$select public.familia_destinos_pago(pg_temp.id('otra'), '0a000000-0000-4000-8000-000000000002')$$, '42501', 'No puedes enviar pagos para esa familia.', 'no lee la cuenta de otra familia');
select throws_ok($$select public.familia_destinos_pago(null, '0a000000-0000-4000-8000-000000000002')$$, '42501', 'No puedes enviar pagos para esa familia.', 'sin cuenta no lee nada');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok($$select public.familia_destinos_pago(pg_temp.id('fam'), '0a000000-0000-4000-8000-000000000002')$$, '42501', 'No puedes enviar pagos para esa familia.', 'un entrenador no lee la cuenta');
reset role;
select ok(not has_function_privilege('anon', 'public.familia_destinos_pago(uuid, uuid)', 'execute'), 'una visita no puede llamarla');

-- ─── Vinculados en los historiales ─────────────────────────────────────────
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select pg_temp.guardar('oficina', (public.admin_cobrar(pg_temp.id('fam'), 'transferencia', '2024-03-02', 'OF-T27', 2500, 0, pg_temp.lineas('c_ana:2500:6000:2500'),
  pg_temp.id('banco'), '2024-03-02', null, null, null, 'Es otra transferencia', gen_random_uuid()) ->> 'pago_id'));
create temp table cola as select public.admin_historial_pagos('en_revision', null, pg_temp.id('fam')) v;
grant select on cola to authenticated;
select is((select f ->> 'modo' from cola, jsonb_array_elements(v -> 'filas') f where f ->> 'id' = pg_temp.id('propio')::text), 'cargos', 'la cola dice cómo pidió repartir');
select lives_ok($$select public.admin_vincular_comprobante(pg_temp.id('propio'), pg_temp.id('oficina'), 'Ya lo registramos en oficina.', null, gen_random_uuid())$$,
  'el comprobante se vincula al pago de oficina');
create temp table vinc as select public.admin_historial_pagos('vinculado', null, pg_temp.id('fam')) v;
grant select on vinc to authenticated;
select is((select (v ->> 'total')::int from vinc), 1, 'la bandeja de vinculados lo lista');
select is((select (v -> 'filas' -> 0 ->> 'vinculado_a')::uuid from vinc), pg_temp.id('oficina'), 'dice a qué pago se vinculó');
select ok((select v -> 'filas' -> 0 ->> 'vinculado_recibo' from vinc) is not null, 'y el recibo de ese pago');
select throws_ok($$select public.admin_historial_pagos('otro')$$, 'P0001', 'Elige el estado de los pagos.', 'un estado desconocido se rechaza');
select pg_temp.como('97270000-0000-4000-8000-000000000001');
create temp table hist as select public.historial_pagos_cuenta(pg_temp.id('fam'), null, null, null, 50) v;
grant select on hist to authenticated;
select ok(exists (select 1 from hist, jsonb_array_elements(v -> 'filas') f where f ->> 'id' = pg_temp.id('propio')::text and f ->> 'estado' = 'vinculado'),
  'la familia ve su comprobante vinculado');
select is((select (v ->> 'importe_validado_centavos')::int from hist), 2500, 'el vinculado no suma dos veces al total validado');
select pg_temp.como('97270000-0000-4000-8000-000000000002');
create temp table hist_otra as select public.historial_pagos_cuenta(null, null, null, null, 50) v;
grant select on hist_otra to authenticated;
select ok(not exists (select 1 from hist_otra, jsonb_array_elements(v -> 'filas') f where f ->> 'id' = pg_temp.id('propio')::text),
  'otra familia no ve el vinculado ajeno');

-- El resultado nombra al hijo y el mes de cada línea, para quien puede verlo.
select pg_temp.como('97270000-0000-4000-8000-000000000001');
select is((select public.resultado_pago(pg_temp.id('propio')) -> 'lineas' -> 0 ->> 'alumno'), 'ana T27', 'la línea del resultado dice de qué hijo es');
select is((select public.resultado_pago(pg_temp.id('propio')) -> 'lineas' -> 0 ->> 'periodo_desde'), '2024-01-01', 'y de qué mes');
select pg_temp.como('97270000-0000-4000-8000-000000000002');
select throws_ok($$select public.resultado_pago(pg_temp.id('propio'))$$, 'P0001', 'No existe ese pago.', 'otra familia no lee el resultado ajeno');

select * from finish();
rollback;
