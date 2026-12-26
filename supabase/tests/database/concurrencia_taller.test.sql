-- Taller con varias conexiones reales (dblink): aprobaciones simultáneas,
-- aprobar contra cancelar y dos trabajos por la última refacción. Las
-- transacciones se confirman y se limpian al final; la limpieza omite los
-- disparadores que impiden borrar movimientos: solo la usa esta prueba.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(14);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('98280000-0000-4000-8000-0000000000' || p)::uuid $$;

create function pg_temp.limpiar() returns void language plpgsql as $$
begin
  perform extensions.dblink_exec('base', $sql$
    set session_replication_role = replica;
    create temp table if not exists tt_ids (id uuid);
    truncate tt_ids;
    insert into tt_ids select id from public.vouchers where familia_id::text like '98280000-%'
      union all select id from public.cargos where familia_id::text like '98280000-%'
      union all select p.id from public.voucher_presupuestos p join public.vouchers v on v.id = p.voucher_id where v.familia_id::text like '98280000-%';
    delete from public.registro_cambios where entidad_id in (select id from tt_ids) or actor::text like '98280000-%';
    delete from public.voucher_presupuesto_lineas where presupuesto_id in (select id from tt_ids);
    delete from public.voucher_presupuestos where id in (select id from tt_ids);
    delete from public.voucher_eventos where voucher_id in (select id from tt_ids);
    delete from public.inventario_movimientos where variante_id::text like '98280000-%';
    delete from public.operaciones_saldo where cargo_id in (select id from tt_ids);
    delete from public.cargos where id in (select id from tt_ids);
    delete from public.vouchers where id in (select id from tt_ids);
    delete from public.variantes where id::text like '98280000-%';
    delete from public.productos where id::text like '98280000-%';
    delete from public.familia_miembros where familia_id::text like '98280000-%';
    delete from public.familias where id::text like '98280000-%';
    delete from auth.users where id::text like '98280000-%';
    set session_replication_role = origin;
  $sql$);
end $$;

create function pg_temp.conectar(p_con text, p_usuario text) returns void language plpgsql as $$
begin
  perform extensions.dblink_connect(p_con, format('host=%s port=%s dbname=postgres user=postgres password=postgres', host(inet_server_addr()), inet_server_port()));
  if p_usuario is not null then
    perform extensions.dblink_exec(p_con, format('set role authenticated; set request.jwt.claims = %L', json_build_object('sub', p_usuario, 'role', 'authenticated')::text));
  end if;
end $$;
select pg_temp.conectar('base', null), pg_temp.conectar('adm', 'd0000000-0000-4000-8000-000000000002'),
 
  pg_temp.conectar('f1', '98280000-0000-4000-8000-000000000001'), pg_temp.conectar('f1b', '98280000-0000-4000-8000-000000000001'),
  pg_temp.conectar('f2', '98280000-0000-4000-8000-000000000002');

