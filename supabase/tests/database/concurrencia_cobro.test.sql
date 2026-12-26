-- T027 (PR A): cierres, cobros, saldo y correcciones simultáneos con varias
-- conexiones reales (dblink). Los escenarios confirman sus transacciones y se
-- limpian al final. La limpieza omite los disparadores que impiden borrar
-- movimientos: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select no_plan();

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('98270000-0000-4000-8000-0000000000' || p)::uuid $$;

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('base', $sql$
    set session_replication_role = replica;
    create temp table if not exists t27_ids (id uuid);
    truncate t27_ids;
    insert into t27_ids select id from public.pagos where familia_id::text like '98270000-%'
      union all select id from public.operaciones_cobro where familia_id::text like '98270000-%'
      union all select id from public.cargos where alumno_id::text like '98270000-%' or familia_id::text like '98270000-%'
      union all select id from public.pedidos where familia_id::text like '98270000-%'
      union all select id from public.movimientos_financieros where cuenta_id::text like '98270000-%';
    delete from public.registro_cambios where alumno_id::text like '98270000-%' or detalle ->> 'familia_id' like '98270000-%'
      or entidad_id::text like '98270000-%' or entidad_id in (select id from t27_ids);
    delete from public.operacion_cobro_aplicaciones where operacion_id in (select id from t27_ids);
    delete from public.operaciones_cobro where id in (select id from t27_ids);
    delete from public.propuesta_lineas where propuesta_id in (select id from public.propuestas_pago where pago_id in (select id from t27_ids));
    delete from public.propuestas_pago where pago_id in (select id from t27_ids);
    delete from public.pagos_confirmaciones where pago_id in (select id from t27_ids);
    delete from public.movimientos_financieros where id in (select id from t27_ids);
    delete from public.cuentas_financieras where id::text like '98270000-%';
    delete from public.aplicaciones_pago where pago_id in (select id from t27_ids) or cargo_id in (select id from t27_ids);
    delete from public.operaciones_saldo where cargo_id in (select id from t27_ids);
    delete from public.pagos where id in (select id from t27_ids);
    delete from public.cargos where id in (select id from t27_ids);
    delete from public.inventario_movimientos where variante_id::text like '98270000-%';
    delete from public.pedido_lineas where pedido_id in (select id from t27_ids);
    delete from public.pedidos where id in (select id from t27_ids);
    delete from public.variantes where id::text like '98270000-%';
    delete from public.productos where id::text like '98270000-%';
    delete from public.matricula_planes where id::text like '98270000-%';
    delete from public.matriculas where id::text like '98270000-%';
    delete from public.familia_alumnos where familia_id::text like '98270000-%';
    delete from public.familia_miembros where familia_id::text like '98270000-%';
    delete from public.alumnos where id::text like '98270000-%';
    delete from public.familias where id::text like '98270000-%';
    delete from public.tarifas where plan_id::text like '98270000-%';
    delete from public.planes where id::text like '98270000-%';
    delete from storage.objects where bucket_id = 'comprobantes-pagos' and name like '98270000-%';
    delete from auth.users where id::text like '98270000-%';
    set session_replication_role = origin;
    update public.areas_financieras set bloquea_vencidos = true where id = '0a000000-0000-4000-8000-000000000002';
  $sql$);
end $$;

-- Cargo por su clave de emisión y pago por su nombre de envío.
create function pg_temp.cargo(p text) returns uuid language sql stable as $$ select id from public.cargos where clave_operacion = pg_temp.id(p) $$;
create function pg_temp.pago(p text) returns uuid language sql stable as $$ select id from public.pagos where nombre_original = p || '.pdf' and familia_id::text like '98270000-%' $$;
create function pg_temp.pendiente(p_cargo uuid) returns integer language sql volatile as $$
  select importe_centavos - privado.aplicado_a_cargo(id) from public.cargos where id = p_cargo $$;
create function pg_temp.credito(p text) returns integer language sql volatile as $$ select privado.saldo_libre(pg_temp.id(p), '0a000000-0000-4000-8000-000000000002') $$;
create function pg_temp.lineas(variadic p text[] default '{}') returns text language sql volatile as $$
  select quote_literal(coalesce(jsonb_agg(jsonb_build_object('cargo_id', pg_temp.cargo(split_part(x, ':', 1)), 'importe_centavos', split_part(x, ':', 2)::int,
    'pendiente_centavos', pg_temp.pendiente(pg_temp.cargo(split_part(x, ':', 1))), 'en_revision_otros_centavos', coalesce(nullif(split_part(x, ':', 3), '')::int, 0))), '[]')::text) || '::jsonb'
  from unnest(p) x $$;

