-- Voucher del taller por roles: solicitud, diagnóstico, presupuesto,
-- aprobación, cambios, cancelación y entrega. Datos ficticios; todo se deshace.
begin;
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(97);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', case p
    when 'taller' then 'd0000000-0000-4000-8000-000000000002'
    when 'equipo' then 'd0000000-0000-4000-8000-000000000001'
    when 'familia' then 'a0000000-0000-4000-8000-000000000001'
    when 'ajena' then 'b0000000-0000-4000-8000-000000000001'
    when 'cotiza' then 'e6000000-0000-4000-8000-000000000001'
    when 'diagnostica' then 'e6000000-0000-4000-8000-000000000002'
    when 'entrenador' then 'e1000000-0000-4000-8000-000000000001' end)::text, true);
  select null::void;
$$;
create temp table ids (k text primary key, v uuid);
grant select, insert, update on ids to authenticated;
create function pg_temp.id(p text) returns uuid language sql stable as $$
  select case p when 'fam' then 'a0000000-0000-4000-8000-0000000000f1'::uuid
    when 'm1' then 'e5000000-0000-4000-8000-000000000001'::uuid
    when 'm2' then 'e5000000-0000-4000-8000-000000000002'::uuid
    when 'area' then '0a000000-0000-4000-8000-000000000002'::uuid
    else (select v from ids where k = p) end
$$;
create function pg_temp.guardar(p text, x uuid) returns uuid language sql as $$
  insert into ids values (p, x) on conflict (k) do update set v = excluded.v returning v $$;
create function pg_temp.clave(n int) returns uuid language sql immutable as $$ select ('96300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.hoy() returns date language sql stable security definer as $$ select privado.hoy() $$;
-- Estado real, sin pasar por RLS.
create function pg_temp.v(p text) returns public.vouchers language sql volatile security definer as $$ select * from public.vouchers where id = pg_temp.id(p) $$;
create function pg_temp.existencias() returns integer language sql volatile security definer as $$ select existencias from public.variantes where id = pg_temp.id('variante') $$;
create function pg_temp.vigentes(p text) returns integer language sql volatile security definer as $$
  select count(*)::int from public.cargos where voucher_id = pg_temp.id(p) and anulado_en is null $$;
create function pg_temp.aplicado(p text) returns integer language sql volatile security definer as $$
  select privado.aplicado_a_cargo((pg_temp.v(p)).cargo_id) $$;
create function pg_temp.libre() returns integer language sql volatile security definer as $$ select privado.saldo_libre(pg_temp.id('fam'), pg_temp.id('area')) $$;
create function pg_temp.presupuesto(p text) returns uuid language sql volatile security definer as $$
  select id from public.voucher_presupuestos where voucher_id = pg_temp.id(p) order by numero desc limit 1 $$;
create function pg_temp.lineas(p_mano int, p_piezas int, p_precio int default 5000) returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object('tipo', 'mano_obra', 'descripcion', 'Mano de obra', 'cantidad', 1, 'precio_centavos', p_mano))
    || case when p_piezas > 0 then jsonb_build_array(jsonb_build_object('tipo', 'refaccion', 'descripcion', 'Cadena', 'variante_id', pg_temp.id('variante'),
         'cantidad', p_piezas, 'precio_centavos', p_precio)) else '[]'::jsonb end
$$;
create function pg_temp.cotizar(p text, p_lineas jsonb, p_enviar boolean default true) returns uuid language sql volatile as $$
  select public.taller_guardar_presupuesto(pg_temp.id(p), (pg_temp.v(p)).version, 'Cadena estirada', p_lineas, null, p_enviar, gen_random_uuid()) $$;
create function pg_temp.pasar(p text, p_estado text, p_mensaje text default null) returns void language sql volatile as $$
  select public.taller_cambiar_estado(pg_temp.id(p), (pg_temp.v(p)).version, p_estado, p_mensaje) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.como('taller');
