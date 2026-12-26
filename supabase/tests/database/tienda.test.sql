-- T023 (D033): tienda con cargo automático y pago por transferencia. Saldo
-- nulo, parcial y total; transferencia restante; repetición; precio cambiado;
-- última unidad; vencimiento; cancelación; transferencia tardía; anulación por
-- error; reporte sin doble ingreso y permisos. Datos ficticios; todo se
-- deshace al final.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(73);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
grant execute on function pg_temp.como(text) to authenticated, anon;

-- Familia de la tienda con su representante; Andrade es la familia ajena.
insert into auth.users (id, aud, role, email) values ('97100000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'tienda.prueba@ejemplo.test');
insert into public.familias (id, nombre) values ('97100000-0000-4000-8000-0000000000f1', 'Familia Tienda');
insert into public.familia_miembros (familia_id, user_id) values ('97100000-0000-4000-8000-0000000000f1', '97100000-0000-4000-8000-0000000000c1');
insert into public.cuentas_financieras (id, nombre, tipo, area_id) values ('97100000-0000-4000-8000-0000000000d1', 'Banco tienda', 'banco', '0a000000-0000-4000-8000-000000000002');

-- Atajos.
create function pg_temp.lineas(variadic p text[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('variante', split_part(x, ':', 1), 'cantidad', split_part(x, ':', 2)::int)) from unnest(p) x
$$;
create function pg_temp.resumen(p_pedido uuid) returns public.pedidos_resumen language sql as $$
  select * from public.pedidos_resumen where id = p_pedido
$$;
create function pg_temp.disponible(p_variante uuid) returns integer language sql as $$
  select v.existencias - privado.reservado(v.id) from public.variantes v where v.id = p_variante
$$;
create function pg_temp.saldo() returns integer language sql as $$ select privado.saldo_libre('97100000-0000-4000-8000-0000000000f1', '0a000000-0000-4000-8000-000000000002') $$;
grant execute on function pg_temp.lineas(text[]), pg_temp.resumen(uuid), pg_temp.disponible(uuid), pg_temp.saldo() to authenticated;

select set_config('t.hoy', privado.hoy()::text, false);
-- ─── Catálogo ──────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select set_config('t.producto', public.admin_guardar_producto(null, 'Camiseta oficial', 'Camiseta de juego, roja.')::text, true);
select set_config('t.m', public.admin_guardar_variante(null, current_setting('t.producto')::uuid, 'Talla M', 2500, 3)::text, true);
select set_config('t.s', public.admin_guardar_variante(null, current_setting('t.producto')::uuid, 'Talla S', 1000, 10)::text, true);
select set_config('t.gorra', public.admin_guardar_producto(null, 'Gorra', null)::text, true);
select set_config('t.g', public.admin_guardar_variante(null, current_setting('t.gorra')::uuid, 'Única', 1200, 1)::text, true);
select throws_ok(format($$select public.admin_guardar_variante(null, %L, 'Talla M', 100, 1)$$, current_setting('t.producto')),
  'P0001', 'El producto ya tiene esa variante, o el SKU está en uso.', 'variante repetida');
select is((select count(*)::int from public.inventario_movimientos where variante_id = current_setting('t.m')::uuid and tipo = 'alta'), 1, 'el alta queda en inventario');

-- ─── Permisos ──────────────────────────────────────────────────────────────
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select throws_ok($$select public.admin_guardar_producto(null, 'X', null)$$, '42501', null, 'la familia no administra el catálogo');
select is((select count(*)::int from public.productos where id in (current_setting('t.producto')::uuid, current_setting('t.gorra')::uuid)), 2, 'la familia ve el catálogo');
select is((select count(*)::int from public.inventario_movimientos), 0, 'la familia no ve el inventario');
select throws_ok(format($$select public.familia_confirmar_pedido('a0000000-0000-4000-8000-0000000000f1', pg_temp.lineas(%L), 1000, gen_random_uuid())$$,
  current_setting('t.s') || ':1'), '42501', 'Esa cuenta familiar no es tuya.', 'no compra a nombre de una cuenta ajena');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.productos), 0, 'un entrenador no ve la tienda');
