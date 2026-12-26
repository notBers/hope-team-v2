-- T005: operaciones simultáneas sobre planes, tarifas y beneficios. Cada
-- escenario confirma sus transacciones mediante dblink y se limpia al final.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(21);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    delete from public.registro_cambios
      where alumno_id = '99000000-0000-4000-8000-00000000a002' or entidad_id = '99000000-0000-4000-8000-0000000000b1'
        or (entidad = 'tarifa' and detalle ->> 'plan_id' = '99000000-0000-4000-8000-0000000000b1');
    delete from public.beneficios where matricula_id = '99000000-0000-4000-8000-0000000000e1';
    delete from public.matricula_planes where matricula_id = '99000000-0000-4000-8000-0000000000e1';
    delete from public.tarifas where plan_id = '99000000-0000-4000-8000-0000000000b1';
    delete from public.matriculas where id = '99000000-0000-4000-8000-0000000000e1';
    delete from public.alumnos where id = '99000000-0000-4000-8000-00000000a002';
    delete from public.planes where id = '99000000-0000-4000-8000-0000000000b1';
  $sql$);
end;
$$;

create function pg_temp.preparar(con_plan boolean) returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.planes (id, nombre, tipo, periodicidad, area_id)
    values ('99000000-0000-4000-8000-0000000000b1', 'Plan de concurrencia', 'servicio', 'mensual', '0a000000-0000-4000-8000-000000000001');
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
    select '99000000-0000-4000-8000-00000000a002', 'Concurrencia', 'Planes', id from public.categorias where nombre = 'Prueba Juvenil';
    insert into public.matriculas (id, alumno_id)
    select '99000000-0000-4000-8000-0000000000e1', '99000000-0000-4000-8000-00000000a002';
  $sql$);
  if con_plan then
    perform extensions.dblink_exec('limpieza', $sql$
      insert into public.matricula_planes (matricula_id, plan_id, vigente_desde)
      values ('99000000-0000-4000-8000-0000000000e1', '99000000-0000-4000-8000-0000000000b1', (now() at time zone 'America/Mexico_City')::date);
    $sql$);
  end if;
end;
$$;

-- Plan archivado con alumnos vigentes: debe ser siempre cero.
create function pg_temp.plan_archivado_en_uso() returns integer language sql as $$
  select count(*)::int from public.matricula_planes mp join public.planes p on p.id = mp.plan_id
  where p.id = '99000000-0000-4000-8000-0000000000b1' and p.archivado_en is not null and mp.anulado_en is null
$$;

-- Beneficios sin un plan del alumno que los respalde: debe ser siempre cero.
create function pg_temp.beneficios_huerfanos() returns integer language sql as $$
  select count(*)::int from public.beneficios b
  where b.matricula_id = '99000000-0000-4000-8000-0000000000e1' and b.anulado_en is null
    and not exists (
      select 1 from public.matricula_planes mp
      where mp.matricula_id = b.matricula_id and mp.plan_id = b.plan_id and mp.anulado_en is null
    )
$$;

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
select extensions.dblink_exec(c, $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
from unnest(array['a', 'b']) as c;

-- Escenario 1: la asignación empieza primero y el archivo del plan llega antes de que confirme.
select pg_temp.preparar(false);
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select public.admin_asignar_plan('99000000-0000-4000-8000-00000000a002', '99000000-0000-4000-8000-0000000000b1', (now() at time zone 'America/Mexico_City')::date)$sql$) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select public.admin_archivar_plan('99000000-0000-4000-8000-0000000000b1', true)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el archivo del plan espera a la asignación en curso');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'el archivo no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Hay alumnos con este plan', 'el archivo se rechaza porque el plan ya tiene un alumno');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is(pg_temp.plan_archivado_en_uso(), 0, 'no queda un plan archivado en uso (asignación primero)');