select pg_temp.guardar('producto', public.admin_guardar_producto(null, 'Cadena taller', null));
select pg_temp.guardar('variante', public.admin_guardar_variante(null, pg_temp.id('producto'), '12v', 5000, 5));

-- ─── Solicitud ─────────────────────────────────────────────────────────────
select pg_temp.como('familia');
select pg_temp.guardar('bici', public.guardar_bicicleta(pg_temp.clave(1), pg_temp.id('fam'), null, '{"marca":"Trek","modelo":"Marlin"}'));
select pg_temp.guardar('v1', public.familia_solicitar_voucher(pg_temp.id('fam'), null, pg_temp.id('bici'), 'Cambiar cadena', 'Se sale', pg_temp.hoy() + 7, pg_temp.clave(2)));
select is(public.familia_solicitar_voucher(pg_temp.id('fam'), null, pg_temp.id('bici'), 'Cambiar cadena', 'Se sale', pg_temp.hoy() + 7, pg_temp.clave(2)), pg_temp.id('v1'), 'reintentar no duplica la solicitud');
select is((pg_temp.v('v1')).estado, 'solicitado', 'nace solicitado');
select throws_ok($$select public.familia_solicitar_voucher('b0000000-0000-4000-8000-0000000000f1', null, null, 'x', 'y', null, gen_random_uuid())$$, '42501', null, 'no solicita a nombre de otra cuenta');
select throws_ok($$select public.admin_crear_voucher(pg_temp.id('fam'), null, null, 'mecanico', 'x', 'y', null, gen_random_uuid())$$, '42501', null, 'la familia no usa el alta del taller');

-- ─── Mecánico sin asignación ───────────────────────────────────────────────
select pg_temp.como('cotiza');
select is((public.vouchers_visibles() ->> 'total')::int, 0, 'un mecánico no asignado no lo lista');
select is(public.voucher_detalle(pg_temp.id('v1')), null, 'ni abre el detalle');
select is((select count(*)::int from public.vouchers), 0, 'ni lo lee directo');
select throws_ok($$select pg_temp.pasar('v1', 'en_revision')$$, '42501', 'Este trabajo no está asignado a tu cuenta.', 'ni cambia su estado');
select throws_ok($$select public.taller_registrar_avance(pg_temp.id('v1'), 'x', true)$$, '42501', null, 'ni anota avances');
select throws_ok($$select pg_temp.cotizar('v1', pg_temp.lineas(1000, 0), false)$$, '42501', null, 'ni diagnostica');
select throws_ok($$select public.admin_asignar_mecanico(pg_temp.id('v1'), 1, pg_temp.id('m1'), null)$$, '42501', null, 'ni se lo asigna');
select pg_temp.como('equipo');
select is((select count(*)::int from public.vouchers), 0, 'la administración del equipo no ve el taller');
select throws_ok($$select public.admin_asignar_mecanico(pg_temp.id('v1'), (pg_temp.v('v1')).version, pg_temp.id('m1'), null)$$, '42501', null, 'ni asigna');