select throws_ok(format($$select public.familia_vista_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(%L))$$,
  current_setting('t.s') || ':1'), '42501', null, 'un entrenador no compra');
reset role;
set local role anon;
select throws_ok($$select * from public.productos$$, '42501', null, 'un visitante no ve el catálogo');
select throws_ok($$select public.familia_confirmar_pedido(null, '[]', 0, gen_random_uuid())$$, '42501', null, 'un visitante no compra');
reset role;

-- ─── 1. Saldo nulo ─────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select is((public.familia_vista_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(current_setting('t.m') || ':1', current_setting('t.s') || ':2')))
  - 'lineas' - 'dias_reserva',
  '{"total_centavos": 4500, "saldo_a_favor_centavos": 0, "a_aplicar_centavos": 0, "pendiente_centavos": 4500}'::jsonb, 'vista previa sin saldo');
select set_config('t.p1', (public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1',
  pg_temp.lineas(current_setting('t.m') || ':1', current_setting('t.s') || ':2'), 4500, '97100000-0000-4000-8000-000000000101') ->> 'pedido_id'), true);
select is((pg_temp.resumen(current_setting('t.p1')::uuid)).pago, 'pendiente', 'sin saldo, todo queda por transferir');
select is((pg_temp.resumen(current_setting('t.p1')::uuid)).pendiente_centavos, 4500, 'pendiente por el total');
select is(pg_temp.disponible(current_setting('t.m')::uuid), 2, 'reserva una unidad sin tocar las existencias');
select is((select existencias from public.variantes where id = current_setting('t.m')::uuid), 3, 'existencias físicas intactas');
select is((public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1',
  pg_temp.lineas(current_setting('t.m') || ':1', current_setting('t.s') || ':2'), 4500, '97100000-0000-4000-8000-000000000101') ->> 'repetido')::boolean, true,
  'repetir la confirmación devuelve el mismo pedido');
select is((select count(*)::int from public.cargos where pedido_id = current_setting('t.p1')::uuid), 1, 'un solo cargo por pedido');
select is((select count(*)::int from public.pedidos where familia_id = '97100000-0000-4000-8000-0000000000f1'), 1, 'un solo pedido');
select results_eq(format($$select origen, familia_id, alumno_id, importe_centavos from public.cargos where pedido_id = %L$$, current_setting('t.p1')),
  $$values ('tienda'::text, '97100000-0000-4000-8000-0000000000f1'::uuid, null::uuid, 4500)$$, 'cargo de tienda de la familia, sin alumno');
select results_eq(format($$select producto_nombre, variante_nombre, precio_centavos, cantidad from public.pedido_lineas where pedido_id = %L order by precio_centavos$$, current_setting('t.p1')),
  $$values ('Camiseta oficial'::text, 'Talla S'::text, 1000, 2), ('Camiseta oficial', 'Talla M', 2500, 1)$$, 'copia de producto, variante, precio y cantidad');

-- El precio cambia: el pedido confirmado conserva su copia y la vista vieja no confirma.
reset role;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select public.admin_guardar_variante(current_setting('t.s')::uuid, null, 'Talla S', 1100, null);
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select throws_ok(format($$select public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(%L), 1000, gen_random_uuid())$$,
  current_setting('t.s') || ':1'), 'P0001', 'El precio cambió desde que revisaste el pedido. Revísalo de nuevo.', 'precio cambiado');
select is((select total_centavos from public.pedidos where id = current_setting('t.p1')::uuid), 4500, 'el pedido conserva su total');

-- ─── 2. Transferencia del resto ────────────────────────────────────────────
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select set_config('t.pago1', public.admin_registrar_pago('97100000-0000-4000-8000-0000000000f1', 4500, current_setting('t.hoy')::date, 'transferencia', 'TIENDA-1', gen_random_uuid())::text, true);
select public.admin_registrar_pago_en_cuenta(current_setting('t.pago1')::uuid, '97100000-0000-4000-8000-0000000000d1', current_setting('t.hoy')::date, gen_random_uuid());
select throws_ok(format($$select public.admin_entregar_pedido(%L, gen_random_uuid())$$, current_setting('t.p1')),
  'P0001', 'El pedido no está pagado por completo.', 'no se entrega sin pago');
