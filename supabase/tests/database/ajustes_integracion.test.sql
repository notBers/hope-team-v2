-- Categorías de producto, mínimo y SKU de variantes, área del registro de
-- cambios y sus permisos de lectura. Datos ficticios; todo se deshace.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', case p
    when 'equipo' then 'd0000000-0000-4000-8000-000000000001'
    when 'comercial' then 'd0000000-0000-4000-8000-000000000002'
    when 'general' then 'd0000000-0000-4000-8000-000000000003'
    when 'consulta' then '96500000-0000-4000-8000-0000000000c2'
    when 'familia' then 'a0000000-0000-4000-8000-000000000001' end)::text, true);
  select null::void;
$$;
create temp table ids (k text primary key, v uuid);
grant select, insert on ids to authenticated;
create function pg_temp.id(p text) returns uuid language sql stable as $$ select v from ids where k = p $$;
create function pg_temp.guardar(p text, x uuid) returns uuid language sql as $$ insert into ids values (p, x) returning v $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users (id, aud, role, email) values ('96500000-0000-4000-8000-0000000000c2', 'authenticated', 'authenticated', 'ajustes.consulta@ejemplo.test');
insert into public.administradores (user_id, nombre, general) values ('96500000-0000-4000-8000-0000000000c2', 'Consulta comercial', false);
insert into public.administrador_areas (user_id, area_id, nivel) values ('96500000-0000-4000-8000-0000000000c2', '0a000000-0000-4000-8000-000000000002', 'consulta');

-- ─── Permisos ──────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', f, 'execute'), 'una visita no llama ' || f) from unnest(array[
  'public.admin_guardar_categoria_producto(uuid, text, integer)', 'public.admin_archivar_categoria_producto(uuid, boolean)',
  'public.admin_fijar_minimo_variante(uuid, integer)', 'public.familia_cancelar_solicitud(uuid)']) f;
set local role authenticated;
select pg_temp.como(q) from (values ('equipo')) v (q);
select throws_ok($$select public.admin_guardar_categoria_producto(null, 'Del equipo', 1)$$, '42501', null, 'el equipo no crea categorías de producto');
select pg_temp.como('consulta');
select throws_ok($$select public.admin_guardar_categoria_producto(null, 'De consulta', 1)$$, '42501', null, 'quien solo consulta tampoco');
select pg_temp.como('familia');
select throws_ok($$select public.admin_guardar_categoria_producto(null, 'De familia', 1)$$, '42501', null, 'ni una familia');

-- ─── Categorías ────────────────────────────────────────────────────────────
select pg_temp.como('comercial');
select pg_temp.guardar('cat', public.admin_guardar_categoria_producto(null, '  Luces  ', 5));
select results_eq($$select nombre, orden from public.categorias_producto where id = pg_temp.id('cat')$$, $$values ('Luces'::text, 5)$$, 'se crea sin espacios sobrantes');
select throws_ok($$select public.admin_guardar_categoria_producto(null, 'LUCES', 1)$$, 'P0001', 'Ya existe una categoría con ese nombre.', 'nombre único sin distinguir mayúsculas');
select throws_ok($$select public.admin_guardar_categoria_producto(null, '  ', 1)$$, 'P0001', null, 'pide nombre');
select throws_ok($$select public.admin_guardar_categoria_producto(gen_random_uuid(), 'Nada', 1)$$, 'P0001', 'No existe esa categoría.', 'no edita lo que no existe');
select lives_ok($$select public.admin_guardar_categoria_producto(pg_temp.id('cat'), 'Iluminación', null)$$, 'se renombra');
select results_eq($$select nombre, orden from public.categorias_producto where id = pg_temp.id('cat')$$, $$values ('Iluminación'::text, 5)$$, 'sin orden nuevo conserva el que tenía');
select pg_temp.guardar('prod', public.admin_guardar_producto(null, 'Lámpara', null, null, pg_temp.id('cat')));
select throws_ok($$select public.admin_archivar_categoria_producto(pg_temp.id('cat'), true)$$,
  'P0001', 'La categoría tiene productos activos. Cámbialos de categoría o archívalos primero.', 'con productos activos no se archiva');
select public.admin_archivar_producto(pg_temp.id('prod'), true);
select lives_ok($$select public.admin_archivar_categoria_producto(pg_temp.id('cat'), true)$$, 'con sus productos archivados sí');
select throws_ok($$select public.admin_guardar_producto(null, 'Faro', null, null, pg_temp.id('cat'))$$, 'P0001', 'Elige una categoría activa.', 'no entra un producto nuevo');
select throws_ok($$select public.admin_archivar_producto(pg_temp.id('prod'), false)$$, 'P0001', 'Elige una categoría activa.', 'ni se restaura dentro de ella');
select lives_ok($$select public.admin_archivar_categoria_producto(pg_temp.id('cat'), false)$$, 'se restaura');
select lives_ok($$select public.admin_archivar_producto(pg_temp.id('prod'), false)$$, 'y entonces el producto');

