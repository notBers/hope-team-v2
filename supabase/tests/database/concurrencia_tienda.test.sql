-- T023: operaciones simultáneas de la tienda. Cada escenario confirma sus
-- transacciones mediante dblink y se limpia al final. La limpieza omite los
-- disparadores que impiden borrar movimientos: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(14);

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('limpieza', $sql$
    set session_replication_role = replica;
    delete from public.registro_cambios where actor in ('97200000-0000-4000-8000-0000000000c1', '97200000-0000-4000-8000-0000000000c2')
      or alumno_id = '97200000-0000-4000-8000-0000000000a1'
      or entidad_id in (select id from public.pedidos where familia_id in ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000f2'))
      or entidad_id in (select id from public.pagos where familia_id = '97200000-0000-4000-8000-0000000000f1')
      or entidad_id in ('97200000-0000-4000-8000-0000000000b1', '97200000-0000-4000-8000-0000000000b2');
    delete from public.inventario_movimientos where variante_id = '97200000-0000-4000-8000-0000000000b2';
    delete from public.aplicaciones_pago where pago_id in (select id from public.pagos where familia_id = '97200000-0000-4000-8000-0000000000f1');
    delete from public.operaciones_saldo where cargo_id in (select id from public.cargos
      where alumno_id = '97200000-0000-4000-8000-0000000000a1' or familia_id in ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000f2'));
    delete from public.cargos where alumno_id = '97200000-0000-4000-8000-0000000000a1'
      or familia_id in ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000f2');
    delete from public.pedido_lineas where variante_id = '97200000-0000-4000-8000-0000000000b2';
    delete from public.pedidos where familia_id in ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000f2');
    delete from public.variantes where id = '97200000-0000-4000-8000-0000000000b2';
    delete from public.productos where id = '97200000-0000-4000-8000-0000000000b1';
    delete from public.pagos where familia_id = '97200000-0000-4000-8000-0000000000f1';
    delete from public.matricula_planes where matricula_id = '97200000-0000-4000-8000-0000000000e1';
    delete from public.matriculas where id = '97200000-0000-4000-8000-0000000000e1';
    delete from public.familia_alumnos where alumno_id = '97200000-0000-4000-8000-0000000000a1';
    delete from public.alumnos where id = '97200000-0000-4000-8000-0000000000a1';
    delete from public.familia_miembros where familia_id in ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000f2');
    delete from public.familias where id in ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000f2');
    delete from public.tarifas where plan_id = '97200000-0000-4000-8000-0000000000d1';
    delete from public.planes where id = '97200000-0000-4000-8000-0000000000d1';
    delete from auth.users where id in ('97200000-0000-4000-8000-0000000000c1', '97200000-0000-4000-8000-0000000000c2');
    set session_replication_role = origin;
  $sql$);
end;
$$;

-- Dos familias con su representante; la primera con un alumno con plan de
-- MXN 60 y un pago validado de MXN 60 sin aplicar. Una gorra con una unidad.
create function pg_temp.preparar(p_credito boolean) returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('limpieza', $sql$
    insert into auth.users (id, aud, role, email) values
      ('97200000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'tienda.concurrencia.1@ejemplo.test'),
      ('97200000-0000-4000-8000-0000000000c2', 'authenticated', 'authenticated', 'tienda.concurrencia.2@ejemplo.test');
    insert into public.familias (id, nombre) values
      ('97200000-0000-4000-8000-0000000000f1', 'Familia Concurrencia Tienda Uno'),
      ('97200000-0000-4000-8000-0000000000f2', 'Familia Concurrencia Tienda Dos');
    insert into public.familia_miembros (familia_id, user_id) values
      ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000c1'),
      ('97200000-0000-4000-8000-0000000000f2', '97200000-0000-4000-8000-0000000000c2');
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
    select '97200000-0000-4000-8000-0000000000a1', 'Ana', 'Tienda', c.id from public.categorias c where c.nombre = 'Prueba Juvenil';
    insert into public.familia_alumnos (familia_id, alumno_id) values ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000a1');
    insert into public.matriculas (id, alumno_id)
    select '97200000-0000-4000-8000-0000000000e1', '97200000-0000-4000-8000-0000000000a1';
    insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('97200000-0000-4000-8000-0000000000d1', 'Plan de concurrencia de tienda', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000002');
    insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('97200000-0000-4000-8000-0000000000d1', 6000, '2026-01-01');
    insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde) values
      ('97200000-0000-4000-8000-0000000000e2', '97200000-0000-4000-8000-0000000000e1', '97200000-0000-4000-8000-0000000000d1', '2026-01-01');
    insert into public.productos (id, nombre, creado_por) values ('97200000-0000-4000-8000-0000000000b1', 'Gorra de concurrencia', 'd0000000-0000-4000-8000-000000000002');
    insert into public.variantes (id, producto_id, nombre, precio_centavos, existencias)
    values ('97200000-0000-4000-8000-0000000000b2', '97200000-0000-4000-8000-0000000000b1', 'Única', 6000, 1);
  $sql$);
  if p_credito then
    perform * from extensions.dblink('admin', $sql$
      select public.admin_registrar_pago('97200000-0000-4000-8000-0000000000f1', 6000, '2026-01-02', 'transferencia', 'CONC-TIENDA', gen_random_uuid())
    $sql$) as r (p uuid);
  end if;
end;
$$;

create function pg_temp.lineas() returns text language sql as $$ select '[{"variante":"97200000-0000-4000-8000-0000000000b2","cantidad":1}]' $$;

-- Lo aplicado nunca supera lo validado ni el importe de los cargos.
create function pg_temp.inconsistencias() returns integer language sql as $$
  select (
    select count(*) from public.pagos p where p.familia_id = '97200000-0000-4000-8000-0000000000f1'
      and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.pago_id = p.id) > coalesce(p.importe_centavos, 0)
  )::int + (
    select count(*) from public.cargos c
    where (c.alumno_id = '97200000-0000-4000-8000-0000000000a1' or c.familia_id = '97200000-0000-4000-8000-0000000000f1')
      and ((select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id) not between 0 and c.importe_centavos
        or (c.anulado_en is not null and (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a where a.cargo_id = c.id) <> 0))
  )::int
$$;

select extensions.dblink_connect(c, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
  host(inet_server_addr()), inet_server_port()))
from unnest(array['limpieza', 'admin', 'a', 'b']) as c;
-- Desde T027 D estas dos funciones son internas. Las sesiones de la prueba
-- las llaman directamente: se concede el permiso confirmado y se retira al final.
select extensions.dblink_exec('limpieza', $sql$grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated$sql$);
select extensions.dblink_exec('admin', $sql$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000002","role":"authenticated"}'$sql$);
select extensions.dblink_exec(c, 'set role authenticated') from unnest(array['a', 'b']) as c;

-- Escenario 1: dos familias compran la última unidad a la vez.
select pg_temp.preparar(false);
select extensions.dblink_exec('a', $sql$set request.jwt.claims = '{"sub":"97200000-0000-4000-8000-0000000000c1","role":"authenticated"}'$sql$);
select extensions.dblink_exec('b', $sql$set request.jwt.claims = '{"sub":"97200000-0000-4000-8000-0000000000c2","role":"authenticated"}'$sql$);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.familia_confirmar_pedido('97200000-0000-4000-8000-0000000000f1', %L, 6000, gen_random_uuid())$sql$, pg_temp.lineas())) as r (x jsonb);
select extensions.dblink_send_query('b', format($sql$select public.familia_confirmar_pedido('97200000-0000-4000-8000-0000000000f2', %L, 6000, gen_random_uuid())$sql$, pg_temp.lineas()));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('b'), 1, 'la segunda compra espera a la primera');
select extensions.dblink_exec('a', 'commit');
select throws_ok($$select * from extensions.dblink_get_result('b') as r (x jsonb)$$, null, null, 'la segunda compra no encuentra la unidad');
select * from extensions.dblink_get_result('b', false) as r (x jsonb);
select extensions.dblink_exec('b', 'rollback');
select is((select count(*)::int from public.pedidos where familia_id in ('97200000-0000-4000-8000-0000000000f1', '97200000-0000-4000-8000-0000000000f2')), 1,
  'un solo pedido para la última unidad');