create function pg_temp.enviar(p_nombre text, p_importe int, p_modo text, p_credito int, p_lineas text, p_familia text default 'f1', p_archivo text default null)
returns text language sql volatile as $$
  select format('select (public.familia_enviar_comprobante(%L, %L, %L, %L, %s, %L, %L, %L, %L, %s, %s, null, %L, %L)).pago_id::text',
    pg_temp.id(case p_familia when 'f1' then '01' else '02' end), pg_temp.id(p_familia), pg_temp.id(p_familia) || '/' || md5(p_nombre)::uuid || '.pdf', p_nombre || '.pdf',
    p_importe, '2026-02-01', 'C-' || p_nombre, md5(coalesce(p_archivo, p_nombre)) || md5('x'), p_modo, p_credito, p_lineas, md5('clave' || p_nombre)::uuid, '0a000000-0000-4000-8000-000000000002') $$;
create function pg_temp.archivo(p_nombre text, p_familia text default 'f1') returns void language sql as $$
  select extensions.dblink_exec('base', format($s$insert into storage.objects (bucket_id, name, metadata) values ('comprobantes-pagos', %L, '{"mimetype":"application/pdf","size":2048}')$s$,
    pg_temp.id(p_familia) || '/' || md5(p_nombre)::uuid || '.pdf')) $$;
create function pg_temp.cerrar(p_pago text, p_recibido int, p_credito int, p_lineas text, p_clave uuid default gen_random_uuid(), p_coincidencia text default null)
returns text language sql volatile as $$
  select format('select public.admin_cerrar_comprobante(%L, %s, %s, %s, %L, %L, null, %L, null, %L, %L)::text',
    pg_temp.pago(p_pago), p_recibido, p_credito, p_lineas, pg_temp.id('d1'), '2026-02-02', 'Ajuste de prueba', p_coincidencia, p_clave) $$;