-- Escenario 2: el archivo empieza primero y la asignación llega antes de que confirme.
select pg_temp.preparar(false);
select extensions.dblink_exec('b', 'begin');
select * from extensions.dblink('b', $sql$select public.admin_archivar_plan('99000000-0000-4000-8000-0000000000b1', true)$sql$) as r (x text);
select extensions.dblink_exec('a', 'begin');
select extensions.dblink_send_query('a', $sql$select public.admin_asignar_plan('99000000-0000-4000-8000-00000000a002', '99000000-0000-4000-8000-0000000000b1', (now() at time zone 'America/Mexico_City')::date)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'la asignación espera al archivo en curso');
select extensions.dblink_exec('b', 'commit');
select is_empty($$select * from extensions.dblink_get_result('a', false) as r (x text)$$, 'la asignación no termina con éxito');
select matches(extensions.dblink_error_message('a'), 'Elige un plan activo', 'la asignación se rechaza porque el plan quedó archivado');
select * from extensions.dblink_get_result('a', false) as r (x text);
select extensions.dblink_exec('a', 'commit');
select is(pg_temp.plan_archivado_en_uso(), 0, 'no queda un plan archivado en uso (archivo primero)');

-- Escenario 3: doble envío de la misma asignación.
select pg_temp.preparar(false);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_asignar_plan('99000000-0000-4000-8000-00000000a002', '99000000-0000-4000-8000-0000000000b1', (now() at time zone 'America/Mexico_City')::date)$sql$) as r (x text);
select extensions.dblink_send_query('b', $sql$select public.admin_asignar_plan('99000000-0000-4000-8000-00000000a002', '99000000-0000-4000-8000-0000000000b1', (now() at time zone 'America/Mexico_City')::date)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el segundo envío espera al primero');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'el segundo envío no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'ya tiene este plan', 'el segundo envío recibe un mensaje claro');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is(
  (select count(*)::int from public.matricula_planes where matricula_id = '99000000-0000-4000-8000-0000000000e1'), 1,
  'el doble envío deja una sola asignación'
);

-- Escenario 4: anular el plan mientras se registra un beneficio sobre él.
select pg_temp.preparar(true);
select extensions.dblink_exec('a', 'begin');
select * from extensions.dblink('a', $sql$select public.admin_anular_plan((select id from public.matricula_planes where matricula_id = '99000000-0000-4000-8000-0000000000e1'), 'Error de registro')$sql$) as r (x text);
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_send_query('b', $sql$select public.admin_registrar_beneficio('99000000-0000-4000-8000-00000000a002', '99000000-0000-4000-8000-0000000000b1', 'beca', 'porcentaje', 50, null, 'Beca', (now() at time zone 'America/Mexico_City')::date)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'el beneficio espera a la anulación del plan');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'el beneficio no se registra');
select matches(extensions.dblink_error_message('b'), 'no tiene ese plan', 'el beneficio se rechaza porque el plan quedó anulado');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select is(pg_temp.beneficios_huerfanos(), 0, 'no queda un beneficio sin plan');

-- Escenario 5: dos tarifas para el mismo plan y día.
select pg_temp.preparar(false);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', $sql$select public.admin_crear_tarifa('99000000-0000-4000-8000-0000000000b1', 2500, (now() at time zone 'America/Mexico_City')::date + 30)$sql$) as r (x text);
select extensions.dblink_send_query('b', $sql$select public.admin_crear_tarifa('99000000-0000-4000-8000-0000000000b1', 2600, (now() at time zone 'America/Mexico_City')::date + 30)$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda tarifa espera a la primera');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x text)$$, 'la segunda tarifa no se crea');
select matches(extensions.dblink_error_message('b'), 'ya tiene una tarifa que empieza ese día', 'la segunda tarifa recibe un mensaje claro');
select * from extensions.dblink_get_result('b', false) as r (x text);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select importe_centavos from public.tarifas where plan_id = '99000000-0000-4000-8000-0000000000b1'$$,
  $$values (2500)$$,
  'queda solo la primera tarifa'
);

select pg_temp.limpiar();
select is(
  (select count(*)::int from public.planes where id = '99000000-0000-4000-8000-0000000000b1'), 0,
  'la prueba no deja datos'
);
select extensions.dblink_disconnect(c) from unnest(array['a', 'b', 'limpieza']) as c;

select * from finish();
rollback;