select is((select existencias - privado.reservado(id) from public.variantes where id = '97200000-0000-4000-8000-0000000000b2'), 0, 'sin unidades disponibles');

-- Escenario 2: compra en la tienda y cargo periódico a la vez con un solo crédito.
select pg_temp.preparar(true);
select extensions.dblink_exec('a', $sql$set request.jwt.claims = '{"sub":"97200000-0000-4000-8000-0000000000c1","role":"authenticated"}'$sql$);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'admin']) as c;
select * from extensions.dblink('admin', $sql$select public.admin_emitir_cargo('97200000-0000-4000-8000-0000000000e2', '2026-01-01', '2026-01-31', '2026-01-05', null, null, '97200000-0000-4000-8000-000000000301')$sql$) as r (x uuid);
select extensions.dblink_send_query('a', format($sql$select public.familia_confirmar_pedido('97200000-0000-4000-8000-0000000000f1', %L, 6000, '97200000-0000-4000-8000-000000000302')$sql$, pg_temp.lineas()));
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'la compra espera al crédito que usa el cargo periódico');
select extensions.dblink_exec('admin', 'commit');
select is((select (x ->> 'aplicado_centavos')::int from extensions.dblink_get_result('a') as r (x jsonb)), 0, 'la compra ya no encuentra crédito');
select * from extensions.dblink_get_result('a') as r (x jsonb);
select extensions.dblink_exec('a', 'commit');
select is((select sum(importe_centavos)::int from public.aplicaciones_pago where pago_id in (select id from public.pagos where familia_id = '97200000-0000-4000-8000-0000000000f1')),
  6000, 'el crédito se usa una sola vez');