select public.admin_aplicar_pago(current_setting('t.pago1')::uuid, (pg_temp.resumen(current_setting('t.p1')::uuid)).cargo_id, 4500, gen_random_uuid());
select is((pg_temp.resumen(current_setting('t.p1')::uuid)).pago, 'pagado', 'la transferencia aplicada lo deja pagado');
select set_config('t.entrega', gen_random_uuid()::text, true);
select is(public.admin_entregar_pedido(current_setting('t.p1')::uuid, current_setting('t.entrega')::uuid) ->> 'estado', 'entregado', 'se entrega en oficina');
select is((public.admin_entregar_pedido(current_setting('t.p1')::uuid, current_setting('t.entrega')::uuid) ->> 'repetido')::boolean, true, 'repetir la entrega no descuenta dos veces');
select is((select existencias from public.variantes where id = current_setting('t.m')::uuid), 2, 'la entrega descuenta las existencias');
select is(pg_temp.disponible(current_setting('t.m')::uuid), 2, 'lo disponible no cambia al entregar');
select is((select count(*)::int from public.inventario_movimientos where pedido_id = current_setting('t.p1')::uuid), 4, 'reserva y entrega en el inventario');

-- ─── 3. Saldo parcial ──────────────────────────────────────────────────────
select set_config('t.pago2', public.admin_registrar_pago('97100000-0000-4000-8000-0000000000f1', 1500, current_setting('t.hoy')::date, 'efectivo', null, gen_random_uuid())::text, true);
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select is((public.familia_vista_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(current_setting('t.m') || ':1')) ->> 'a_aplicar_centavos')::int, 1500,
  'la vista previa anuncia el saldo que se aplicará');
select set_config('t.p2', (public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(current_setting('t.m') || ':1'), 2500, gen_random_uuid()) ->> 'pedido_id'), true);
select is((pg_temp.resumen(current_setting('t.p2')::uuid)).pago, 'parcial', 'el saldo cubre parte');
select is((pg_temp.resumen(current_setting('t.p2')::uuid)).pendiente_centavos, 1000, 'solo el resto queda por transferir');
select is(pg_temp.saldo(), 0, 'el saldo se consumió');
select is((select origen from public.aplicaciones_pago where cargo_id = (pg_temp.resumen(current_setting('t.p2')::uuid)).cargo_id), 'automatica', 'aplicado con el motor de T021');

-- Cancelación por la familia: el crédito vuelve y la reserva se libera una vez.
select set_config('t.cancelar', gen_random_uuid()::text, true);
select is(public.familia_cancelar_pedido(current_setting('t.p2')::uuid, current_setting('t.cancelar')::uuid) ->> 'estado', 'cancelado', 'la familia cancela antes de la entrega');
select is((public.familia_cancelar_pedido(current_setting('t.p2')::uuid, current_setting('t.cancelar')::uuid) ->> 'repetido')::boolean, true, 'repetir la cancelación no hace nada más');
select throws_ok(format($$select public.familia_cancelar_pedido(%L, gen_random_uuid())$$, current_setting('t.p2')), 'P0001', 'El pedido ya está cancelado.', 'no se cancela dos veces');
select is(pg_temp.saldo(), 1500, 'el crédito vuelve a quedar a favor');
select is((pg_temp.resumen(current_setting('t.p2')::uuid)).pago, 'anulado', 'el cargo queda anulado');
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.inventario_movimientos where pedido_id = current_setting('t.p2')::uuid and tipo = 'liberacion'), 1, 'la reserva se libera una vez');
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select is(pg_temp.disponible(current_setting('t.m')::uuid), 2, 'la unidad vuelve a estar disponible');
select is((select origen from public.aplicaciones_pago where cargo_id = (pg_temp.resumen(current_setting('t.p2')::uuid)).cargo_id and importe_centavos < 0), 'cancelacion',
  'la compensación conserva su origen');

