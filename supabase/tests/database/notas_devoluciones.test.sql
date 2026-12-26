-- Nota de crédito (reduce la deuda sin mover caja), devolución de saldo a favor
-- y su anulación: reintentos, topes, historial y cuadre del reporte.
-- Datos ficticios; todo se deshace al final.
begin;
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(60);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.hoy() returns date language sql stable security definer as $$ select privado.hoy() $$;
create temp table ids (k text primary key, v uuid);
grant select, insert on ids to authenticated;
create function pg_temp.id(p text) returns uuid language sql stable as $$
  select case p when 'fam' then '96200000-0000-4000-8000-0000000000f1'::uuid
    when 'eq' then '0a000000-0000-4000-8000-000000000001'::uuid
    when 'caja' then 'e4000000-0000-4000-8000-000000000001'::uuid
    when 'banco' then 'e4000000-0000-4000-8000-000000000002'::uuid
    else (select v from ids where k = p) end
$$;
create function pg_temp.guardar(p text, x uuid) returns uuid language sql as $$ insert into ids values (p, x) returning v $$;
create function pg_temp.clave(n int) returns uuid language sql immutable as $$ select ('96200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.pendiente(p text) returns integer language sql volatile security definer as $$
  select importe_centavos - privado.aplicado_a_cargo(id) from public.cargos where id = pg_temp.id(p) $$;
create function pg_temp.libre() returns integer language sql volatile security definer as $$
  select privado.saldo_libre(pg_temp.id('fam'), pg_temp.id('eq')) $$;
create function pg_temp.total(p text) returns bigint language sql volatile as $$
  select (public.admin_reporte_financiero(pg_temp.hoy()) #>> array['totales', p])::bigint $$;
-- Variación de un total respecto de la foto inicial.
create temp table base (k text primary key, v bigint);
grant select, insert on base to authenticated;
create function pg_temp.delta(p text) returns bigint language sql volatile as $$ select pg_temp.total(p) - (select v from base where k = p) $$;
create function pg_temp.cuadra() returns boolean language sql volatile as $$
  select pg_temp.total('pagos_validados') = pg_temp.total('pagos_en_caja') + pg_temp.total('pagos_sin_registrar') + pg_temp.total('notas_credito')
    and pg_temp.total('saldo_a_favor') = pg_temp.total('pagos_validados') - pg_temp.total('pagos_aplicado') - pg_temp.total('devoluciones')
    and pg_temp.total('pagos_descuadrados') = 0
$$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.familias (id, nombre) values (pg_temp.id('fam'), 'Familia Notas');

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
insert into base select k, pg_temp.total(k) from unnest(array['pagos_validados', 'pagos_en_caja', 'pagos_sin_registrar', 'notas_credito',
  'pagos_aplicado', 'saldo_a_favor', 'devoluciones', 'saldo_cuentas', 'cargos_pendiente']) k;
select ok(pg_temp.cuadra(), 'el reporte cuadra antes de empezar');
select pg_temp.guardar('cargo', public.admin_cargo_manual(pg_temp.id('fam'), pg_temp.id('eq'), 'Inscripción', 5000, pg_temp.hoy() + 5, 'Alta', gen_random_uuid()));

-- ─── Nota de crédito ───────────────────────────────────────────────────────
select throws_ok($$select public.admin_nota_credito(pg_temp.id('cargo'), 100, repeat('x', 81), gen_random_uuid())$$, 'P0001', null, 'el motivo admite hasta 80 caracteres');
select throws_ok($$select public.admin_nota_credito(pg_temp.id('cargo'), 100, '  ', gen_random_uuid())$$, 'P0001', null, 'y es obligatorio');
select throws_ok($$select public.admin_nota_credito(pg_temp.id('cargo'), 0, 'Cero', gen_random_uuid())$$, 'P0001', null, 'sin importes en cero');
select throws_ok($$select public.admin_nota_credito(pg_temp.id('cargo'), 5001, 'De más', gen_random_uuid())$$, 'P0001', null, 'no supera lo pendiente');
select is((select count(*)::int from public.pagos where familia_id = pg_temp.id('fam')), 0, 'una nota rechazada no deja pago');
select pg_temp.guardar('nota', public.admin_nota_credito(pg_temp.id('cargo'), 1500, 'Descuento por lluvia', pg_temp.clave(1)));
select is(public.admin_nota_credito(pg_temp.id('cargo'), 1500, 'Descuento por lluvia', pg_temp.clave(1)), pg_temp.id('nota'), 'el reintento devuelve la misma nota');
select throws_ok($$select public.admin_nota_credito(pg_temp.id('cargo'), 1400, 'Descuento por lluvia', pg_temp.clave(1))$$, 'P0001', null, 'la misma clave con otro importe se rechaza');
select is((select count(*)::int from public.pagos where familia_id = pg_temp.id('fam')), 1, 'una sola nota');
select is(pg_temp.pendiente('cargo'), 3500, 'reduce lo que se debe');
select results_eq($$select medio, estado, importe_centavos, area_id, recibo_numero is not null from public.pagos where id = pg_temp.id('nota')$$,
  $$values ('nota_credito'::text, 'validado'::text, 1500, pg_temp.id('eq'), true)$$, 'es un pago interno con folio');
select is((select count(*)::int from public.movimientos_financieros where pago_id = pg_temp.id('nota')), 0, 'no mueve caja');
select throws_ok($$select public.admin_registrar_pago_en_cuenta(pg_temp.id('nota'), pg_temp.id('caja'), pg_temp.hoy(), gen_random_uuid())$$, 'P0001', null, 'ni se puede meter a caja');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('nota'), 100, pg_temp.id('caja'), pg_temp.hoy(), 'x', gen_random_uuid())$$,
  'P0001', 'Solo se devuelve dinero de un pago validado.', 'una nota no se devuelve en dinero');