-- Ejecuta y devuelve el resultado o «sqlstate mensaje».
create function pg_temp.hacer(p_con text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  select r.x into v from extensions.dblink(p_con, p_sql) as r (x text);
  return v;
exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.recoger(p_con text) returns text language plpgsql as $$
declare v text; v_resto text;
begin
  begin
    select r.x into v from extensions.dblink_get_result(p_con) as r (x text);
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  loop
    begin
      perform * from extensions.dblink_get_result(p_con) as r (x text);
      exit when not found;
    exception when others then exit; end;
  end loop;
  return v;
end $$;
-- A trabaja sin confirmar; B llega, debe esperar, y termina cuando A confirma.
create temp table carrera (a text, b text, espero boolean);
create function pg_temp.carrera(p_a text, p_b text, p_final text default 'commit') returns void language plpgsql as $$
declare v_a text; v_espero boolean;
begin
  perform extensions.dblink_exec('a', 'begin');
  v_a := pg_temp.hacer('a', p_a);
  perform extensions.dblink_send_query('b', p_b);
  perform pg_sleep(0.25);
  v_espero := extensions.dblink_is_busy('b') = 1;
  if p_final = 'cortar' then
    -- La conexión muere antes de confirmar.
    perform extensions.dblink_exec('base', format('do $x$ begin perform pg_terminate_backend(pid) from pg_stat_activity where application_name = %L; end $x$', 't27a'));
  else
    perform extensions.dblink_exec('a', p_final);
  end if;
  truncate carrera;
  insert into carrera values (v_a, pg_temp.recoger('b'), v_espero);
end $$;

create function pg_temp.inconsistencias() returns text language sql volatile as $$
  select string_agg(x, ', ') from (
    select 'pago ' || p.id as x from public.pagos p where p.familia_id::text like '98270000-%'
      and privado.aplicado_de_pago(p.id) not between 0 and case when p.estado = 'validado' then p.importe_centavos else 0 end
    union all select 'cargo ' || c.id from public.cargos c where (c.alumno_id::text like '98270000-%' or c.familia_id::text like '98270000-%')
      and privado.aplicado_a_cargo(c.id) not between 0 and c.importe_centavos
    union all select 'ingreso ' || p.id from public.pagos p left join public.movimientos_financieros m on m.pago_id = p.id
      where p.familia_id::text like '98270000-%' group by p.id
      having coalesce(sum(m.importe_centavos), 0) not in (0, case when p.estado = 'validado' then p.importe_centavos else 0 end)
    union all select 'cierre ' || p.id from public.pagos p join public.propuestas_pago pr on pr.pago_id = p.id
      where p.familia_id::text like '98270000-%' and p.estado = 'validado' and not exists (select 1 from public.operaciones_cobro o where o.pago_id = p.id and o.tipo = 'comprobante')
    union all select 'operación ' || o.id from public.operaciones_cobro o where o.familia_id::text like '98270000-%'
      and (o.aplicado_centavos - o.liberado_centavos) <> (select coalesce(sum(a.importe_centavos), 0) from public.operacion_cobro_aplicaciones oa
        join public.aplicaciones_pago a on a.id = oa.aplicacion_id where oa.operacion_id = o.id)
    union all select 'familia ajena ' || a.id from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id join public.cargos c on c.id = a.cargo_id
      where p.familia_id::text like '98270000-%' and not (c.familia_id is not distinct from p.familia_id
        or exists (select 1 from public.familia_alumnos fa where fa.familia_id = p.familia_id and fa.alumno_id = c.alumno_id))) y $$;

create function pg_temp.conectar(p_con text) returns void language plpgsql as $$
begin
  if p_con = any (coalesce(extensions.dblink_get_connections(), '{}')) then
    begin perform extensions.dblink_disconnect(p_con); exception when others then null; end;
  end if;
  perform extensions.dblink_connect(p_con, format('host=%s port=%s dbname=postgres user=postgres password=postgres application_name=t27%s',
    host(inet_server_addr()), inet_server_port(), p_con));
  if p_con not in ('base', 'srv') then
    perform extensions.dblink_exec(p_con, $s$set role authenticated; set request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000002","role":"authenticated"}'$s$);
  end if;
end $$;
select pg_temp.conectar(c) from unnest(array['base', 'srv', 'a', 'b', 'c', 'd', 'e', 'f']) c;

-- Familia f1: Ana (a1) y Bruno (a2). Familia f2: Dora (a3) y también Bruno.
-- Cargos de MXN 60: 31 Ana, 32 Bruno, 33 Dora. Un pedido de f1 por MXN 10.
create function pg_temp.preparar() returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('base', $sql$
    -- Se compra en la tienda con cargos atrasados a propósito (el bloqueo se prueba en servicios.test.sql).
    update public.areas_financieras set bloquea_vencidos = false where id = '0a000000-0000-4000-8000-000000000002';
    insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
      select '00000000-0000-0000-0000-000000000000', ('98270000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 't27.conc' || n || '@ejemplo.test', now(), now() from generate_series(1, 2) n;
    insert into public.familias (id, nombre) values ('98270000-0000-4000-8000-0000000000f1', 'Familia Cobro Uno'), ('98270000-0000-4000-8000-0000000000f2', 'Familia Cobro Dos');
    insert into public.familia_miembros (familia_id, user_id) values ('98270000-0000-4000-8000-0000000000f1', '98270000-0000-4000-8000-000000000001'), ('98270000-0000-4000-8000-0000000000f2', '98270000-0000-4000-8000-000000000002');
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
      select ('98270000-0000-4000-8000-0000000000a' || n)::uuid, 'Alumno ' || n, 'Cobro', (select id from public.categorias where nombre = 'Prueba Juvenil') from generate_series(1, 3) n;
    insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde) values
      ('98270000-0000-4000-8000-0000000000f1', '98270000-0000-4000-8000-0000000000a1', '2026-01-01'), ('98270000-0000-4000-8000-0000000000f1', '98270000-0000-4000-8000-0000000000a2', '2026-01-01'),
      ('98270000-0000-4000-8000-0000000000f2', '98270000-0000-4000-8000-0000000000a2', '2026-01-01'), ('98270000-0000-4000-8000-0000000000f2', '98270000-0000-4000-8000-0000000000a3', '2026-01-01');
    insert into public.matriculas (id, alumno_id)
      select ('98270000-0000-4000-8000-0000000000e' || n)::uuid, ('98270000-0000-4000-8000-0000000000a' || n)::uuid from generate_series(1, 3) n;
    insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('98270000-0000-4000-8000-0000000000b1', 'Plan concurrencia cobro', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000002');
    insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('98270000-0000-4000-8000-0000000000b1', 6000, '2026-01-01');
    insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
      select ('98270000-0000-4000-8000-0000000000c' || n)::uuid, ('98270000-0000-4000-8000-0000000000e' || n)::uuid, '98270000-0000-4000-8000-0000000000b1', '2026-01-01' from generate_series(1, 3) n;
    insert into public.cuentas_financieras (id, nombre, tipo, area_id) values ('98270000-0000-4000-8000-0000000000d1', 'Banco concurrencia cobro', 'banco', '0a000000-0000-4000-8000-000000000002');
    insert into public.productos (id, nombre, creado_por) values ('98270000-0000-4000-8000-0000000000b2', 'Gorra concurrencia cobro', 'd0000000-0000-4000-8000-000000000002');
    insert into public.variantes (id, producto_id, nombre, precio_centavos, existencias) values ('98270000-0000-4000-8000-0000000000b3', '98270000-0000-4000-8000-0000000000b2', 'Única', 1000, 1000);
  $sql$);
  perform pg_temp.hacer('a', format('select public.admin_emitir_cargo(%L, ''2026-01-01'', ''2026-01-31'', ''2026-01-05'', null, null, %L)::text', pg_temp.id('c' || n), pg_temp.id('3' || n))) from generate_series(1, 3) n;
end $$;
create function pg_temp.emitir(p_k int, p_clave text, p_mes date) returns text language sql as $$
  select format('select public.admin_emitir_cargo(%L, %L, %L, %L, null, null, %L)::text', pg_temp.id('c' || p_k), p_mes, (p_mes + interval '1 month - 1 day')::date, p_mes + 4, pg_temp.id(p_clave)) $$;
create function pg_temp.mandar(p_nombre text, p_importe int, p_modo text, p_credito int, p_lineas text, p_familia text default 'f1', p_archivo text default null) returns text language plpgsql as $$
begin
  perform pg_temp.archivo(p_nombre, p_familia);
  return pg_temp.hacer('srv', pg_temp.enviar(p_nombre, p_importe, p_modo, p_credito, p_lineas, p_familia, p_archivo));
end $$;
create function pg_temp.pedido() returns uuid language plpgsql as $$
declare v text;
begin
  perform extensions.dblink_exec('f', format('set request.jwt.claims = %L', '{"sub":"98270000-0000-4000-8000-000000000001","role":"authenticated"}'));
  v := pg_temp.hacer('f', format($s$select public.familia_confirmar_pedido(%L, '[{"variante":"98270000-0000-4000-8000-0000000000b3","cantidad":1}]', 1000, gen_random_uuid()) ->> 'pedido_id'$s$, pg_temp.id('f1')));
  perform extensions.dblink_exec('f', format('set request.jwt.claims = %L', '{"sub":"d0000000-0000-4000-8000-000000000002","role":"authenticated"}'));
  return v;
end $$;

-- 1. Doble clic: la misma confirmación dos veces a la vez.
select pg_temp.preparar();
select matches(pg_temp.mandar('p1', 6500, 'cargos', 500, pg_temp.lineas('31:6000')), '^[0-9a-f-]{36}$', 'el envío queda registrado');
select pg_temp.carrera(x, x) from (select pg_temp.cerrar('p1', 6500, 500, pg_temp.lineas('31:6000'), pg_temp.id('71')) as x) y;
select ok(espero, 'la segunda confirmación espera a la primera') from carrera;
select is(b::jsonb - 'repetido', a::jsonb - 'repetido', 'y devuelve el mismo resultado') from carrera;
select results_eq($$select count(*)::int, sum(importe_centavos)::int from public.movimientos_financieros where pago_id = pg_temp.pago('p1')$$, $$values (1, 6500)$$, 'con un solo ingreso');

-- 2. Dos personas confirman el mismo comprobante con claves distintas.
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'cargos', 0, pg_temp.lineas('31:6000'));
select pg_temp.carrera(pg_temp.cerrar('p1', 6000, 0, pg_temp.lineas('31:6000')), pg_temp.cerrar('p1', 6000, 6000, pg_temp.lineas()));
select is(b, 'P0001 El pago ya fue revisado. Recarga la página.', 'la segunda decisión no se aplica') from carrera;
select is(pg_temp.pendiente(pg_temp.cargo('31')) + pg_temp.credito('f1'), 0, 'vale la primera');

-- 3. La conexión muere antes de confirmar: no queda nada y otro puede cerrar.
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'cargos', 0, pg_temp.lineas('31:6000'));
select pg_temp.carrera(x, x, 'cortar') from (select pg_temp.cerrar('p1', 6000, 0, pg_temp.lineas('31:6000'), pg_temp.id('73')) as x) y;
select is((b::jsonb ->> 'repetido')::boolean, false, 'tras el corte, el reintento es quien confirma') from carrera;
select results_eq($$select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.pago('p1') union all select count(*)::int from public.aplicaciones_pago where pago_id = pg_temp.pago('p1')$$,
  $$values (1), (1)$$, 'una sola vez');
select pg_temp.conectar('a');

-- 4. Dos familias pagan a la vez el cargo que comparten.
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'cargos', 0, pg_temp.lineas('32:6000')), pg_temp.mandar('q1', 6000, 'cargos', 0, pg_temp.lineas('32:6000'), 'f2');
select pg_temp.carrera(pg_temp.cerrar('p1', 6000, 0, pg_temp.lineas('32:6000:6000')), pg_temp.cerrar('q1', 6000, 0, pg_temp.lineas('32:6000:6000')));
select ok(espero and b like 'HTM02%', 'el segundo cierre espera y se detiene: el cargo ya está pagado') from carrera;
select is(pg_temp.inconsistencias(), null, 'sin cobro doble');
select is((select estado from public.pagos where id = pg_temp.pago('q1')), 'en_revision', 'su comprobante sigue en revisión');