-- ─── 4. Saldo total y anulación por error ──────────────────────────────────
select set_config('t.p3', (public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(current_setting('t.s') || ':1'), 1100, gen_random_uuid()) ->> 'pedido_id'), true);
select is((pg_temp.resumen(current_setting('t.p3')::uuid)).pago, 'pagado', 'el saldo cubre todo y el pedido queda pagado');
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select public.admin_anular_pago(current_setting('t.pago2')::uuid, 'El efectivo no llegó a caja', gen_random_uuid());
select is((pg_temp.resumen(current_setting('t.p3')::uuid)).pago, 'pendiente', 'anular el pago reabre el cargo del pedido');
select is((pg_temp.resumen(current_setting('t.p3')::uuid)).revision, 'El pago que lo cubría se anuló: confirma la transferencia antes de entregar.', 'queda para revisión');
select ok((pg_temp.resumen(current_setting('t.p3')::uuid)).reserva_vigente, 'la reserva de un pedido que se pagó a tiempo no vence');
-- El pedido entregado cuyo pago se anula queda señalado.
select public.admin_anular_pago(current_setting('t.pago1')::uuid, 'Transferencia de otra familia', gen_random_uuid());
select is((pg_temp.resumen(current_setting('t.p1')::uuid)).revision, 'Se entregó y el pago ya no lo cubre: revisa el pago anulado.', 'entrega previa señalada');
select is((pg_temp.resumen(current_setting('t.p1')::uuid)).estado, 'entregado', 'la entrega conserva su trazabilidad');

-- ─── 5. Vencimiento y transferencia tardía ─────────────────────────────────
select set_config('t.p4', (public.admin_cancelar_pedido(current_setting('t.p3')::uuid, 'Se repone por otro pedido', gen_random_uuid()) ->> 'pedido_id'), true);
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select set_config('t.p5', (public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(current_setting('t.g') || ':1'), 1200, gen_random_uuid()) ->> 'pedido_id'), true);
select throws_ok(format($$select public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1', pg_temp.lineas(%L), 1200, gen_random_uuid())$$, current_setting('t.g') || ':1'),
  'P0001', 'No quedan suficientes unidades de Gorra (Única).', 'la última unidad no se vende dos veces');
reset role;
update public.pedidos set reserva_vence_en = now() - interval '1 minute' where id = current_setting('t.p5')::uuid;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select is(pg_temp.disponible(current_setting('t.g')::uuid), 1, 'una reserva vencida no compromete la unidad');
select set_config('t.tardio', public.admin_registrar_pago('97100000-0000-4000-8000-0000000000f1', 1200, current_setting('t.hoy')::date, 'transferencia', 'TARDIA', gen_random_uuid())::text, true);
select throws_ok(format($$select public.admin_aplicar_pago(%L, %L, 1200, gen_random_uuid())$$, current_setting('t.tardio'), (pg_temp.resumen(current_setting('t.p5')::uuid)).cargo_id),
  'P0001', format('La reserva del pedido %s venció: el pago queda como saldo a favor y el pedido pasa a revisión.', (pg_temp.resumen(current_setting('t.p5')::uuid)).numero_texto),
  'una transferencia tardía no se aplica a una reserva vencida');
select is(public.admin_vencer_reservas(), 1, 'se libera la reserva vencida');
select is(public.admin_vencer_reservas(), 0, 'y solo una vez');
select is((pg_temp.resumen(current_setting('t.p5')::uuid)).estado, 'cancelado', 'el pedido vencido queda cancelado');
select is((select count(*)::int from public.inventario_movimientos where pedido_id = current_setting('t.p5')::uuid and tipo = 'liberacion'), 1, 'una sola liberación');
reset role;
update public.pagos set revisado_en = now() + interval '1 second' where id = current_setting('t.tardio')::uuid;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select alike((pg_temp.resumen(current_setting('t.p5')::uuid)).revision, 'Llegó una transferencia después de liberar la reserva%', 'la transferencia tardía pasa a revisión');
select is(pg_temp.saldo(), 1200, 'y queda como saldo a favor');
select is((pg_temp.resumen(current_setting('t.p2')::uuid)).revision, null, 'un pedido que la familia canceló no se marca por la transferencia');

-- ─── 6. Reporte, caja y alcance ────────────────────────────────────────────
select is((select count(*)::int from jsonb_array_elements(public.admin_reporte_financiero(current_setting('t.hoy')::date) -> 'cargos') c
  where c ->> 'origen' = 'tienda' and c ->> 'familias' = 'Familia Tienda'), 1, 'el reporte identifica el cargo de tienda vigente');
select is((select count(*)::int from public.movimientos_financieros m join public.pagos p on p.id = m.pago_id
  where p.familia_id = '97100000-0000-4000-8000-0000000000f1' and m.revierte_id is null), 1,
  'usar crédito no registra ingresos: solo el de la transferencia en banco');
select is((select pendiente_alumnos from public.saldos_familias() where familia_id = '97100000-0000-4000-8000-0000000000f1'), 4500::bigint,
  'la deuda de la familia incluye el pedido entregado sin pago');
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.pedidos_resumen where familia_id = '97100000-0000-4000-8000-0000000000f1'), 0, 'otra familia no ve los pedidos');
select is((select count(*)::int from public.cargos where familia_id = '97100000-0000-4000-8000-0000000000f1'), 0, 'ni sus cargos de tienda');
select throws_ok(format($$select public.familia_cancelar_pedido(%L, gen_random_uuid())$$, current_setting('t.p1')), '42501', null, 'ni los cancela');
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select is((select count(*)::int from public.pedidos_resumen), 4, 'la familia ve sus cuatro pedidos');
select is((select count(distinct r.cargo_id)::int from public.pedidos_resumen r join public.cargos c on c.id = r.cargo_id and c.pedido_id = r.id), 4, 'cada pedido conserva su propio cargo aun si se cancela o entrega');
select is((select pendiente from public.saldo_cargos()), 4500::bigint, 'y su deuda de tienda');
select throws_ok($$select public.servicio_vencer_reservas()$$, '42501', null, 'una familia no ejecuta el vencimiento del programador');