-- ─── Diagnóstico por quien no cotiza ───────────────────────────────────────
select pg_temp.como('taller');
select throws_ok($$select pg_temp.pasar('v1', 'en_proceso')$$, 'P0001', null, 'de solicitado no salta a en proceso');
select throws_ok($$select pg_temp.pasar('v1', 'listo')$$, 'P0001', null, 'ni a listo');
select throws_ok($$select pg_temp.pasar('v1', 'aprobado')$$, 'P0001', null, 'ni a aprobado sin presupuesto');
select throws_ok($$select pg_temp.pasar('v1', 'entregado')$$, 'P0001', null, 'ni a entregado');
select throws_ok($$select pg_temp.cotizar('v1', pg_temp.lineas(1000, 0))$$, 'P0001', 'Abre primero la revisión del voucher.', 'no se cotiza sin revisar');
select lives_ok($$select public.admin_asignar_mecanico(pg_temp.id('v1'), (pg_temp.v('v1')).version, pg_temp.id('m2'), pg_temp.hoy() + 5)$$, 'se asigna mecánico');
select pg_temp.como('diagnostica');
select is((public.vouchers_visibles() ->> 'total')::int, 1, 'el asignado lo ve');
select ok(not (public.vouchers_visibles() -> 'filas' -> 0) ?| array['total_centavos', 'pendiente_centavos', 'cargo_id'], 'la lista no le muestra dinero');
select lives_ok($$select pg_temp.pasar('v1', 'en_revision')$$, 'abre la revisión');
select lives_ok($$select pg_temp.cotizar('v1', pg_temp.lineas(30000, 2), false)$$, 'guarda el diagnóstico');
select throws_ok($$select pg_temp.cotizar('v1', pg_temp.lineas(30000, 2))$$, '42501', 'Tu cuenta puede diagnosticar, pero el presupuesto lo envía la administración del taller.', 'no envía presupuestos');
select lives_ok($$select public.taller_registrar_avance(pg_temp.id('v1'), 'Ojo: cliente difícil', false)$$, 'deja nota interna');
select lives_ok($$select public.taller_registrar_avance(pg_temp.id('v1'), 'Ya la revisamos', true)$$, 'y un avance visible');
select pg_temp.como('familia');
select is(jsonb_array_length(public.voucher_detalle(pg_temp.id('v1')) -> 'presupuestos'), 0, 'la familia no ve borradores');
select is((select count(*)::int from public.voucher_presupuestos), 0, 'tampoco leyendo la tabla');
select is((select count(*)::int from public.voucher_presupuesto_lineas), 0, 'ni sus líneas');
select ok((public.voucher_detalle(pg_temp.id('v1')) -> 'eventos')::text not like '%cliente difícil%'
  and (public.voucher_detalle(pg_temp.id('v1')) -> 'eventos')::text like '%Ya la revisamos%', 've el avance y no la nota interna');
select is((select count(*)::int from public.voucher_eventos where not visible_cliente), 0, 'las notas internas no salen ni por la tabla');
select throws_ok($$select public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), true, null, gen_random_uuid())$$, '42501', null, 'un borrador no se puede aprobar');

-- ─── Presupuesto ───────────────────────────────────────────────────────────
select pg_temp.como('taller');
select public.admin_asignar_mecanico(pg_temp.id('v1'), (pg_temp.v('v1')).version, pg_temp.id('m1'), pg_temp.hoy() + 5);
select pg_temp.como('diagnostica');
select is(public.voucher_detalle(pg_temp.id('v1')), null, 'al reasignar, el anterior deja de verlo');
select throws_ok($$select public.taller_registrar_avance(pg_temp.id('v1'), 'x', true)$$, '42501', null, 'y de tocarlo');
select pg_temp.como('cotiza');
select lives_ok($$select pg_temp.cotizar('v1', pg_temp.lineas(30000, 2))$$, 'el mecánico autorizado envía');
select is((pg_temp.v('v1')).estado, 'cotizado', 'queda cotizado');
select is(public.voucher_detalle(pg_temp.id('v1')) -> 'dinero', 'null'::jsonb, 'el detalle no le muestra la cuenta del cliente');
select is((select count(*)::int from public.cargos) + (select count(*)::int from public.pagos), 0, 'ni lee cargos o pagos');
select is(pg_temp.existencias(), 5, 'cotizar no descuenta inventario');

select pg_temp.como('ajena');
select is(public.voucher_detalle(pg_temp.id('v1')), null, 'otra familia no ve el voucher');
select is((select count(*)::int from public.vouchers) + (select count(*)::int from public.voucher_presupuestos) + (select count(*)::int from public.voucher_eventos) + (select count(*)::int from public.bicicletas), 0, 'ni sus datos en las tablas');
select throws_ok($$select public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), true, null, gen_random_uuid())$$, '42501', 'Ese presupuesto no es de tu cuenta.', 'ni lo responde');
select throws_ok($$select public.familia_cancelar_voucher(pg_temp.id('v1'), 'x', gen_random_uuid())$$, '42501', null, 'ni lo cancela');
select pg_temp.como('entrenador');
select is(public.voucher_detalle(pg_temp.id('v1')), null, 'un entrenador tampoco');