-- 5. La emisión consume el saldo mientras alguien lo aplica a mano, y al revés.
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'anticipo', 6000, pg_temp.lineas());
select pg_temp.hacer('a', pg_temp.cerrar('p1', 6000, 6000, pg_temp.lineas()));
select pg_temp.carrera(pg_temp.emitir(1, '41', '2026-02-01'), format('select public.admin_aplicar_credito(%L, 6000, %s, null, gen_random_uuid())::text', pg_temp.id('f1'), pg_temp.lineas('31:6000')));
select ok(espero and b like 'HTM02%', 'el saldo que tomó la emisión no se aplica otra vez') from carrera;
select is(pg_temp.pendiente(pg_temp.cargo('41')), 0, 'el cargo nuevo quedó pagado');
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'anticipo', 6000, pg_temp.lineas());
select pg_temp.hacer('a', pg_temp.cerrar('p1', 6000, 6000, pg_temp.lineas()));
select pg_temp.carrera(format('select public.admin_aplicar_credito(%L, 6000, %s, null, gen_random_uuid())::text', pg_temp.id('f1'), pg_temp.lineas('31:6000')), pg_temp.emitir(1, '41', '2026-02-01'));
select results_eq($$select pg_temp.pendiente(pg_temp.cargo('31')), pg_temp.pendiente(pg_temp.cargo('41')), pg_temp.credito('f1')$$, $$values (0, 6000, 0)$$, 'en el orden contrario, el cargo nuevo queda pendiente');

