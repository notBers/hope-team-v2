-- T022, tercera entrega (D034): historial de la cola de envíos con más de
-- 1.000 envíos y bandeja familiar de avisos con cursor. Datos ficticios; todo
-- se deshace al final.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
grant execute on function pg_temp.como(text) to authenticated, anon;

-- ─── Datos: 1.260 envíos de dos familias nuevas, con horas repetidas ──────
insert into public.familias (id, nombre) values
  ('98200000-0000-4000-8000-0000000000f1', 'Familia Cola Ñandú'),
  ('98200000-0000-4000-8000-0000000000f2', 'Familia Cola Otra');
insert into public.envios (area_id, id, clave, tipo, familia_id, periodo, estado, intentos, ultimo_error, creado_por, creado_en)
select '0a000000-0000-4000-8000-000000000001'::uuid, ('98200000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
  'prueba-cola:' || n, 'recordatorio',
  case when n % 3 = 0 then '98200000-0000-4000-8000-0000000000f2' else '98200000-0000-4000-8000-0000000000f1' end::uuid,
  date '2026-01-01',
  case when n % 10 = 0 then 'fallido' when n % 7 = 0 then 'omitido' when n % 2 = 0 then 'enviado' else 'pendiente' end,
  case when n % 10 = 0 then 3 when n % 2 = 0 then 1 else 0 end,
  case when n % 10 = 0 then 'Fallo simulado del canal.' end,
  'd0000000-0000-4000-8000-000000000001',
  -- Parejas con la misma hora: el orden desempata por id.
  timestamptz '2026-02-01 12:00:00+00' + ((n / 2) * interval '1 hour')
from generate_series(1, 1260) n;
-- Intentos del envío 10 (fallido): tres, en orden.
insert into public.envio_intentos (envio_id, numero, iniciado_por, iniciado_en, terminado_en, resultado, detalle)
select '98200000-0000-4000-8000-00000000000a', i, 'd0000000-0000-4000-8000-000000000001',
  timestamptz '2026-02-02 10:00:00+00' + i * interval '1 minute', timestamptz '2026-02-02 10:00:00+00' + i * interval '1 minute', 'fallido', 'Fallo simulado del canal.'
from generate_series(1, 3) i;
-- Bordes de día en Ciudad de México: 05:59 UTC del 1 de marzo es el 28 de febrero.
update public.envios set creado_en = timestamptz '2026-03-01 05:59:00+00' where id = '98200000-0000-4000-8000-000000000001';
update public.envios set creado_en = timestamptz '2026-03-01 06:00:00+00' where id = '98200000-0000-4000-8000-000000000003';

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');

create function pg_temp.h(p_estado text, p_texto text, p_desde date, p_hasta date, p_limite integer, p_desplazamiento integer)
returns jsonb language sql as $$
  select public.admin_historial_envios(p_estado, 'recordatorio', p_texto, p_desde, p_hasta, p_limite, p_desplazamiento)
$$;
grant execute on function pg_temp.h(text, text, date, date, integer, integer) to authenticated;

select is((pg_temp.h(null, 'cola', null, null, 25, 0) ->> 'total')::int, 1260, 'el total cuenta todos los envíos filtrados, no la página');
select is(jsonb_array_length(pg_temp.h(null, 'cola', null, null, 25, 0) -> 'filas'), 25, 'la página trae 25 filas');
select is((pg_temp.h('fallido', 'cola', null, null, 25, 0) ->> 'total')::int, 126, 'filtra por estado en la base');
select is((select sum(v::int)::int from jsonb_each_text(pg_temp.h('fallido', 'cola', null, null, 25, 0) -> 'por_estado') x(k, v)), 1260,
  'los recuentos por estado ignoran el estado elegido');
select is((pg_temp.h(null, 'cola', null, null, 25, 0) -> 'por_estado' ->> 'pendiente')::int,
  (select count(*)::int from public.envios where clave like 'prueba-cola:%' and estado = 'pendiente'), 'recuento de pendientes correcto');
select is((pg_temp.h(null, 'cola', null, null, 25, 0) -> 'cola' ->> 'fallido')::int,
  (select count(*)::int from public.envios where estado = 'fallido'), 'el estado de la cola cuenta todos los envíos');
select is((pg_temp.h(null, 'nandu', null, null, 25, 0) ->> 'total')::int, 840, 'busca por familia sin tildes');
select is((pg_temp.h(null, 'ñandú cola', null, null, 25, 0) ->> 'total')::int, 840, 'y con varias palabras');

-- Recorrer todas las páginas no omite ni duplica, con horas repetidas.
create temp table recorrido as
select (f ->> 'id')::uuid as id, (f ->> 'creado_en')::timestamptz as creado_en, p * 100 + o as pos
from generate_series(0, 12) p
cross join lateral jsonb_array_elements(pg_temp.h(null, 'cola', null, null, 100, p * 100) -> 'filas') with ordinality x(f, o);
select is((select count(*)::int from recorrido), 1260, 'el recorrido por páginas trae 1.260 filas');
select is((select count(distinct id)::int from recorrido), 1260, 'sin repetir ninguna');
select ok(not exists (
  select 1 from recorrido a join recorrido b on b.pos = a.pos + 1
  where (b.creado_en, b.id) > (a.creado_en, a.id)), 'en orden por hora e id, del más reciente al más antiguo');
select is(jsonb_array_length(pg_temp.h(null, 'cola', null, null, 100, 1300) -> 'filas'), 0, 'una página fuera de rango viene vacía');

-- Días de Ciudad de México.
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.h(null, 'cola', '2026-03-01', '2026-03-01', 100, 0) -> 'filas') f
  where f ->> 'id' = '98200000-0000-4000-8000-000000000001'), 'las 23:59 de Ciudad de México del 28 de febrero no entran en marzo');