select pg_temp.como('taller');
select public.admin_asignar_mecanico(pg_temp.id('v1'), (pg_temp.v('v1')).version, pg_temp.id('m2'), null);
select pg_temp.como('diagnostica');
select throws_ok($$select pg_temp.cotizar('v1', pg_temp.lineas(1, 0), false)$$, '42501',
  'Hay un presupuesto enviado al cliente. Pide a la administración del taller que lo cambie.', 'quien no cotiza no retira con un borrador lo ya enviado');
select is((pg_temp.v('v1')).estado, 'cotizado', 'el presupuesto sigue enviado');
select pg_temp.como('taller');
select public.admin_asignar_mecanico(pg_temp.id('v1'), (pg_temp.v('v1')).version, pg_temp.id('m1'), null);

-- ─── Aprobación ────────────────────────────────────────────────────────────
select pg_temp.como('familia');
select is(public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), true, null, pg_temp.clave(3)) ->> 'estado', 'aprobado', 'la familia aprueba');
select is((public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), true, null, pg_temp.clave(3)) ->> 'repetido')::boolean, true, 'el doble toque no hace nada más');
select throws_ok($$select public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), true, null, gen_random_uuid())$$, 'P0001', null, 'ni con otra clave');
select is(pg_temp.vigentes('v1'), 1, 'un solo cargo');
select results_eq($$select importe_centavos, area_id, origen, vence_el from public.cargos where voucher_id = pg_temp.id('v1')$$,
  $$values (40000, pg_temp.id('area'), 'taller'::text, pg_temp.hoy() + 7)$$, 'por el total, en el área comercial y a 7 días');
select is(pg_temp.existencias(), 3, 'aprueba y aparta las refacciones');
select throws_ok($$select public.familia_cancelar_voucher(pg_temp.id('v1'), 'x', gen_random_uuid())$$, 'P0001', 'El trabajo ya está aprobado. Habla con el taller para cancelarlo.', 'aprobado ya no lo cancela la familia');

-- ─── Cambio de presupuesto con pago parcial ────────────────────────────────
select pg_temp.como('taller');
select pg_temp.guardar('pago', public.admin_registrar_pago(pg_temp.id('fam'), 10000, pg_temp.hoy(), 'efectivo', null, gen_random_uuid()));
select public.admin_aplicar_pago(pg_temp.id('pago'), (pg_temp.v('v1')).cargo_id, 10000, gen_random_uuid());
select pg_temp.guardar('cargo_viejo', (pg_temp.v('v1')).cargo_id);
select pg_temp.como('cotiza');
select lives_ok($$select pg_temp.pasar('v1', 'en_proceso')$$, 'empieza el trabajo');
select lives_ok($$select pg_temp.cotizar('v1', pg_temp.lineas(50000, 1))$$, 'propone un cambio');
select is(pg_temp.vigentes('v1'), 1, 'sin respuesta, el cargo no cambia');
select throws_ok($$select pg_temp.pasar('v1', 'listo')$$, 'P0001', 'Hay un cambio de presupuesto esperando respuesta del cliente.', 'no se marca listo con un cambio pendiente');
select pg_temp.como('familia');
select is((public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), true, null, pg_temp.clave(4)) ->> 'liberado_centavos')::int, 10000, 'al aprobar se libera lo pagado');
select isnt((pg_temp.v('v1')).cargo_id, pg_temp.id('cargo_viejo'), 'hay un cargo nuevo');
select ok((select anulado_en is not null from public.cargos where id = pg_temp.id('cargo_viejo')), 'el anterior queda anulado');
select is(pg_temp.vigentes('v1'), 1, 'un solo cargo vigente');
select is((select importe_centavos from public.cargos where id = (pg_temp.v('v1')).cargo_id), 55000, 'por el nuevo total');
select is(pg_temp.aplicado('v1'), 10000, 'con lo pagado reaplicado');
select is(pg_temp.libre(), 0, 'sin saldo suelto');
select is((select sum(importe_centavos)::int from public.aplicaciones_pago where pago_id = pg_temp.id('pago')), 10000, 'el pago se aplica exactamente una vez');
select is((select sum(importe_centavos)::int from public.aplicaciones_pago where cargo_id = pg_temp.id('cargo_viejo')), 0, 'nada queda en el cargo anulado');
select is(pg_temp.existencias(), 4, 'el inventario refleja la nueva cantidad');