-- 6. Dos aplicaciones manuales del mismo saldo.
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'anticipo', 6000, pg_temp.lineas());
select pg_temp.hacer('a', pg_temp.cerrar('p1', 6000, 6000, pg_temp.lineas()));
select pg_temp.carrera(format('select public.admin_aplicar_credito(%L, 6000, %s, null, gen_random_uuid())::text', pg_temp.id('f1'), pg_temp.lineas('31:6000')),
  format('select public.admin_aplicar_credito(%L, 6000, %s, null, gen_random_uuid())::text', pg_temp.id('f1'), pg_temp.lineas('32:6000')));
select ok(espero and b like 'HTM02%', 'el mismo saldo no paga dos cargos') from carrera;
select is(pg_temp.inconsistencias(), null, 'el saldo se usa una vez');

-- 7. Cierre y cancelación del pedido, en los dos órdenes.
select pg_temp.preparar();
create temp table ped as select pg_temp.pedido() as id;
create function pg_temp.lp() returns text language sql volatile as $$ select quote_literal(jsonb_build_array(jsonb_build_object('cargo_id', c.id, 'importe_centavos', 1000, 'pendiente_centavos', 1000))::text) || '::jsonb'
  from public.cargos c where c.pedido_id = (select id from ped) $$;
select pg_temp.mandar('p1', 1000, 'cargos', 0, pg_temp.lp());
select pg_temp.carrera(format('select public.admin_cancelar_pedido(%L, ''Sin talla'', gen_random_uuid())::text', (select id from ped)), pg_temp.cerrar('p1', 1000, 0, pg_temp.lp()));
select ok(b like 'HTM02%', 'cancelado primero: el cierre se detiene') from carrera;
select pg_temp.preparar();
update ped set id = pg_temp.pedido();
select pg_temp.mandar('p1', 1000, 'cargos', 0, pg_temp.lp());
select pg_temp.carrera(pg_temp.cerrar('p1', 1000, 0, pg_temp.lp()), format('select public.admin_cancelar_pedido(%L, ''Sin talla'', gen_random_uuid())::text', (select id from ped)));
select ok(espero, 'cerrado primero: la cancelación espera') from carrera;
select results_eq($$select pg_temp.credito('f1'), (select estado from public.pedidos where id = (select id from ped))$$, $$values (1000, 'cancelado'::text)$$, 'y devuelve el dinero como saldo a favor');
select is(pg_temp.inconsistencias(), null, 'sin descuadres');