select is(pg_temp.inconsistencias(), 0, 'sin aplicaciones de más');

-- Escenario 3: la misma confirmación enviada dos veces a la vez.
select pg_temp.preparar(true);
select extensions.dblink_exec(c, $sql$set request.jwt.claims = '{"sub":"97200000-0000-4000-8000-0000000000c1","role":"authenticated"}'$sql$) from unnest(array['a', 'b']) as c;
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'b']) as c;
select * from extensions.dblink('a', format($sql$select public.familia_confirmar_pedido('97200000-0000-4000-8000-0000000000f1', %L, 6000, '97200000-0000-4000-8000-000000000303')$sql$, pg_temp.lineas())) as r (x jsonb);
select extensions.dblink_send_query('b', format($sql$select public.familia_confirmar_pedido('97200000-0000-4000-8000-0000000000f1', %L, 6000, '97200000-0000-4000-8000-000000000303')$sql$, pg_temp.lineas()));
select pg_sleep(0.3);
select extensions.dblink_exec('a', 'commit');
select is((select (x ->> 'repetido')::boolean from extensions.dblink_get_result('b') as r (x jsonb)), true, 'el doble envío devuelve el mismo pedido');
select * from extensions.dblink_get_result('b') as r (x jsonb);
select extensions.dblink_exec('b', 'commit');
select is((select count(*)::int from public.cargos where familia_id = '97200000-0000-4000-8000-0000000000f1'), 1, 'un solo cargo');

-- Escenario 4: la familia cancela mientras la administración aplica una
-- transferencia al mismo pedido. Un cargo anulado no conserva aplicaciones.
select pg_temp.preparar(false);
select extensions.dblink_exec('a', $sql$set request.jwt.claims = '{"sub":"97200000-0000-4000-8000-0000000000c1","role":"authenticated"}'$sql$);
select * from extensions.dblink('a', format($sql$select public.familia_confirmar_pedido('97200000-0000-4000-8000-0000000000f1', %L, 6000, '97200000-0000-4000-8000-000000000304')$sql$, pg_temp.lineas())) as r (x jsonb);
select * from extensions.dblink('admin', $sql$select public.admin_registrar_pago('97200000-0000-4000-8000-0000000000f1', 6000, '2026-01-03', 'transferencia', 'CONC-TIENDA-4', gen_random_uuid())$sql$) as r (p uuid);
select extensions.dblink_exec(c, 'begin') from unnest(array['a', 'admin']) as c;
select * from extensions.dblink('admin', format($sql$select public.admin_aplicar_pago(%L, %L, 6000, gen_random_uuid())$sql$,
  (select id from public.pagos where referencia = 'CONC-TIENDA-4'), (select id from public.cargos where familia_id = '97200000-0000-4000-8000-0000000000f1'))) as r (x uuid);
select extensions.dblink_send_query('a', $sql$select public.familia_cancelar_pedido((select id from public.pedidos where clave_operacion = '97200000-0000-4000-8000-000000000304'), gen_random_uuid())$sql$);
select pg_sleep(0.3);
select is(extensions.dblink_is_busy('a'), 1, 'la cancelación espera a la aplicación');
select extensions.dblink_exec('admin', 'commit');
select is((select x ->> 'estado' from extensions.dblink_get_result('a') as r (x jsonb)), 'cancelado', 'la cancelación ve la aplicación y la compensa');
select * from extensions.dblink_get_result('a') as r (x jsonb);
select extensions.dblink_exec('a', 'commit');
select is(pg_temp.inconsistencias(), 0, 'el cargo anulado queda sin aplicaciones netas');
select is(privado.saldo_libre('97200000-0000-4000-8000-0000000000f1', '0a000000-0000-4000-8000-000000000002'), 6000, 'la transferencia queda completa como saldo a favor');

select pg_temp.limpiar();
select extensions.dblink_exec('limpieza', $sql$revoke execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) from authenticated$sql$);
select extensions.dblink_disconnect(c) from unnest(array['limpieza', 'admin', 'a', 'b']) as c;
select * from finish();
rollback;
