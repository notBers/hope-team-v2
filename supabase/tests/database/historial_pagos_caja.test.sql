-- T022 (primera entrega): historiales de Pagos y de Caja y bancos con más de
-- mil operaciones ficticias, fechas iguales, nombres largos y cambios de
-- estado. Comprueba filtros, orden, páginas sin huecos ni repetidos, totales
-- de la consulta completa y permisos. Todo se deshace al final.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(48);

create function pg_temp.como(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select null::void;
$$;
create function pg_temp.familia(p_n integer) returns uuid language sql immutable as $$
  select ('93100000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid
$$;
grant execute on function pg_temp.como(text), pg_temp.familia(integer) to authenticated, anon;

-- Ids de todas las páginas de una bandeja, en orden.
create function pg_temp.recorrer_pagos(p_estado text, p_tamano integer) returns uuid[] language plpgsql as $$
declare
  v_ids uuid[] := '{}';
  v_pagina jsonb;
  v_desde integer := 0;
begin
  loop
    v_pagina := public.admin_historial_pagos(p_estado, null, null, null, null, null, p_tamano, v_desde);
    exit when jsonb_array_length(v_pagina -> 'filas') = 0;
    v_ids := v_ids || array(select (f ->> 'id')::uuid from jsonb_array_elements(v_pagina -> 'filas') f);
    v_desde := v_desde + p_tamano;
  end loop;
  return v_ids;
end;
$$;
create function pg_temp.recorrer_movimientos(p_tamano integer) returns uuid[] language plpgsql as $$
declare
  v_ids uuid[] := '{}';
  v_pagina jsonb;
  v_desde integer := 0;
begin
  loop
    v_pagina := public.admin_historial_movimientos(null, null, null, null, null, null, p_tamano, v_desde);
    exit when jsonb_array_length(v_pagina -> 'filas') = 0;
    v_ids := v_ids || array(select (f ->> 'id')::uuid from jsonb_array_elements(v_pagina -> 'filas') f);
    v_desde := v_desde + p_tamano;
  end loop;
  return v_ids;
end;
$$;
grant execute on function pg_temp.recorrer_pagos(text, integer), pg_temp.recorrer_movimientos(integer) to authenticated;

-- ─── Datos ─────────────────────────────────────────────────────────────────
-- 210 familias; la 7 con un nombre largo con tildes. 1.200 pagos validados
-- con importes distintos, 30 fechas repetidas y medio alternado.
insert into public.familias (id, nombre)
select pg_temp.familia(n), case when n = 7 then 'Familia Muñoz Ñandú de los Ángeles y Peñaherrera Castellanos del Río' else 'Familia Historial ' || lpad(n::text, 3, '0') end
from generate_series(1, 210) n;

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_config('prueba.caja', public.admin_crear_cuenta_financiera('Caja historial T022', 'caja')::text, true);
select set_config('prueba.banco', public.admin_crear_cuenta_financiera('Banco historial T022', 'banco')::text, true);
select count(public.admin_registrar_pago(pg_temp.familia(n % 210 + 1), 1000 + n, date '2025-01-01' + (n % 30),
  case when n % 2 = 0 then 'transferencia' else 'efectivo' end, case when n % 2 = 0 then 'REF-T022-' || n end, gen_random_uuid()))
from generate_series(1, 1200) n;
-- 1.100 entran en caja o banco; 100 quedan por registrar.
select count(public.admin_registrar_pago_en_cuenta(p.id, case when p.medio = 'efectivo' then current_setting('prueba.caja') else current_setting('prueba.banco') end::uuid,
  p.fecha_pago, gen_random_uuid()))
from (select id, medio, fecha_pago from public.pagos where familia_id in (select pg_temp.familia(n) from generate_series(1, 210) n)
  order by recibo_numero limit 1100) p;
-- Veinte gastos el mismo día y cinco ingresos revertidos (vuelven a quedar por registrar).
select count(public.admin_registrar_movimiento(current_setting('prueba.caja')::uuid, 'gasto', '2025-01-15', 'Compra de balones ' || n, 'FAC-' || n, 500, gen_random_uuid()))
from generate_series(1, 20) n;
select count(public.admin_corregir_movimiento(m.id, 'Registrado en la cuenta equivocada', false, null, null, null, null, null, null, gen_random_uuid()))
from (select m.id from public.movimientos_financieros m join public.pagos p on p.id = m.pago_id
  where p.familia_id = pg_temp.familia(7) order by p.recibo_numero limit 5) m;
reset role;
-- Treinta comprobantes en revisión, diez con el mismo instante de registro.
insert into public.pagos (area_id, familia_id, origen, medio, importe_declarado_centavos, fecha_pago, estado, registrado_por, registrado_en, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, pg_temp.familia(n), 'administracion', 'transferencia', 2000 + n, '2025-02-01', 'en_revision', 'd0000000-0000-4000-8000-000000000001',
  case when n <= 10 then timestamptz '2025-02-01 10:00-05' else timestamptz '2025-02-01 10:00-05' + n * interval '1 minute' end, gen_random_uuid()
from generate_series(1, 30) n;

-- ─── Permisos ──────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('a0000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_historial_pagos('validado')$$, '42501', null, 'una familia no consulta el historial de pagos');
select throws_ok($$select public.admin_historial_movimientos()$$, '42501', null, 'ni los movimientos');
select throws_ok($$select public.admin_pagos_por_registrar()$$, '42501', null, 'ni los pagos por registrar');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_historial_pagos('validado')$$, '42501', null, 'un responsable tampoco');
reset role;
set local role anon;
select throws_ok($$select public.admin_historial_movimientos()$$, '42501', null, 'anon no ejecuta la función');
reset role;

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');

-- ─── Validación ────────────────────────────────────────────────────────────
select throws_ok($$select public.admin_historial_pagos('cualquiera')$$, 'P0001', 'Elige el estado de los pagos.', 'estado desconocido');
select throws_ok($$select public.admin_historial_pagos('validado', null, null, 'cheque')$$, 'P0001', 'Elige un medio de pago válido.', 'medio desconocido');
select throws_ok($$select public.admin_historial_pagos('validado', null, null, null, '2025-02-01', '2025-01-01')$$, 'P0001',
  'La fecha final es anterior a la inicial.', 'intervalo invertido');
select throws_ok($$select public.admin_historial_movimientos(null, 'traspaso')$$, 'P0001', 'Elige ingreso o gasto.', 'tipo desconocido');

-- ─── Pagos validados ───────────────────────────────────────────────────────
select set_config('prueba.validados', public.admin_historial_pagos('validado', null, null, null, null, null, 25, 0)::text, true);
select results_eq(
  $$select (current_setting('prueba.validados')::jsonb ->> 'total')::int, (current_setting('prueba.validados')::jsonb ->> 'importe_centavos')::int,
      jsonb_array_length(current_setting('prueba.validados')::jsonb -> 'filas')$$,
  $$select count(*)::int, sum(importe_centavos)::int, 25 from public.pagos
    where estado = 'validado' and familia_id in (select pg_temp.familia(n) from generate_series(1, 210) n)$$,
  'total e importe de toda la bandeja, no de la página'
);
select is((current_setting('prueba.validados')::jsonb ->> 'total')::int, 1200, 'con los 1.200 pagos validados');
select set_config('prueba.recorrido', pg_temp.recorrer_pagos('validado', 37)::text, true);
select is(cardinality(current_setting('prueba.recorrido')::uuid[]), 1200, 'recorrer todas las páginas devuelve 1.200 filas');
select is((select count(distinct x)::int from unnest(current_setting('prueba.recorrido')::uuid[]) x), 1200, 'sin repetidos');
select is(current_setting('prueba.recorrido')::uuid[], pg_temp.recorrer_pagos('validado', 100), 'el orden no depende del tamaño de la página');
select is(current_setting('prueba.recorrido')::uuid[],
  array(select id from public.pagos where estado = 'validado' order by fecha_pago desc, recibo_numero desc, id desc),
  'orden por fecha de pago y recibo, del más reciente');
select is((public.admin_historial_pagos('validado', null, null, null, null, null, 25, 5000) -> 'filas'), '[]'::jsonb,
  'una página más allá del final viene vacía');
select is((public.admin_historial_pagos('validado', null, null, null, null, null, 500, 0) -> 'filas') ->> 99 is not null
  and (public.admin_historial_pagos('validado', null, null, null, null, null, 500, 0) -> 'filas') ->> 100 is null, true,
  'el tamaño de página se limita a 100');

-- Filtros.
select is((public.admin_historial_pagos('validado', null, pg_temp.familia(7)) ->> 'total')::int,
  (select count(*)::int from public.pagos where familia_id = pg_temp.familia(7) and estado = 'validado'), 'filtro por familia');
select is((public.admin_historial_pagos('validado', 'munoz nandu angeles') ->> 'total')::int,
  (select count(*)::int from public.pagos where familia_id = pg_temp.familia(7) and estado = 'validado'),
  'la búsqueda ignora tildes y el orden de las palabras');
select is((public.admin_historial_pagos('validado', null, null, 'efectivo') ->> 'total')::int, 600, 'filtro por medio');
select is((public.admin_historial_pagos('validado', null, null, null, '2025-01-10', '2025-01-10') ->> 'total')::int, 40,
  'filtro por un día con 40 pagos');
select is((public.admin_historial_pagos('validado', null, null, null, '2025-01-10', '2025-01-10') ->> 'importe_centavos')::int,
  (select sum(importe_centavos)::int from public.pagos where estado = 'validado' and fecha_pago = '2025-01-10'), 'y su importe');
select set_config('prueba.recibo', (select recibo_numero::text from public.pagos where referencia = 'REF-T022-500'), true);
select is((public.admin_historial_pagos('validado', 'R-' || lpad(current_setting('prueba.recibo'), 6, '0')) -> 'filas' -> 0 ->> 'referencia'), 'REF-T022-500',
  'búsqueda por número de recibo con formato');
select ok((public.admin_historial_pagos('validado', current_setting('prueba.recibo')) ->> 'total')::int >= 1, 'y por el número sin formato');
select is((public.admin_historial_pagos('validado', 'ref-t022-500') ->> 'total')::int, 1, 'búsqueda por referencia');
select is((public.admin_historial_pagos('validado', 'no existe nada así') ->> 'total')::int, 0, 'sin coincidencias');
select results_eq(
  $$select count(*)::int, bool_and(f ->> 'familia' = 'Familia Historial 013' and f ->> 'medio' = 'transferencia'
      and (f ->> 'fecha_pago')::date between '2025-01-01' and '2025-01-20')
    from jsonb_array_elements(public.admin_historial_pagos('validado', 'ref', pg_temp.familia(13), 'transferencia', '2025-01-01', '2025-01-20', 100, 0) -> 'filas') f$$,
  $$select count(*)::int, true from public.pagos where familia_id = pg_temp.familia(13) and medio = 'transferencia' and estado = 'validado'
      and fecha_pago between '2025-01-01' and '2025-01-20'$$,
  'filtros combinados'
);
select is((public.admin_historial_pagos('validado', null, null, null, null, null, 1, 0) -> 'filas' -> 0 ->> 'aplicado')::int, 0,
  'cada fila trae lo aplicado del pago');

-- En revisión: el más antiguo primero, con desempate estable por id.
select is(pg_temp.recorrer_pagos('en_revision', 7),
  array(select id from public.pagos where estado = 'en_revision' order by registrado_en, id), 'la revisión empieza por lo más antiguo');
select is((public.admin_historial_pagos('en_revision') ->> 'total')::int, 30, 'treinta comprobantes por revisar');

-- Cambios de estado: validar uno y anular otro mueve cada uno de bandeja.
select public.admin_validar_pago((select id from public.pagos where estado = 'en_revision' order by registrado_en, id limit 1), 2001);
select public.admin_anular_pago((select id from public.pagos where referencia = 'REF-T022-500'), 'Validado por error en la prueba', gen_random_uuid());
select results_eq(
  $$select (public.admin_historial_pagos('en_revision') ->> 'total')::int, (public.admin_historial_pagos('validado') ->> 'total')::int,
      (public.admin_historial_pagos('anulado') ->> 'total')::int$$,
  $$values (29, 1200, 1)$$,
  'validar y anular cambian las bandejas sin perder pagos'
);
select is((public.admin_historial_pagos('anulado') -> 'filas' -> 0 ->> 'motivo_anulacion'), 'Validado por error en la prueba', 'el anulado conserva su motivo');

-- ─── Caja y bancos ─────────────────────────────────────────────────────────
select set_config('prueba.movs', public.admin_historial_movimientos()::text, true);
select results_eq(
  $$select (current_setting('prueba.movs')::jsonb ->> 'total')::int, (current_setting('prueba.movs')::jsonb ->> 'neto_centavos')::int$$,
  $$select count(*)::int, sum(importe_centavos)::int from public.movimientos_financieros
    where cuenta_id in (current_setting('prueba.caja')::uuid, current_setting('prueba.banco')::uuid)$$,
  'total y efecto neto de todos los movimientos'
);
select is((current_setting('prueba.movs')::jsonb ->> 'total')::int, 1100 + 20 + 5 + 1, 'ingresos, gastos, cinco reversiones y la del pago anulado');
select is((current_setting('prueba.movs')::jsonb ->> 'neto_centavos')::int,
  (select sum(s.saldo)::int from public.saldos_cuentas() s where s.cuenta_id in (current_setting('prueba.caja')::uuid, current_setting('prueba.banco')::uuid)),
  'el efecto neto coincide con el saldo de las cuentas');
select set_config('prueba.recorrido_movs', pg_temp.recorrer_movimientos(41)::text, true);
select is((select count(distinct x)::int from unnest(current_setting('prueba.recorrido_movs')::uuid[]) x), 1126, 'las páginas cubren todos los movimientos sin repetir');
select is(current_setting('prueba.recorrido_movs')::uuid[],
  array(select id from public.movimientos_financieros order by fecha desc, registrado_en desc, id desc), 'orden por fecha, registro e id');
select is((public.admin_historial_movimientos(current_setting('prueba.caja')::uuid) ->> 'total')::int,
  (select count(*)::int from public.movimientos_financieros where cuenta_id = current_setting('prueba.caja')::uuid), 'filtro por cuenta');
select results_eq(
  $$select (x ->> 'total')::int, (x ->> 'salidas_centavos')::int from public.admin_historial_movimientos(null, 'gasto', null, null, '2025-01-15', '2025-01-15') x$$,
  $$values (20, 10000)$$,
  'filtro por tipo y día con sus salidas'
);
select is((public.admin_historial_movimientos(null, null, 'revertido') ->> 'total')::int, 6, 'filtro de revertidos');
select is((public.admin_historial_movimientos(null, null, 'reversion') ->> 'total')::int, 6, 'y de reversiones');
select is((public.admin_historial_movimientos(null, null, 'vigente', 'munoz') ->> 'total')::int,
  (select count(*)::int from public.movimientos_financieros m join public.pagos p on p.id = m.pago_id
   where p.familia_id = pg_temp.familia(7) and m.revierte_id is null
     and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id)),
  'búsqueda por familia en los movimientos de sus pagos');
select is((public.admin_historial_movimientos(null, null, null, 'fac-7') -> 'filas' -> 0 ->> 'concepto'), 'Compra de balones 7', 'búsqueda por referencia de factura');
select is((public.admin_historial_movimientos(null, null, null, 'R-' || lpad(current_setting('prueba.recibo'), 6, '0')) ->> 'total')::int, 2,
  'búsqueda por recibo: el ingreso y su reversión');

-- ─── Pagos por registrar ───────────────────────────────────────────────────
select set_config('prueba.pendientes', public.admin_pagos_por_registrar(25, 0)::text, true);
select is((current_setting('prueba.pendientes')::jsonb ->> 'total')::int, 100 + 5 + 1,
  'por registrar: los 100 sin registrar, los 5 revertidos y el validado nuevo');
select is((current_setting('prueba.pendientes')::jsonb ->> 'importe_centavos')::int,
  (select sum(p.importe_centavos)::int from public.pagos p where p.estado = 'validado'
    and coalesce((select sum(m.importe_centavos) from public.movimientos_financieros m where m.pago_id = p.id), 0) = 0),
  'con el importe de todos, no de la página');
select is((public.admin_pagos_por_registrar(100, 100) -> 'filas' -> 5) is not null and (public.admin_pagos_por_registrar(100, 100) -> 'filas' -> 6) is null,
  true, 'la segunda página trae los seis restantes');
select ok(not exists (select 1 from jsonb_array_elements(public.admin_pagos_por_registrar(100, 0) -> 'filas') f where f ->> 'id' = (
  select id::text from public.pagos where referencia = 'REF-T022-500')), 'un pago anulado no queda por registrar');
reset role;

select * from finish();
rollback;