-- ─── Mínimo y SKU ──────────────────────────────────────────────────────────
select pg_temp.guardar('var', public.admin_guardar_variante(null, pg_temp.id('prod'), 'Única', 1000, 3, ' lz-1 '));
select lives_ok($$select public.admin_fijar_minimo_variante(pg_temp.id('var'), 0)$$, 'mínimo 0');
select lives_ok($$select public.admin_fijar_minimo_variante(pg_temp.id('var'), 1000)$$, 'mínimo 1000');
select throws_ok($$select public.admin_fijar_minimo_variante(pg_temp.id('var'), -1)$$, 'P0001', 'El mínimo va de 0 a 1000 unidades.', 'no negativo');
select throws_ok($$select public.admin_fijar_minimo_variante(pg_temp.id('var'), 1001)$$, 'P0001', null, 'ni mayor que 1000');
select throws_ok($$select public.admin_fijar_minimo_variante(pg_temp.id('var'), null)$$, 'P0001', null, 'ni nulo');
select throws_ok($$select public.admin_fijar_minimo_variante(gen_random_uuid(), 1)$$, 'P0001', 'No existe esa variante.', 'variante inexistente');
select is((select minimo from public.variantes where id = pg_temp.id('var')), 1000, 'queda guardado');
select public.admin_guardar_variante(pg_temp.id('var'), null, 'Única', 1100, null, null);
select is((select sku from public.variantes where id = pg_temp.id('var')), 'LZ-1', 'sin SKU nuevo se conserva');
select public.admin_guardar_variante(pg_temp.id('var'), null, 'Única', 1100, null, '  ');
select is((select sku from public.variantes where id = pg_temp.id('var')), null, 'la cadena vacía lo borra');
select pg_temp.como('equipo');
select throws_ok($$select public.admin_fijar_minimo_variante(pg_temp.id('var'), 1)$$, '42501', null, 'el equipo no toca el inventario');

-- ─── Registro de cambios por área ──────────────────────────────────────────
select pg_temp.guardar('alumno', public.admin_crear_alumno('Nora', 'Registro', 'e0000000-0000-4000-8000-000000000001'));
reset role;
-- Entradas de cada tipo, como las escribe privado.registrar.
select privado.registrar(e, gen_random_uuid(), null, 'prueba_registro', '{}', 'd0000000-0000-4000-8000-000000000001')
from unnest(array['album', 'alumno', 'categoria', 'documento', 'foto', 'entrenador', 'ubicacion', 'serie_actividad',
  'categoria_producto', 'tienda', 'producto', 'voucher', 'mecanico', 'familia', 'invitacion', 'programador_emision']) e;
select is((select count(*)::int from public.registro_cambios where accion = 'prueba_registro' and area_id = '0a000000-0000-4000-8000-000000000001'), 8, 'lo deportivo queda en el área de la academia');
select is((select count(*)::int from public.registro_cambios where accion = 'prueba_registro' and area_id = '0a000000-0000-4000-8000-000000000002'), 5, 'tienda y taller, en la comercial');
select is((select count(*)::int from public.registro_cambios where accion = 'prueba_registro' and area_id is null), 3, 'lo común queda sin área');

set local role authenticated;
select pg_temp.como('equipo');
select set_eq($$select entidad from public.registro_cambios where accion = 'prueba_registro'$$,
  $$values ('album'), ('alumno'), ('categoria'), ('documento'), ('foto'), ('entrenador'), ('ubicacion'), ('serie_actividad')$$, 'Tata ve el historial deportivo y nada comercial');
select ok(exists (select 1 from public.registro_cambios where alumno_id = pg_temp.id('alumno') and accion = 'crear'), 'incluido el de sus alumnos');
select is((select count(*)::int from public.registro_cambios where area_id is distinct from '0a000000-0000-4000-8000-000000000001'), 0, 'ninguna entrada de otra área');
select pg_temp.como('comercial');
select set_eq($$select entidad from public.registro_cambios where accion = 'prueba_registro'$$,
  $$values ('categoria_producto'), ('tienda'), ('producto'), ('voucher'), ('mecanico')$$, 'Ursu ve lo comercial y nada deportivo');
select is((select count(*)::int from public.registro_cambios where area_id is distinct from '0a000000-0000-4000-8000-000000000002'), 0, 'ninguna entrada de otra área');
select ok(exists (select 1 from public.registro_cambios where entidad = 'categoria_producto' and entidad_id = pg_temp.id('cat') and accion = 'archivar'), 'con el historial de sus categorías');
select pg_temp.como('general');
select set_eq($$select entidad from public.registro_cambios where accion = 'prueba_registro'$$,
  $$values ('familia'), ('invitacion'), ('programador_emision')$$, 'la general sin áreas solo ve lo común');
select pg_temp.como('familia');
select is((select count(*)::int from public.registro_cambios), 0, 'una familia no lee el registro');
reset role;

select * from finish();
rollback;