-- El programador (service_role) libera vencidas con su actor propio: un
-- pedido que el saldo cubre solo en parte vence y devuelve lo aplicado.
select pg_temp.como('d0000000-0000-4000-8000-000000000002');
select set_config('t.cara', public.admin_guardar_variante(null, current_setting('t.gorra')::uuid, 'Edición especial', 5000, 1)::text, true);
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select set_config('t.p6', (public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1',
  pg_temp.lineas(current_setting('t.cara') || ':1'), 5000, gen_random_uuid()) ->> 'pedido_id'), true);
select is(pg_temp.saldo(), 0, 'el pedido nuevo usa los 12 dólares a favor');
reset role;
update public.pedidos set reserva_vence_en = now() - interval '1 minute' where id = current_setting('t.p6')::uuid;
set local role service_role;
select is(public.servicio_vencer_reservas(), 1, 'el programador libera la reserva vencida');
reset role;
select is((select estado::text || '/' || cancelado_por::text from public.pedidos where id = current_setting('t.p6')::uuid),
  'cancelado/' || privado.actor_programador()::text, 'con el actor del programador');
select is(privado.saldo_libre('97100000-0000-4000-8000-0000000000f1', '0a000000-0000-4000-8000-000000000002'), 1200, 'y el saldo vuelve a la familia');
-- Aplicar la transferencia tardía a otro cargo quita el aviso de revisión.
set local role authenticated;
select pg_temp.como('97100000-0000-4000-8000-0000000000c1');
select set_config('t.p7', (public.familia_confirmar_pedido('97100000-0000-4000-8000-0000000000f1',
  pg_temp.lineas(current_setting('t.cara') || ':1'), 5000, gen_random_uuid()) ->> 'pedido_id'), true);
select is((pg_temp.resumen(current_setting('t.p5')::uuid)).revision, null, 'al usarse el saldo tardío, el pedido vencido deja de pedir revisión');
reset role;

select * from finish();
rollback;