select ok(exists (select 1 from jsonb_array_elements(pg_temp.h(null, 'cola', '2026-03-01', '2026-03-01', 100, 0) -> 'filas') f
  where f ->> 'id' = '98200000-0000-4000-8000-000000000003'), 'la medianoche de Ciudad de México del 1 de marzo sí');

-- Intentos de cada envío, en orden.
select is((select f -> 'historial' from jsonb_array_elements(pg_temp.h('fallido', 'nandu', null, null, 100, 0) -> 'filas') f
  where f ->> 'id' = '98200000-0000-4000-8000-00000000000a') -> 2 ->> 'numero', '3', 'los intentos llegan con el envío y en orden');

select throws_ok($$select public.admin_historial_envios('borrado')$$, 'P0001', 'Elige un estado de envío válido.', 'un estado desconocido se rechaza');
select throws_ok($$select public.admin_historial_envios(null, null, null, '2026-03-02', '2026-03-01')$$, 'P0001', 'La fecha final es anterior a la inicial.', 'y un intervalo invertido');
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_historial_envios()$$, '42501', null, 'una familia no lee la cola');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_historial_envios()$$, '42501', null, 'ni el responsable');

-- ─── Avisos de la familia con cursor ──────────────────────────────────────
reset role;
insert into public.avisos (id, titulo, cuerpo, audiencia, audiencia_id, estado, creado_por, publicado_por, publicado_en)
select ('98200000-0000-4000-8000-1' || lpad(n::text, 11, '0'))::uuid, 'Aviso de prueba ' || n, 'Texto ' || n, 'familia',
  'a0000000-0000-4000-8000-0000000000f1', 'publicado', 'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
  timestamptz '2026-03-01 12:00:00+00' + ((n / 2) * interval '1 day')
from generate_series(1, 45) n;
insert into public.aviso_destinatarios (aviso_id, familia_id, visto_en, visto_por)
select ('98200000-0000-4000-8000-1' || lpad(n::text, 11, '0'))::uuid, 'a0000000-0000-4000-8000-0000000000f1',
  case when n <= 40 then now() end, case when n <= 40 then 'a0000000-0000-4000-8000-000000000001'::uuid end
from generate_series(1, 45) n;
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');

select set_config('t.total', (public.avisos_familiares() ->> 'total'), true);
select cmp_ok(current_setting('t.total')::int, '>=', 45, 'la familia ve sus avisos publicados');
select is(jsonb_array_length(public.avisos_familiares() -> 'filas'), 20, 'la primera carga trae 20');
select ok((public.avisos_familiares() ->> 'sin_leer')::int >= 5, 'y cuenta los no leídos');
-- Cursor en la fila 20 (empate de hora con la 21): trae las 20 más 20.
select set_config('t.c', (public.avisos_familiares() -> 'filas' -> 19) ->> 'publicado_en', true);
select set_config('t.cid', (public.avisos_familiares() -> 'filas' -> 19) ->> 'id', true);
select is(jsonb_array_length(public.avisos_familiares(current_setting('t.c')::timestamptz, current_setting('t.cid')::uuid) -> 'filas'), 40,
  'Cargar más conserva lo visto y trae 20 más');
select is((select array_agg(f ->> 'id') from jsonb_array_elements(public.avisos_familiares(current_setting('t.c')::timestamptz, current_setting('t.cid')::uuid) -> 'filas') with ordinality x(f, o) where o <= 20),
  (select array_agg(f ->> 'id') from jsonb_array_elements(public.avisos_familiares() -> 'filas') f), 'las primeras 20 no cambian');
select throws_ok($$select public.avisos_familiares(now(), null)$$, '22023', 'El punto de la lista no es válido.', 'un cursor a medias se rechaza');
select pg_temp.como('b0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from jsonb_array_elements(public.avisos_familiares(null, null, 100) -> 'filas') f where f ->> 'titulo' like 'Aviso de prueba %'), 0,
  'otra familia no ve esos avisos');

reset role;
select * from finish();
rollback;