-- 7b. Mientras la cancelación espera el cargo, otro pago se aplica a él y
-- alguien intenta anular ese pago. Antes se interbloqueaba.
select pg_temp.preparar();
update ped set id = pg_temp.pedido();
select pg_temp.mandar('p1', 6000, 'anticipo', 6000, pg_temp.lineas());
select pg_temp.hacer('a', pg_temp.cerrar('p1', 6000, 6000, pg_temp.lineas()));
select extensions.dblink_exec('a', 'begin');
select pg_temp.hacer('a', format('select public.admin_aplicar_credito(%L, 6000, %s, null, gen_random_uuid())::text', pg_temp.id('f1'), pg_temp.lp()));
select extensions.dblink_send_query('b', format('select public.admin_cancelar_pedido(%L, ''Sin talla'', gen_random_uuid())::text', (select id from ped)));
select pg_sleep(0.25);
select extensions.dblink_send_query('c', format('select public.admin_anular_pago(%L, ''No llegó'', gen_random_uuid())::text', pg_temp.pago('p1')));
select pg_sleep(0.25);
select is(extensions.dblink_is_busy('b') + extensions.dblink_is_busy('c'), 2, 'cancelación y anulación esperan a la aplicación');
select extensions.dblink_exec('a', 'commit');
select results_eq($$select x, pg_temp.recoger(x) !~ '^[0-9A-Z]{5} ' from unnest(array['b', 'c']) x$$, $$values ('b'::text, true), ('c', true)$$, 'las dos terminan, sin interbloqueo');
select is(pg_temp.inconsistencias(), null, 'y el pago anulado no conserva aplicaciones');

-- 8. Anular y reasignar el mismo pago a la vez.
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'cargos', 0, pg_temp.lineas('31:6000'));
select pg_temp.hacer('a', pg_temp.cerrar('p1', 6000, 0, pg_temp.lineas('31:6000')));
select pg_temp.carrera(format('select public.admin_anular_pago(%L, ''No llegó'', gen_random_uuid())::text', pg_temp.pago('p1')),
  format('select public.admin_reasignar_pago(%L, %L, %s, ''Es de Bruno'', null, gen_random_uuid())::text', pg_temp.pago('p1'),
    (select array_agg(id) from public.aplicaciones_pago where pago_id = pg_temp.pago('p1')), pg_temp.lineas('32:6000')));
select is(b, 'P0001 Solo se corrige la distribución de un pago validado.', 'un pago anulado no se reasigna') from carrera;
select is(pg_temp.inconsistencias(), null, 'todo compensado una vez');

-- 9. El mismo archivo en dos familias, cerrado a la vez. No comparten familia.
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'anticipo', 6000, pg_temp.lineas());
select pg_temp.hacer('a', format('select public.admin_observar_pago(%L, ''x'')::text', pg_temp.pago('p1')));
select pg_temp.preparar();
select pg_temp.mandar('p1', 6000, 'anticipo', 6000, pg_temp.lineas(), 'f1', 'igual'), pg_temp.mandar('q1', 6000, 'anticipo', 6000, pg_temp.lineas(), 'f2', 'igual');
select pg_temp.carrera(pg_temp.cerrar('p1', 6000, 6000, pg_temp.lineas(), gen_random_uuid(), 'Revisado'), pg_temp.cerrar('q1', 6000, 6000, pg_temp.lineas()));
select ok(espero and b like 'HTM01%', 'el segundo ve al primero y pide un motivo') from carrera;
select is((select count(*)::int from public.movimientos_financieros where cuenta_id = pg_temp.id('d1')), 1, 'un solo ingreso');

-- 10. El mismo pago de oficina registrado por dos personas, y dos envíos iguales.
select pg_temp.preparar();
select pg_temp.carrera(x, x) from (select format('select public.admin_cobrar(%L, ''transferencia'', ''2026-02-01'', ''OFI-900'', 6000, 0, %s, %L, ''2026-02-01'', null, null, null, null, gen_random_uuid())::text',
  pg_temp.id('f1'), pg_temp.lineas('31:6000'), pg_temp.id('d1')) as x) y;
select ok(espero and b ~ '^HTM0[12]', 'el segundo registro se detiene') from carrera;
select is((select count(*)::int from public.pagos where familia_id = pg_temp.id('f1')), 1, 'queda un solo pago');
select pg_temp.archivo('p9');
select extensions.dblink_exec(c, 'reset role') from unnest(array['a', 'b']) c;
select pg_temp.carrera(x, x) from (select pg_temp.enviar('p9', 6000, 'cargos', 0, pg_temp.lineas('32:6000')) as x) y;
select ok(a = b, 'dos envíos simultáneos con la misma clave son uno') from carrera;
select extensions.dblink_exec(c, 'set role authenticated') from unnest(array['a', 'b']) c;
select is((select count(*)::int from public.propuestas_pago where pago_id = pg_temp.pago('p9')), 1, 'con una sola propuesta');

