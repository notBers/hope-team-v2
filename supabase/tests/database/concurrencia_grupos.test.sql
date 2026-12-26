-- T003: archivar un grupo y asignarle un alumno al mismo tiempo no deja
-- asignaciones vigentes en un grupo archivado. Archivar una categoría y restaurar
-- uno de sus grupos tampoco debe dejar un grupo activo en una categoría archivada.
-- Cada escenario confirma sus transacciones mediante dblink y se limpia al final.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(16);

create temporary table fijos (clave text primary key, valor uuid) on commit drop;
insert into fijos values
  ('grupo', '99000000-0000-4000-8000-00000000c001'),
  ('alumno', '99000000-0000-4000-8000-00000000a001');

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    delete from public.registro_cambios
      where alumno_id = '99000000-0000-4000-8000-00000000a001' or entidad_id in (
        '99000000-0000-4000-8000-00000000c001', '99000000-0000-4000-8000-00000000ca01'
      );
    delete from public.asignaciones_grupo
      where matricula_id in (select id from public.matriculas where alumno_id = '99000000-0000-4000-8000-00000000a001');
    delete from public.matriculas where alumno_id = '99000000-0000-4000-8000-00000000a001';
    delete from public.alumnos where id = '99000000-0000-4000-8000-00000000a001';
    delete from public.grupos where id = '99000000-0000-4000-8000-00000000c001';
    delete from public.categorias where id = '99000000-0000-4000-8000-00000000ca01';
  $sql$);
end;
$$;

create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.grupos (id, sede_id, categoria_id, nombre)
    select '99000000-0000-4000-8000-00000000c001', s.id, c.id, 'Grupo de concurrencia'
    from public.sedes s, public.categorias c where s.nombre = 'Puembo' and c.nombre = 'Sub 12 masculino';
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
    select '99000000-0000-4000-8000-00000000a001', 'Concurrencia', 'Prueba', id from public.categorias where nombre = 'Sub 12 masculino';
  $sql$);
end;
$$;

-- Grupos archivados con alguna asignación vigente: debe ser siempre cero.
create function pg_temp.inconsistencias() returns integer language sql as $$
  select count(*)::int from public.asignaciones_grupo ag
  join public.grupos g on g.id = ag.grupo_id
  where g.archivado_en is not null and ag.vigente_hasta is null
$$;

create function pg_temp.preparar_grupo_archivado() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.categorias (id, nombre)
    values ('99000000-0000-4000-8000-00000000ca01', 'Categoría de concurrencia');
    insert into public.grupos (id, sede_id, categoria_id, nombre, archivado_en)
    select '99000000-0000-4000-8000-00000000c001', id, '99000000-0000-4000-8000-00000000ca01',
      'Grupo de concurrencia', now()
    from public.sedes where nombre = 'Puembo';
  $sql$);
end;
$$;

create function pg_temp.grupo_activo_en_categoria_archivada() returns integer language sql as $$
  select count(*)::int from public.grupos g
  join public.categorias c on g.categoria_id = c.id
  where g.id = '99000000-0000-4000-8000-00000000c001'
    and g.archivado_en is null and c.archivado_en is not null
$$;

-- dblink exige autenticación por contraseña: se conecta por la dirección de red
-- del servidor (scram), no por localhost (trust). Base local de prueba.
select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
select extensions.dblink_exec(c, $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
from unnest(array['a', 'b']) as c;

-- Escenario 1: la asignación empieza primero y el archivo llega antes de que confirme.
select pg_temp.preparar();
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select public.admin_asignar_grupo('99000000-0000-4000-8000-00000000a001', '99000000-0000-4000-8000-00000000c001')$sql$) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select public.admin_archivar_grupo('99000000-0000-4000-8000-00000000c001', true)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el archivo espera a que termine la asignación en curso');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'el archivo no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'El grupo tiene alumnos', 'el archivo se rechaza porque el grupo ya tiene un alumno');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is(pg_temp.inconsistencias(), 0, 'no queda un grupo archivado con asignaciones vigentes (asignación primero)');

-- Escenario 2: el archivo empieza primero y la asignación llega antes de que confirme.
select pg_temp.preparar();
select extensions.dblink_exec('b', 'begin');
select * from extensions.dblink('b', $sql$select public.admin_archivar_grupo('99000000-0000-4000-8000-00000000c001', true)$sql$) as r (x text);
select extensions.dblink_exec('a', 'begin');
select extensions.dblink_send_query('a', $sql$select public.admin_asignar_grupo('99000000-0000-4000-8000-00000000a001', '99000000-0000-4000-8000-00000000c001')$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'la asignación espera a que termine el archivo en curso');
select extensions.dblink_exec('b', 'commit');
select is_empty($$select * from extensions.dblink_get_result('a', false) as r (x text)$$, 'la asignación no termina con éxito');
select matches(extensions.dblink_error_message('a'), 'Elige un grupo activo', 'la asignación se rechaza porque el grupo quedó archivado');
select * from extensions.dblink_get_result('a', false) as r (x text);
select extensions.dblink_exec('a', 'commit');
select is(pg_temp.inconsistencias(), 0, 'no queda un grupo archivado con asignaciones vigentes (archivo primero)');

-- Escenario 3: archivar la categoría impide restaurar un grupo mientras se confirma.
select pg_temp.preparar_grupo_archivado();
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select public.admin_archivar_categoria('99000000-0000-4000-8000-00000000ca01', true)$sql$) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select public.admin_archivar_grupo('99000000-0000-4000-8000-00000000c001', false)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'restaurar el grupo espera al archivo de su categoría');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'la restauración del grupo no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Restaura primero la categoría', 'se rechaza restaurar el grupo de la categoría archivada');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is(pg_temp.grupo_activo_en_categoria_archivada(), 0, 'no queda un grupo activo en una categoría archivada (archivo primero)');

-- Escenario 4: restaurar el grupo impide archivar su categoría mientras se confirma.
select pg_temp.preparar_grupo_archivado();
select extensions.dblink_exec('b', 'begin');
select * from extensions.dblink('b', $sql$select public.admin_archivar_grupo('99000000-0000-4000-8000-00000000c001', false)$sql$) as r (x text);
select extensions.dblink_exec('a', 'begin');
select extensions.dblink_send_query('a', $sql$select public.admin_archivar_categoria('99000000-0000-4000-8000-00000000ca01', true)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'archivar la categoría espera al grupo que se está restaurando');
select extensions.dblink_exec('b', 'commit');
select is_empty($$select * from extensions.dblink_get_result('a', false) as r (x text)$$, 'el archivo de la categoría no termina con éxito');
select matches(extensions.dblink_error_message('a'), 'grupos activos', 'se rechaza archivar la categoría con un grupo restaurado');
select * from extensions.dblink_get_result('a', false) as r (x text);
select extensions.dblink_exec('a', 'commit');
select is(pg_temp.grupo_activo_en_categoria_archivada(), 0, 'no queda un grupo activo en una categoría archivada (restauración primero)');

select pg_temp.limpiar();
select extensions.dblink_disconnect(c) from unnest(array['a', 'b', 'limpieza']) as c;

select * from finish();
rollback;