select is(pg_temp.delta('notas_credito'), 1500::bigint, 'el reporte la separa');
select is(pg_temp.delta('pagos_sin_registrar'), 0::bigint, 'sin contarla como dinero por registrar');
select is(pg_temp.delta('saldo_cuentas'), 0::bigint, 'ni en los saldos de cuentas');
select ok(pg_temp.cuadra(), 'cuadra con la nota');

-- ─── Devolución ────────────────────────────────────────────────────────────
select pg_temp.guardar('pago', public.admin_registrar_pago(pg_temp.id('fam'), 10000, pg_temp.hoy(), 'efectivo', null, gen_random_uuid()));
select public.admin_registrar_pago_en_cuenta(pg_temp.id('pago'), pg_temp.id('caja'), pg_temp.hoy(), gen_random_uuid());
select public.admin_aplicar_pago(pg_temp.id('pago'), pg_temp.id('cargo'), 3500, gen_random_uuid());
select is(pg_temp.libre(), 6500, 'queda saldo a favor');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 6501, pg_temp.id('caja'), pg_temp.hoy(), 'x', gen_random_uuid())$$,
  'P0001', 'De este pago solo quedan $65.00 sin aplicar. Corrige antes la aplicación si hace falta.', 'no se devuelve lo aplicado');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 100, pg_temp.id('caja'), pg_temp.hoy() - 1, 'x', gen_random_uuid())$$,
  'P0001', 'La devolución no puede ser anterior al pago.', 'ni antes del pago');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 100, pg_temp.id('caja'), pg_temp.hoy() + 1, 'x', gen_random_uuid())$$, 'P0001', null, 'ni con fecha futura');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), -100, pg_temp.id('caja'), pg_temp.hoy(), 'x', gen_random_uuid())$$, 'P0001', null, 'ni negativo');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 100, pg_temp.id('caja'), pg_temp.hoy(), '', gen_random_uuid())$$, 'P0001', null, 'ni sin motivo');
select pg_temp.guardar('dev', public.admin_devolver_saldo(pg_temp.id('pago'), 4000, pg_temp.id('caja'), pg_temp.hoy(), 'Pidió su saldo', pg_temp.clave(2)));
select is(public.admin_devolver_saldo(pg_temp.id('pago'), 4000, pg_temp.id('caja'), pg_temp.hoy(), 'Pidió su saldo', pg_temp.clave(2)), pg_temp.id('dev'), 'el reintento devuelve la misma devolución');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 3000, pg_temp.id('caja'), pg_temp.hoy(), 'Pidió su saldo', pg_temp.clave(2))$$,
  'P0001', null, 'la misma clave con otro importe se rechaza');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 4000, pg_temp.id('banco'), pg_temp.hoy(), 'Pidió su saldo', pg_temp.clave(2))$$,
  'P0001', null, 'y con otra cuenta también');
select is((select count(*)::int from public.devoluciones where pago_id = pg_temp.id('pago')), 1, 'una sola devolución');
select results_eq($$select tipo, importe_centavos, cuenta_id from public.movimientos_financieros where id = (select movimiento_id from public.devoluciones where id = pg_temp.id('dev'))$$,
  $$values ('gasto'::text, -4000, pg_temp.id('caja'))$$, 'sale de la caja una vez');
