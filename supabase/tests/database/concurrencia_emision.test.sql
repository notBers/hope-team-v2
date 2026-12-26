-- T021 (segunda entrega): emisión periódica con trabajadores simultáneos,
-- lotes interrumpidos, emisión manual a la vez que el programador y dos
-- ejecuciones del programador el mismo día. Cada escenario confirma sus
-- transacciones mediante dblink y se limpia al final. La limpieza omite los
-- disparadores que impiden borrar movimientos: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(36);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.registro_cambios
      where alumno_id in (select ('97500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n)
        or entidad_id in (select id from public.lotes_emision where creado_por in ('d0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000e301')
          and fecha_referencia = '2026-01-28')
        or entidad_id in (select id from public.pagos where familia_id = '97510000-0000-4000-8000-000000000001');
    delete from public.emisiones where plan_id = '97520000-0000-4000-8000-000000000001';
    delete from public.lotes_emision where fecha_referencia = '2026-01-28';
    delete from public.aplicaciones_pago where pago_id in (select id from public.pagos where familia_id = '97510000-0000-4000-8000-000000000001');
    delete from public.pagos where familia_id = '97510000-0000-4000-8000-000000000001';
    delete from public.operaciones_saldo where cargo_id in (select id from public.cargos where plan_id = '97520000-0000-4000-8000-000000000001');
    delete from public.cargos where plan_id = '97520000-0000-4000-8000-000000000001';
    delete from public.configuraciones_emision where plan_id = '97520000-0000-4000-8000-000000000001';
    delete from public.matricula_planes where plan_id = '97520000-0000-4000-8000-000000000001';
    delete from public.matriculas where alumno_id in (select ('97500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n);
    delete from public.familia_alumnos where alumno_id in (select ('97500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n);
    delete from public.alumnos where id in (select ('97500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n);
    delete from public.familias where id in (select ('97510000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n);
    delete from public.tarifas where plan_id = '97520000-0000-4000-8000-000000000001';
    delete from public.planes where id = '97520000-0000-4000-8000-000000000001';
    update public.programador_emision set pausado = true, lote_maximo = 25, ultima_ejecucion_en = null, ultima_fecha_referencia = null;
    set session_replication_role = origin;
  $sql$);
end;
$$;

-- Ocho alumnos con un plan mensual de USD 40 y configuración desde enero de
-- 2026. Los alumnos 1 y 2 comparten familia, con USD 40 de crédito: alcanza
-- para un solo cargo. La emisión del 28 de enero corresponde a febrero.
create function pg_temp.preparar(p_credito boolean default true) returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into public.familias (id, nombre)
    select ('97510000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Familia Concurrencia Emisión ' || n from generate_series(1, 8) n where n <> 2;
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
    select ('97500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Alumno ' || n, 'Concurrencia Emisión', c.id
    from generate_series(1, 8) n cross join public.categorias c where c.nombre = 'Sub 12 masculino';
    insert into public.familia_alumnos (familia_id, alumno_id)
    select ('97510000-0000-4000-8000-0000000000' || lpad((case when n = 2 then 1 else n end)::text, 2, '0'))::uuid,
      ('97500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n;
    insert into public.matriculas (id, alumno_id, sede_id)
    select ('97530000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, ('97500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, s.id
    from generate_series(1, 8) n cross join public.sedes s where s.nombre = 'Puembo';
    insert into public.planes (id, nombre, tipo, periodicidad) values ('97520000-0000-4000-8000-000000000001', 'Plan de concurrencia de emisión', 'mensualidad', 'mensual');
    insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('97520000-0000-4000-8000-000000000001', 4000, '2026-01-01');
    insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
    select ('97540000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, ('97530000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
      '97520000-0000-4000-8000-000000000001', '2026-01-01' from generate_series(1, 8) n;
    insert into public.configuraciones_emision (plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
    values ('97520000-0000-4000-8000-000000000001', '2026-01-01', true, '2026-01-01', 5, 4, 'revision', 'd0000000-0000-4000-8000-000000000001');
    update public.programador_emision set pausado = false, lote_maximo = 25;
  $sql$);
  if p_credito then
    perform * from extensions.dblink('a', $sql$
      select public.admin_registrar_pago('97510000-0000-4000-8000-000000000001', 4000, '2026-01-02', 'efectivo', null, gen_random_uuid())
    $sql$) as r (p uuid);
  end if;
end;
$$;

create function pg_temp.alumno(p_n integer) returns uuid language sql immutable as $$
  select ('97500000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid
$$;
create function pg_temp.asignacion(p_n integer) returns uuid language sql immutable as $$
  select ('97540000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid
$$;
-- Crea y confirma un lote de recuperación de febrero.
create function pg_temp.lote() returns uuid language sql as $$
  select x from extensions.dblink('a', $q$select public.admin_crear_lote_emision('2026-01-28', '97520000-0000-4000-8000-000000000001', '2026-02-01', gen_random_uuid())$q$) as r (x uuid)
$$;
create function pg_temp.emitidos() returns integer language sql as $$
  select count(*)::int from public.emisiones where plan_id = '97520000-0000-4000-8000-000000000001' and estado = 'emitido'
$$;
-- Cargos vigentes repetidos, aplicaciones por encima del pago o del cargo y
-- emisiones sin el cargo que dicen tener.
create function pg_temp.inconsistencias() returns integer language sql as $$
  select (select count(*) from (select alumno_id from public.cargos where plan_id = '97520000-0000-4000-8000-000000000001' and anulado_en is null
      group by alumno_id, periodo_desde having count(*) > 1) d)::int
    + (select count(*) from public.pagos p where p.familia_id = '97510000-0000-4000-8000-000000000001'
      and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.pago_id = p.id) > p.importe_centavos)::int
    + (select count(*) from public.cargos c where c.plan_id = '97520000-0000-4000-8000-000000000001'
      and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id) > c.importe_centavos)::int
    + (select count(*) from public.emisiones e where e.plan_id = '97520000-0000-4000-8000-000000000001' and e.estado in ('emitido', 'cubierto')
      and not exists (select 1 from public.cargos c where c.id = e.cargo_id and c.anulado_en is null))::int
$$;

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'a', 'b']) as c;
-- Desde T027 D estas dos funciones son internas. Las sesiones de la prueba
-- las llaman directamente: se concede el permiso confirmado y se retira al final.
select extensions.dblink_exec('limpieza', $sql$grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text), public.admin_validar_pago(uuid, integer, text) to authenticated$sql$);
select extensions.dblink_exec(c, $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}'$sql$)
from unnest(array['a', 'b']) as c;

-- Escenario 1: dos trabajadores procesan el mismo lote a la vez. El segundo
-- no espera: salta los candidatos que el primero tiene tomados. Sin crédito,
-- para que no compitan por los pagos de una familia (eso es el escenario 5).
select pg_temp.preparar(false);
select set_config('prueba.lote', pg_temp.lote()::text, true);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select is((select x from extensions.dblink('a', format('select public.admin_procesar_lote(%L, 3)', current_setting('prueba.lote'))) as r (x int)), 3,
  'el primer trabajador toma tres candidatos');
select extensions.dblink_send_query('b', format('select public.admin_procesar_lote(%L, 3)', current_setting('prueba.lote')));
select pg_sleep(0.5);
select is(extensions.dblink_is_busy('b'), 0, 'el segundo trabajador no espera al primero');
select is((select x from extensions.dblink_get_result('b') as r (x int)), 3, 'y procesa otros tres');
select * from extensions.dblink_get_result('b') as r (x int);
select extensions.dblink_exec(c, 'commit') from unnest(array['a', 'b']) as c;
select is(pg_temp.emitidos(), 6, 'seis candidatos distintos quedan emitidos');
select is((select x from extensions.dblink('a', format('select public.admin_procesar_lote(%L, 25)', current_setting('prueba.lote'))) as r (x int)), 2,
  'quedan los dos restantes');
select is((select x from extensions.dblink('a', format('select public.admin_procesar_lote(%L, 25)', current_setting('prueba.lote'))) as r (x int)), 0,
  'un lote terminado no procesa nada más');
select is(pg_temp.emitidos(), 8, 'los ocho alumnos tienen su cargo de febrero');
select is(pg_temp.inconsistencias(), 0, 'sin cargos repetidos ni aplicaciones de más');

-- Escenario 2: un lote interrumpido se deshace entero y se retoma.
select pg_temp.preparar();
select set_config('prueba.lote', pg_temp.lote()::text, true);
select extensions.dblink_exec('a', 'begin');
select is((select x from extensions.dblink('a', format('select public.admin_procesar_lote(%L, 5)', current_setting('prueba.lote'))) as r (x int)), 5,
  'el trabajador avanza cinco candidatos');
select extensions.dblink_exec('a', 'rollback');
select results_eq(
  $$select (select count(*)::int from public.emisiones where lote_id = current_setting('prueba.lote')::uuid and estado = 'pendiente'),
      (select count(*)::int from public.cargos where plan_id = '97520000-0000-4000-8000-000000000001'),
      (select count(*)::int from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id where p.familia_id = '97510000-0000-4000-8000-000000000001')$$,
  $$values (8, 0, 0)$$,
  'la interrupción no deja cargos ni aplicaciones a medias'
);
select is((select x from extensions.dblink('a', format('select public.admin_procesar_lote(%L, 25)', current_setting('prueba.lote'))) as r (x int)), 8,
  'el reintento procesa los ocho');
select is((select max(intentos)::int from public.emisiones where lote_id = current_setting('prueba.lote')::uuid), 1,
  'el intento deshecho no cuenta');
select is(pg_temp.inconsistencias(), 0, 'sin inconsistencias tras retomar');

-- Escenario 3: la administración emite a mano mientras el trabajador corre
-- (la emisión manual llega primero).
select pg_temp.preparar();
select set_config('prueba.lote', pg_temp.lote()::text, true);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select set_config('prueba.manual', (select x from extensions.dblink('a', format(
  $sql$select public.admin_emitir_cargo(%L, '2026-02-01', '2026-02-28', '2026-02-05', null, null, gen_random_uuid())$sql$, pg_temp.asignacion(1))) as r (x uuid))::text, true);
select extensions.dblink_send_query('b', format('select public.admin_procesar_lote(%L, 25)', current_setting('prueba.lote')));
select pg_sleep(0.5);
select is(extensions.dblink_is_busy('b'), 1, 'el trabajador espera al alumno que se emite a mano');
select extensions.dblink_exec('a', 'commit');
select is((select x from extensions.dblink_get_result('b') as r (x int)), 8, 'el trabajador termina el lote');
select * from extensions.dblink_get_result('b') as r (x int);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select estado, cargo_id from public.emisiones where alumno_id = pg_temp.alumno(1) and plan_id = '97520000-0000-4000-8000-000000000001'$$,
  format($$values ('cubierto'::text, %L::uuid)$$, current_setting('prueba.manual')),
  'el cargo manual cubre el período y el trabajador no emite otro'
);
select is(pg_temp.inconsistencias(), 0, 'un solo cargo vigente por alumno');

-- Escenario 4: el trabajador llega primero y la emisión manual después.
select pg_temp.preparar();
select set_config('prueba.lote', pg_temp.lote()::text, true);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select is((select x from extensions.dblink('a', format('select public.admin_procesar_lote(%L, 25)', current_setting('prueba.lote'))) as r (x int)), 8,
  'el trabajador procesa el lote sin confirmar aún');
select extensions.dblink_send_query('b', format(
  $sql$select public.admin_emitir_cargo(%L, '2026-02-01', '2026-02-28', '2026-02-05', null, null, gen_random_uuid())$sql$, pg_temp.asignacion(3)));
select pg_sleep(0.5);
select is(extensions.dblink_is_busy('b'), 1, 'la emisión manual espera al trabajador');
select extensions.dblink_exec('a', 'commit');
select is_empty($$select * from extensions.dblink_get_result('b', false) as r (x uuid)$$, 'la emisión manual no termina con éxito');
select matches(extensions.dblink_error_message('b'), 'Este plan ya tiene un cargo en ese período', 'y explica que el período ya tiene cargo');
select * from extensions.dblink_get_result('b', false) as r (x uuid);
select extensions.dblink_exec('b', 'rollback');
select is(pg_temp.inconsistencias(), 0, 'sigue habiendo un solo cargo por alumno');

-- Escenario 5: emisión manual de un hermano mientras el trabajador aplica el
-- crédito familiar. El crédito alcanza para uno solo.
select pg_temp.preparar();
select set_config('prueba.lote', pg_temp.lote()::text, true);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format(
  $sql$select public.admin_emitir_cargo(%L, '2026-02-01', '2026-02-28', '2026-02-05', null, null, gen_random_uuid())$sql$, pg_temp.asignacion(2))) as r (x uuid);
select extensions.dblink_send_query('b', format('select public.admin_procesar_lote(%L, 25)', current_setting('prueba.lote')));
select pg_sleep(0.5);
select is(extensions.dblink_is_busy('b'), 1, 'el trabajador espera al crédito que usa la emisión manual');
select extensions.dblink_exec('a', 'commit');
select * from extensions.dblink_get_result('b') as r (x int);
select * from extensions.dblink_get_result('b') as r (x int);
select extensions.dblink_exec('b', 'commit');
select results_eq(
  $$select estado, aplicado_centavos, pendiente_centavos from public.emisiones where alumno_id = pg_temp.alumno(1) and plan_id = '97520000-0000-4000-8000-000000000001'$$,
  $$values ('emitido'::text, 0, 4000)$$,
  'el hermano emitido por el trabajador queda pendiente: el crédito ya se usó'
);
select is(pg_temp.inconsistencias(), 0, 'el crédito no se consume dos veces');

-- Dos lotes de meses distintos comparten alumnos y crédito. Forzar UUID
-- opuestos hace reproducible la inversión del orden sin depender del azar.
select pg_temp.preparar(true);
select set_config('prueba.feb',pg_temp.lote()::text,true);
select set_config('prueba.mar',(select x from extensions.dblink('a', $q$select public.admin_crear_lote_emision('2026-01-28','97520000-0000-4000-8000-000000000001','2026-03-01',gen_random_uuid())$q$) as r(x text)),true);
select extensions.dblink_exec('limpieza',$q$
  update public.emisiones set id = ('97550000-0000-4000-8000-0000000000' ||
    case when periodo_desde='2026-02-01' then right(alumno_id::text,2)
      else (99-right(alumno_id::text,2)::int)::text end)::uuid
    where plan_id='97520000-0000-4000-8000-000000000001'
$q$);
select extensions.dblink_exec('a','begin');
select is((select x from extensions.dblink('a',format('select public.admin_procesar_lote(%L,1)',current_setting('prueba.feb'))) r(x int)),1,'febrero conserva el primer bloqueo');
select extensions.dblink_send_query('b',format('select public.admin_procesar_lote(%L,25)',current_setting('prueba.mar')));
select pg_sleep(0.5);
select is(extensions.dblink_is_busy('b'),1,'marzo coincide con febrero en el mismo alumnado');
select * from extensions.dblink('a',format('select public.admin_procesar_lote(%L,25)',current_setting('prueba.feb'))) r(x int);
select extensions.dblink_exec('a','commit');
select * from extensions.dblink_get_result('b') r(x int);
select * from extensions.dblink_get_result('b') r(x int);
select is(pg_temp.emitidos(),16,'ambos lotes completos sin víctimas de interbloqueo');
select is(pg_temp.inconsistencias(),0,'sin duplicar cargos ni gastar crédito dos veces');
select is((select sum(aplicado_centavos) from public.emisiones where plan_id='97520000-0000-4000-8000-000000000001'),4000::bigint,'crédito compartido agotado una sola vez');

-- Escenario 6: dos ejecuciones del programador el mismo día a la vez.
select pg_temp.preparar();
select extensions.dblink_exec(c, $sql$reset request.jwt.claims; set role service_role$sql$) from unnest(array['a', 'b']) as c;
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select is((select (x ->> 'procesados')::int from extensions.dblink('a', $sql$select public.servicio_ejecutar_programador('2026-01-28')$sql$) as r (x jsonb)), 8,
  'la primera ejecución procesa los ocho candidatos');
select extensions.dblink_send_query('b', $sql$select public.servicio_ejecutar_programador('2026-01-28')$sql$);
select pg_sleep(0.5);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda espera a que se confirme el lote del día');
select extensions.dblink_exec('a', 'commit');
select is((select (x ->> 'procesados')::int from extensions.dblink_get_result('b') as r (x jsonb)), 0, 'y no procesa nada');
select * from extensions.dblink_get_result('b') as r (x jsonb);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.lotes_emision where fecha_referencia = '2026-01-28' and origen = 'programado'), 1, 'un solo lote programado');
select is(pg_temp.emitidos(), 8, 'ocho cargos emitidos');
select is(pg_temp.inconsistencias(), 0, 'sin duplicados');

select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$revoke execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text), public.admin_validar_pago(uuid, integer, text) from authenticated$sql$);
select extensions.dblink_disconnect(c) from unnest(array['limpieza', 'a', 'b']) as c;
select * from finish();
rollback;