-- Mismo total: el cargo no cambia.
select pg_temp.guardar('cargo_viejo', (pg_temp.v('v1')).cargo_id);
select pg_temp.como('cotiza');
select pg_temp.cotizar('v1', pg_temp.lineas(45000, 2));
select pg_temp.como('familia');
select public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), true, null, gen_random_uuid());
select is((pg_temp.v('v1')).cargo_id, pg_temp.id('cargo_viejo'), 'con el mismo total se conserva el cargo');
select is(pg_temp.vigentes('v1'), 1, 'sin cargos de más');
select is(pg_temp.existencias(), 3, 'y ajusta las piezas');

-- Cambio rechazado: nada se mueve.
select pg_temp.como('cotiza');
select pg_temp.cotizar('v1', pg_temp.lineas(90000, 3));
select pg_temp.como('familia');
select throws_ok($$select public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), false, '', gen_random_uuid())$$, 'P0001', null, 'rechazar pide motivo');
select lives_ok($$select public.familia_responder_presupuesto(pg_temp.presupuesto('v1'), false, 'Muy caro', gen_random_uuid())$$, 'rechaza el cambio');
select results_eq($$select (pg_temp.v('v1')).estado, (pg_temp.v('v1')).cargo_id, pg_temp.existencias()$$,
  $$values ('en_proceso'::text, pg_temp.id('cargo_viejo'), 3)$$, 'sigue igual que antes');

-- ─── Entrega ───────────────────────────────────────────────────────────────
select pg_temp.como('taller');
select throws_ok($$select public.admin_entregar_voucher(pg_temp.id('v1'), (pg_temp.v('v1')).version, 'Ana', 'x')$$, 'P0001', 'Marca el trabajo como listo antes de entregarlo.', 'solo se entrega listo');
select pg_temp.como('cotiza');
select lives_ok($$select pg_temp.pasar('v1', 'listo')$$, 'queda listo');
select throws_ok($$select pg_temp.pasar('v1', 'en_proceso')$$, 'P0001', 'Explica por qué el trabajo vuelve al taller.', 'regresar pide explicación');
select throws_ok($$select public.admin_entregar_voucher(pg_temp.id('v1'), (pg_temp.v('v1')).version, 'Ana', 'x')$$, '42501', null, 'un mecánico no entrega');
select pg_temp.como('taller');
select throws_ok($$select public.admin_entregar_voucher(pg_temp.id('v1'), (pg_temp.v('v1')).version, 'Ana', null)$$,
  'P0001', 'Falta por pagar $450.00. Para entregar con adeudo, escribe quién lo autoriza y por qué.', 'con adeudo exige motivo');