-- 11. Vincular como evidencia y cerrar a la vez.
select pg_temp.carrera(format('select public.admin_vincular_comprobante(%L, (select id from public.pagos where referencia = ''OFI-900'' and familia_id = %L), null, null, gen_random_uuid())::text', pg_temp.pago('p9'), pg_temp.id('f1')),
  pg_temp.cerrar('p9', 6000, 0, pg_temp.lineas('32:6000'), gen_random_uuid(), 'Es otro'));
select ok(a like '%evidencia%' and b = 'P0001 El pago ya fue revisado. Recarga la página.', 'el comprobante es evidencia o pago, nunca las dos cosas') from carrera;

-- 12. Mezcla aleatoria reproducible: seis conexiones con todas las operaciones
-- sobre dos familias que comparten un cargo. Se aceptan rechazos de negocio;
-- no se aceptan interbloqueos, errores inesperados ni descuadres.
select pg_temp.preparar();
create temp table azar (operacion text, resultado text);
create function pg_temp.al_azar(p_n int) returns table (operacion text, consulta text) language plpgsql volatile as $$
declare v_f text := case when random() < 0.7 then 'f1' else 'f2' end; v_cargo uuid; v_pend int; v_monto int; v_pago uuid; v_cred int; v_lineas text; v_op int := floor(random() * 13); v_lin jsonb; v_total int;
begin
  -- Hasta tres destinos en orden aleatorio: así se cruzan los cargos.
  select coalesce(jsonb_agg(jsonb_build_object('cargo_id', x.cargo_id, 'importe_centavos', least(700, x.pendiente_centavos), 'pendiente_centavos', x.pendiente_centavos,
      'en_revision_otros_centavos', x.en_revision_otros_centavos)), '[]'), coalesce(sum(least(700, x.pendiente_centavos)), 0) into v_lin, v_total
  from (select * from privado.estado_destinos(pg_temp.id(v_f), '0a000000-0000-4000-8000-000000000002', null, null) e where e.estado = 'vigente' order by random() limit 3) x;
  v_lineas := quote_literal(v_lin::text) || '::jsonb';
  v_cred := privado.saldo_libre(pg_temp.id(v_f), '0a000000-0000-4000-8000-000000000002');
  if v_op <= 2 then
    select id into v_pago from public.pagos where familia_id = pg_temp.id(v_f) and estado = 'en_revision' order by random() limit 1;
    select coalesce(jsonb_agg(jsonb_build_object('cargo_id', x.cargo_id, 'importe_centavos', least(700, x.pendiente_centavos), 'pendiente_centavos', x.pendiente_centavos,
        'en_revision_otros_centavos', x.en_revision_otros_centavos)), '[]'), coalesce(sum(least(700, x.pendiente_centavos)), 0) into v_lin, v_total
    from (select * from privado.estado_destinos(pg_temp.id(v_f), '0a000000-0000-4000-8000-000000000002', null, v_pago) e where e.estado = 'vigente' order by random() limit 3) x;
    return query select 'cerrar'::text, format('select public.admin_cerrar_comprobante(%L, %s, 300, %L, %L, ''2026-02-02'', null, ''azar'', null, ''azar'', gen_random_uuid())::text', v_pago, v_total + 300, v_lin, pg_temp.id('d1'));
  elsif v_op = 3 then
    return query select 'cobrar'::text, format('select public.admin_cobrar(%L, ''transferencia'', ''2026-02-01'', %L, %s, 500, %s, %L, ''2026-02-01'', null, null, null, ''azar'', gen_random_uuid())::text', pg_temp.id(v_f), 'AZ-' || p_n, v_total + 500, v_lineas, pg_temp.id('d1'));
  elsif v_op = 4 then
    return query select 'credito'::text, format('select public.admin_aplicar_credito(%L, %s, %s, null, gen_random_uuid())::text', pg_temp.id(v_f), v_cred, v_lineas);
  elsif v_op = 5 then
    return query select 'emitir'::text, format('select public.admin_emitir_cargo(%L, %L, %L, %L, null, null, gen_random_uuid())::text', pg_temp.id('c' || (1 + floor(random() * 3))::int), m, (m + interval '1 month - 1 day')::date, m + 4)
      from (select ('2026-02-01'::date + make_interval(months => floor(random() * 30)::int))::date as m) z;
  elsif v_op in (6, 7) then
    select a.pago_id into v_pago from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id where p.familia_id = pg_temp.id(v_f) and p.estado = 'validado' order by random() limit 1;
    return query select 'reasignar'::text, format('select public.admin_reasignar_pago(%L, %L, %s, ''azar'', null, gen_random_uuid())::text', v_pago,
      (select array_agg(a.id) from public.aplicaciones_pago a where a.pago_id = v_pago and a.corrige_id is null and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)), case when random() < 0.5 then v_lineas else '''[]''' end);
  elsif v_op = 8 then
    return query select 'anular'::text, format('select public.admin_anular_pago(%L, ''azar'', gen_random_uuid())::text', (select id from public.pagos where familia_id = pg_temp.id(v_f) and estado = 'validado' order by random() limit 1));
  elsif v_op = 9 then
    return query select 'cancelar'::text, format('select public.admin_cancelar_pedido(%L, ''azar'', gen_random_uuid())::text', (select id from public.pedidos where familia_id::text like '98270000-%' and estado = 'confirmado' order by random() limit 1));
  elsif v_op = 10 then
    return query select 'aplicar antiguo'::text, format('select public.admin_aplicar_saldo(%L, gen_random_uuid())::text', (select c.id from public.cargos c where c.alumno_id::text like '98270000-%' and c.importe_centavos > privado.aplicado_a_cargo(c.id) order by random() limit 1));
  elsif v_op = 11 then
    return query select 'corregir antiguo'::text, format('select public.admin_corregir_aplicacion(%L, ''azar'', gen_random_uuid())::text', (select a.id from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id
      where p.familia_id = pg_temp.id(v_f) and a.corrige_id is null and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id) order by random() limit 1));
  else
    return query select 'vincular'::text, format('select public.admin_vincular_comprobante(%L, %L, ''azar'', null, gen_random_uuid())::text', (select id from public.pagos where familia_id = pg_temp.id(v_f) and estado = 'en_revision' order by random() limit 1),
      (select p.id from public.pagos p where p.familia_id = pg_temp.id(v_f) and p.estado = 'validado' and p.origen = 'administracion' and not exists (select 1 from public.pagos v where v.vinculado_a = p.id) order by random() limit 1));
  end if;