select is(pg_temp.libre(), 2500, 'baja el saldo a favor');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 2501, pg_temp.id('caja'), pg_temp.hoy(), 'x', gen_random_uuid())$$, 'P0001', null, 'el tope descuenta lo ya devuelto');
select pg_temp.guardar('cargo2', public.admin_cargo_manual(pg_temp.id('fam'), pg_temp.id('eq'), 'Uniforme', 9000, pg_temp.hoy() + 5, 'Pedido', gen_random_uuid()));
select is(pg_temp.pendiente('cargo2'), 6500, 'al emitir, el saldo a favor que se aplica no incluye lo devuelto');
select throws_ok($$select public.admin_aplicar_pago(pg_temp.id('pago'), pg_temp.id('cargo2'), 1, gen_random_uuid())$$,
  'P0001', 'El pago ya está aplicado por completo.', 'ni se puede aplicar lo devuelto');
select throws_ok($$select public.admin_anular_pago(pg_temp.id('pago'), 'x', gen_random_uuid())$$, 'P0001', null, 'un pago con devolución vigente no se anula');
select is(pg_temp.delta('devoluciones'), 4000::bigint, 'el reporte suma la devolución');
select is(pg_temp.delta('saldo_cuentas'), 6000::bigint, 'la caja tiene lo cobrado menos lo devuelto');
select ok(pg_temp.cuadra(), 'cuadra con la devolución');

-- ─── Anulación de la devolución ────────────────────────────────────────────
select throws_ok($$select public.admin_anular_devolucion(pg_temp.id('dev'), '', gen_random_uuid())$$, 'P0001', null, 'anular exige motivo');
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select throws_ok($$select public.admin_anular_devolucion(pg_temp.id('dev'), 'x', gen_random_uuid())$$, '42501', null, 'lo comercial no anula devoluciones del equipo');
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select lives_ok($$select public.admin_anular_devolucion(pg_temp.id('dev'), 'No se entregó el dinero', pg_temp.clave(3))$$, 'se anula');
select lives_ok($$select public.admin_anular_devolucion(pg_temp.id('dev'), 'No se entregó el dinero', pg_temp.clave(3))$$, 'el reintento no hace nada');
select throws_ok($$select public.admin_anular_devolucion(pg_temp.id('dev'), 'Otra vez', gen_random_uuid())$$, 'P0001', 'La devolución ya está anulada.', 'no se anula dos veces');
select is((select count(*)::int from public.movimientos_financieros where revierte_id = (select movimiento_id from public.devoluciones where id = pg_temp.id('dev'))), 1,
  'una sola reversión en caja');
select results_eq($$select anulada_en is not null, motivo_anulacion, importe_centavos from public.devoluciones where id = pg_temp.id('dev')$$,
  $$values (true, 'No se entregó el dinero'::text, 4000)$$, 'queda en el historial');
select is(pg_temp.libre(), 4000, 'lo devuelto vuelve a quedar a favor');
select is(pg_temp.delta('devoluciones'), 0::bigint, 'el reporte ya no la suma');
select is(pg_temp.delta('saldo_cuentas'), 10000::bigint, 'y la caja recupera el dinero');
select ok(pg_temp.cuadra(), 'cuadra tras anular');

-- ─── Anular la nota devuelve la deuda ──────────────────────────────────────
select lives_ok($$select public.admin_anular_pago(pg_temp.id('nota'), 'Se dio por error', gen_random_uuid())$$, 'la nota se anula como un pago');
select is(pg_temp.pendiente('cargo'), 1500, 'la deuda vuelve');
select is(pg_temp.delta('notas_credito'), 0::bigint, 'y sale del reporte');
select ok(pg_temp.cuadra(), 'cuadra al final');
select is((select count(*)::int from public.registro_cambios where entidad_id in (pg_temp.id('nota'), pg_temp.id('pago'))
  and accion in ('nota_credito', 'devolver_saldo', 'anular_devolucion')), 3, 'nota, devolución y anulación quedan en el registro');

-- ─── La familia consulta, no opera ─────────────────────────────────────────
reset role;
select ok(not has_function_privilege('anon', f, 'execute'), 'una visita no llama ' || f) from unnest(array[
  'public.admin_nota_credito(uuid, integer, text, uuid)', 'public.admin_devolver_saldo(uuid, integer, uuid, date, text, uuid)',
  'public.admin_anular_devolucion(uuid, text, uuid)']) f;
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_nota_credito(pg_temp.id('cargo'), 100, 'x', gen_random_uuid())$$, '42501', null, 'una familia no se da notas');
select throws_ok($$select public.admin_devolver_saldo(pg_temp.id('pago'), 100, pg_temp.id('caja'), pg_temp.hoy(), 'x', gen_random_uuid())$$, '42501', null, 'ni se devuelve dinero');
select throws_ok($$select public.admin_anular_devolucion(pg_temp.id('dev'), 'x', gen_random_uuid())$$, '42501', null, 'ni anula devoluciones');
select is((select count(*)::int from public.devoluciones), 0, 'ni ve las de otra familia');
reset role;

select * from finish();
rollback;