select throws_ok($$select public.admin_entregar_voucher(pg_temp.id('v1'), 1, 'Ana', 'x')$$, 'P0001', null, 'una versión vieja no entrega');
select lives_ok($$select public.admin_entregar_voucher(pg_temp.id('v1'), (pg_temp.v('v1')).version, 'Ana Andrade', 'Autoriza Ursu: paga el viernes')$$, 'entrega con adeudo autorizado');
select is((pg_temp.v('v1')).estado, 'entregado', 'queda entregado');
select throws_ok($$select public.admin_cancelar_voucher(pg_temp.id('v1'), 'x', gen_random_uuid())$$, 'P0001', 'El voucher ya está cerrado.', 'cerrado no se cancela');
select throws_ok($$select pg_temp.pasar('v1', 'en_proceso', 'x')$$, 'P0001', 'El voucher ya está cerrado.', 'ni se reabre');
select pg_temp.como('familia');
select ok((public.voucher_detalle(pg_temp.id('v1')) -> 'eventos')::text not like '%Autoriza Ursu%', 'la familia no ve la nota del adeudo');
select is((public.voucher_detalle(pg_temp.id('v1')) #>> '{dinero,pendiente_centavos}')::int, 45000, 'sí ve lo que le falta');

-- ─── Cancelación con pagos ─────────────────────────────────────────────────
select pg_temp.como('taller');
select pg_temp.guardar('v2', public.admin_crear_voucher(pg_temp.id('fam'), null, pg_temp.id('bici'), 'mecanico', 'Frenos', 'Rechinan', null, gen_random_uuid()));
select pg_temp.pasar('v2', 'en_revision');
select pg_temp.cotizar('v2', pg_temp.lineas(20000, 1));
select throws_ok($$select public.admin_responder_presupuesto(pg_temp.presupuesto('v2'), true, '  ', gen_random_uuid())$$, 'P0001', null, 'autorizar en mostrador pide constancia');
select lives_ok($$select public.admin_responder_presupuesto(pg_temp.presupuesto('v2'), true, 'Por teléfono', gen_random_uuid())$$, 'se autoriza en mostrador');
select is(pg_temp.existencias(), 2, 'aparta la pieza');
select pg_temp.guardar('pago2', public.admin_registrar_pago(pg_temp.id('fam'), 5000, pg_temp.hoy(), 'efectivo', null, gen_random_uuid()));
select public.admin_aplicar_pago(pg_temp.id('pago2'), (pg_temp.v('v2')).cargo_id, 5000, gen_random_uuid());
select pg_temp.guardar('cargo_viejo', (pg_temp.v('v2')).cargo_id);
select is((public.admin_cancelar_voucher(pg_temp.id('v2'), 'El cliente desistió', pg_temp.clave(5)) ->> 'liberado_centavos')::int, 5000, 'cancelar libera lo pagado');
select is((public.admin_cancelar_voucher(pg_temp.id('v2'), 'El cliente desistió', pg_temp.clave(5)) ->> 'repetido')::boolean, true, 'reintentar no repite');
select is(pg_temp.libre(), 5000, 'queda como saldo a favor');
select is(pg_temp.vigentes('v2'), 0, 'sin cargo vigente');
select is(pg_temp.existencias(), 3, 'la pieza vuelve al inventario una vez');
select is((select count(*)::int from public.inventario_movimientos where voucher_id = pg_temp.id('v2') and tipo = 'devolucion_taller'), 1, 'con su movimiento');

-- ─── Sin existencias ───────────────────────────────────────────────────────
select pg_temp.guardar('v3', public.admin_crear_voucher(pg_temp.id('fam'), null, null, 'mecanico', 'Transmisión', 'Completa', null, gen_random_uuid()));
select pg_temp.pasar('v3', 'en_revision');
select pg_temp.cotizar('v3', pg_temp.lineas(1000, 4));
select throws_ok($$select public.admin_responder_presupuesto(pg_temp.presupuesto('v3'), true, 'En mostrador', gen_random_uuid())$$,
  'P0001', 'No hay existencias suficientes de Cadena. Ajusta el inventario o el presupuesto.', 'no se aprueba sin piezas');
select results_eq($$select (pg_temp.v('v3')).estado, (pg_temp.v('v3')).cargo_id, pg_temp.existencias(), pg_temp.libre()$$,
  $$values ('cotizado'::text, null::uuid, 3, 5000)$$, 'sin dejar cargo, descuento ni consumo de saldo');
select pg_temp.como('familia');
select lives_ok($$select public.familia_cancelar_voucher(pg_temp.id('v3'), 'Ya no', gen_random_uuid())$$, 'sin aprobar, la familia sí cancela');
reset role;

select * from finish();
rollback;