end $$;
create function pg_temp.agitar(p_rondas int) returns void language plpgsql as $$
declare v_con text[] := array['a', 'b', 'c', 'd', 'e', 'f']; v_ops text[]; c text; q record; n int := 0; v_f text; v_lin jsonb; v_total int;
begin
  perform setseed(0.27);
  for r in 1..p_rondas loop
    if r % 4 = 1 then
      perform pg_temp.pedido();
    end if;
    v_f := case when r % 3 = 0 then 'f2' else 'f1' end;
    select coalesce(jsonb_agg(jsonb_build_object('cargo_id', x.cargo_id, 'importe_centavos', least(700, x.pendiente_centavos))), '[]'), coalesce(sum(least(700, x.pendiente_centavos)), 0) into v_lin, v_total
    from (select * from privado.estado_destinos(pg_temp.id(v_f), '0a000000-0000-4000-8000-000000000002', null, null) e where e.estado = 'vigente' order by random() limit 3) x;
    insert into azar values ('enviar', pg_temp.mandar('az' || r, v_total + 300, case when v_total = 0 then 'anticipo' else 'cargos' end, 300, quote_literal(v_lin::text) || '::jsonb', v_f));
    v_ops := '{}';
    foreach c in array v_con loop
      n := n + 1;
      select * into q from pg_temp.al_azar(n);
      v_ops := v_ops || q.operacion;
      perform extensions.dblink_send_query(c, q.consulta);
    end loop;
    for i in 1..array_length(v_con, 1) loop
      insert into azar values (v_ops[i], pg_temp.recoger(v_con[i]));
    end loop;
  end loop;
end $$;
select pg_temp.agitar(120);
select is_empty($$select operacion, left(resultado, 200) from azar where resultado ~ '^[0-9A-Z]{5} ' and resultado !~ '^(P0001|HTM01|HTM02) '$$, 'sin interbloqueos ni errores inesperados');
select ok((select bool_and(n > 0) from (select count(*) filter (where resultado !~ '^[0-9A-Z]{5} ') as n from azar group by operacion) x), 'todas las operaciones terminaron bien alguna vez');
select ok((select count(*) from azar where resultado ~ '^HTM02 ') > 0, 'y hubo choques reales entre ellas');
select diag(string_agg(operacion || ' ' || bien || '/' || total, ', ' order by operacion)) from (select operacion, count(*) as total, count(*) filter (where resultado !~ '^[0-9A-Z]{5} ') as bien from azar group by operacion) x;
select is(pg_temp.inconsistencias(), null, 'todo cuadra: pagos, cargos, ingresos, operaciones y familias');

select pg_temp.limpiar();
select extensions.dblink_disconnect(c) from unnest(array['base', 'srv', 'a', 'b', 'c', 'd', 'e', 'f']) c;
select * from finish();
rollback;