-- Devuelve el resultado o «sqlstate mensaje».
create function pg_temp.hacer(p_con text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  select r.x into v from extensions.dblink(p_con, p_sql) as r (x text);
  return v;
exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.recoger(p_con text) returns text language plpgsql as $$
declare v text;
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
create function pg_temp.carrera(p_con_a text, p_a text, p_con_b text, p_b text) returns void language plpgsql as $$
declare v_a text; v_espero boolean;
begin
  perform extensions.dblink_exec(p_con_a, 'begin');
  v_a := pg_temp.hacer(p_con_a, p_a);
  perform extensions.dblink_send_query(p_con_b, p_b);
  perform pg_sleep(0.3);
  v_espero := extensions.dblink_is_busy(p_con_b) = 1;
  perform extensions.dblink_exec(p_con_a, 'commit');
  truncate carrera;
  insert into carrera values (v_a, pg_temp.recoger(p_con_b), v_espero);
end $$;

-- Dos familias y una refacción con las existencias que pida cada escenario.
create function pg_temp.preparar(p_existencias int) returns void language plpgsql as $$
begin
  perform pg_temp.limpiar();
  perform extensions.dblink_exec('base', format($sql$
    insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
      select '00000000-0000-0000-0000-000000000000', ('98280000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'taller.conc' || n || '@ejemplo.test', now(), now() from generate_series(1, 2) n;
    insert into public.familias (id, nombre) values ('98280000-0000-4000-8000-0000000000f1', 'Familia Taller Uno'), ('98280000-0000-4000-8000-0000000000f2', 'Familia Taller Dos');
    insert into public.familia_miembros (familia_id, user_id) values ('98280000-0000-4000-8000-0000000000f1', '98280000-0000-4000-8000-000000000001'), ('98280000-0000-4000-8000-0000000000f2', '98280000-0000-4000-8000-000000000002');
    insert into public.productos (id, nombre, creado_por) values ('98280000-0000-4000-8000-0000000000b1', 'Desviador concurrencia', 'd0000000-0000-4000-8000-000000000002');
    insert into public.variantes (id, producto_id, nombre, precio_centavos, existencias) values ('98280000-0000-4000-8000-0000000000b2', '98280000-0000-4000-8000-0000000000b1', 'Única', 5000, %s);
  $sql$, p_existencias));
end $$;

-- Voucher de una familia con su presupuesto enviado (una refacción). Devuelve el presupuesto.
create temp table t (k text primary key, voucher uuid, presupuesto uuid);
create function pg_temp.armar(p_k text, p_familia text) returns void language plpgsql as $$
declare v uuid; p uuid;
begin
  v := pg_temp.hacer('adm', format('select public.admin_crear_voucher(%L, null, null, ''mecanico'', ''Cambio'', ''Prueba'', null, gen_random_uuid())::text', pg_temp.id(p_familia)))::uuid;
  perform pg_temp.hacer('adm', format('select public.taller_cambiar_estado(%L, 1, ''en_revision'', null)::text', v));
  p := pg_temp.hacer('adm', format($s$select public.taller_guardar_presupuesto(%L, 2, 'Roto', '[{"tipo":"refaccion","descripcion":"Desviador","variante_id":"98280000-0000-4000-8000-0000000000b2","cantidad":1,"precio_centavos":5000}]', null, true, gen_random_uuid())::text$s$, v))::uuid;
  insert into t values (p_k, v, p) on conflict (k) do update set voucher = excluded.voucher, presupuesto = excluded.presupuesto;
end $$;
create function pg_temp.aprobar(p_k text, p_clave uuid default gen_random_uuid()) returns text language sql as $$
  select format('select public.familia_responder_presupuesto(%L, true, null, %L)::text', (select presupuesto from t where k = p_k), p_clave) $$;
create function pg_temp.cancelar(p_k text) returns text language sql as $$
  select format('select public.admin_cancelar_voucher(%L, ''Se canceló'', gen_random_uuid())::text', (select voucher from t where k = p_k)) $$;
create function pg_temp.resumen(p_k text) returns table (estado text, cargos int, vigentes int, existencias int, movimientos int) language sql volatile as $$
  select v.estado,
    (select count(*)::int from public.cargos c where c.voucher_id = v.id),
    (select count(*)::int from public.cargos c where c.voucher_id = v.id and c.anulado_en is null),
    (select x.existencias from public.variantes x where x.id = pg_temp.id('b2')),
    (select coalesce(sum(cantidad), 0)::int from public.inventario_movimientos m where m.voucher_id = v.id)
  from public.vouchers v where v.id = (select voucher from t where k = p_k) $$;

-- 1. Dos toques de «Aprobar» a la vez.
select pg_temp.preparar(5);
select pg_temp.armar('v', 'f1');
select pg_temp.carrera('f1', x, 'f1b', x) from (select pg_temp.aprobar('v', pg_temp.id('71')) as x) y;
select ok(espero, 'la segunda aprobación espera a la primera') from carrera;
select is((b::jsonb ->> 'repetido')::boolean, true, 'con la misma clave devuelve lo ya hecho') from carrera;
select results_eq($$select * from pg_temp.resumen('v')$$, $$values ('aprobado'::text, 1, 1, 4, -1)$$, 'un cargo y una pieza descontada');

select pg_temp.preparar(5);
select pg_temp.armar('v', 'f1');
select pg_temp.carrera('f1', pg_temp.aprobar('v'), 'f1b', pg_temp.aprobar('v'));
select ok(espero and b like 'P0001 Este presupuesto ya no está vigente%', 'con otra clave la segunda no se aplica') from carrera;
select results_eq($$select * from pg_temp.resumen('v')$$, $$values ('aprobado'::text, 1, 1, 4, -1)$$, 'un solo cargo');

-- 2. Aprobar contra cancelar, en los dos órdenes.
select pg_temp.preparar(5);
select pg_temp.armar('v', 'f1');
select pg_temp.carrera('f1', pg_temp.aprobar('v'), 'adm', pg_temp.cancelar('v'));
select ok(espero, 'la cancelación espera a la aprobación') from carrera;
select is(b::jsonb ->> 'estado', 'cancelado', 'y después cancela lo aprobado') from carrera;
select results_eq($$select * from pg_temp.resumen('v')$$, $$values ('cancelado'::text, 1, 0, 5, 0)$$, 'cargo anulado y pieza devuelta una vez');

select pg_temp.preparar(5);
select pg_temp.armar('v', 'f1');
select pg_temp.carrera('adm', pg_temp.cancelar('v'), 'f1', pg_temp.aprobar('v'));
select ok(espero and b like 'P0001 El voucher ya está cerrado%', 'cancelado primero: la aprobación se rechaza') from carrera;
select results_eq($$select * from pg_temp.resumen('v')$$, $$values ('cancelado'::text, 0, 0, 5, 0)$$, 'sin cargo ni descuento');

-- 3. Dos trabajos por la última refacción.
select pg_temp.preparar(1);
select pg_temp.armar('v', 'f1'), pg_temp.armar('w', 'f2');
select pg_temp.carrera('f1', pg_temp.aprobar('v'), 'f2', pg_temp.aprobar('w'));
select ok(espero, 'la segunda aprobación espera la pieza') from carrera;
select alike(b, 'P0001 No hay existencias suficientes de Desviador%', 'y ya no la encuentra') from carrera;
select results_eq($$select * from pg_temp.resumen('v')$$, $$values ('aprobado'::text, 1, 1, 0, -1)$$, 'la primera se la lleva');
select results_eq($$select * from pg_temp.resumen('w')$$, $$values ('cotizado'::text, 0, 0, 0, 0)$$, 'la segunda queda por aprobar, sin cargo ni existencias negativas');

select pg_temp.limpiar();
select extensions.dblink_disconnect(c) from unnest(array['base', 'adm', 'f1', 'f1b', 'f2']) c;
select * from finish();
rollback;
