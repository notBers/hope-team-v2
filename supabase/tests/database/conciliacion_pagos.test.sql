-- T020: coincidencias al registrar o validar pagos. Datos ficticios propios.
begin;
-- Desde T027 D estas dos funciones son internas (las componen admin_cobrar y
-- admin_cerrar_comprobante). La prueba las ejercita directamente con un permiso
-- que se deshace con la transacción.
grant execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid), public.admin_validar_pago(uuid, integer, text) to authenticated;
create extension if not exists pgtap with schema extensions;
select plan(43);

create temporary table guardado (clave text primary key, valor text) on commit drop;
grant all on guardado to authenticated, service_role;
create function pg_temp.guardar(p_clave text, p_valor text) returns void language sql as $$
  insert into guardado values (p_clave, p_valor) on conflict (clave) do update set valor = excluded.valor
$$;
create function pg_temp.id(p_clave text) returns uuid language sql as $$ select valor::uuid from guardado where clave = p_clave $$;
create function pg_temp.como(p_usuario text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_usuario, 'role', 'authenticated')::text, true)
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

insert into public.familias (id, nombre) values
  ('20200000-0000-4000-8000-0000000000f1', 'Familia Conciliación'),
  ('20200000-0000-4000-8000-0000000000f2', 'Familia Conciliación Dos');
insert into public.familia_miembros (familia_id, user_id) values ('20200000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000002');

create function pg_temp.pagos(p_familia text) returns integer language sql as $$
  select count(*)::int from public.pagos where familia_id = p_familia::uuid
$$;
grant execute on function pg_temp.pagos(text) to authenticated;

-- ─── Reproducción y corrección del doble registro ───────────────────────────
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select pg_temp.guardar('a', public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0042',
  '20200000-0000-4000-8000-000000000001')::text);
select throws_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0042', '20200000-0000-4000-8000-000000000002')$$,
  'HTM01', 'Hay un pago parecido de esta familia. Revisa si es el mismo abono antes de continuar.',
  'el mismo abono con otra clave ya no crea un segundo pago validado'
);
select is(pg_temp.pagos('20200000-0000-4000-8000-0000000000f1'), 1, 'después del intento queda un solo pago');
select throws_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-05', 'transferencia', 'trf 0042', '20200000-0000-4000-8000-000000000003')$$,
  'HTM01', null, 'la referencia se compara normalizada aunque cambie la fecha'
);
select throws_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', null, '20200000-0000-4000-8000-000000000004')$$,
  'HTM01', null, 'una transferencia sin referencia del mismo día e importe también se detiene'
);
select is(public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0042',
  '20200000-0000-4000-8000-000000000001'), pg_temp.id('a'), 'el reintento con la misma clave devuelve el mismo pago sin pedir motivo');
select is(pg_temp.pagos('20200000-0000-4000-8000-0000000000f1'), 1, 'el reintento no añade pagos');

-- Pagos genuinos con datos parecidos.
select lives_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 4500, '2026-11-02', 'transferencia', 'TRF-0042-B', '20200000-0000-4000-8000-000000000010')$$,
  'otra referencia y otro importe el mismo día se registran sin confirmación'
);
select lives_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0043', '20200000-0000-4000-8000-000000000011')$$,
  'mismo día e importe con otra referencia se registra sin confirmación'
);
select lives_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-09', 'transferencia', '42', '20200000-0000-4000-8000-000000000012')$$,
  'los ceros a la izquierda no se igualan: «42» no coincide con «0042»'
);
select lives_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 2000, '2026-11-02', 'efectivo', null, '20200000-0000-4000-8000-000000000013')$$,
  'efectivo sin referencia'
);
select lives_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 2000, '2026-11-02', 'efectivo', null, '20200000-0000-4000-8000-000000000014')$$,
  'dos pagos en efectivo del mismo día e importe no se comparan'
);
select lives_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f2', 6000, '2026-11-02', 'transferencia', 'TRF-0042', '20200000-0000-4000-8000-000000000015')$$,
  'la misma referencia en otra familia no se compara'
);
select lives_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'efectivo', 'TRF-0042', '20200000-0000-4000-8000-000000000016')$$,
  'la misma referencia por otro medio no se compara'
);

-- Confirmación motivada de un pago distinto.
select throws_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0042', '20200000-0000-4000-8000-000000000020', '   ')$$,
  'HTM01', null, 'un motivo en blanco no confirma'
);
select throws_ok(
  format($$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0042', '20200000-0000-4000-8000-000000000020', %L)$$, repeat('x', 301)),
  'P0001', 'Usa como máximo 300 caracteres en el motivo.', 'el motivo tiene un máximo'
);
select pg_temp.guardar('b', public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0042',
  '20200000-0000-4000-8000-000000000020', 'Dos mensualidades transferidas por separado; el banco repitió la referencia.')::text);
select results_eq(
  $$select k.motivo, k.coincide_con, k.confirmado_por, p.estado, p.recibo_numero is not null
    from public.pagos p join public.pagos_confirmaciones k on k.pago_id = p.id where p.id = pg_temp.id('b')$$,
  $$values ('Dos mensualidades transferidas por separado; el banco repitió la referencia.'::text, array[pg_temp.id('a')],
    'd0000000-0000-4000-8000-000000000001'::uuid, 'validado'::text, true)$$,
  'la confirmación guarda motivo, pagos comparados y quién decidió'
);
select is(public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 6000, '2026-11-02', 'transferencia', 'TRF-0042',
  '20200000-0000-4000-8000-000000000020', 'Dos mensualidades transferidas por separado; el banco repitió la referencia.'), pg_temp.id('b'),
  'reintentar la confirmación devuelve el mismo pago');
reset role;
select is(
  (select detalle ->> 'coincidencia_motivo' from public.registro_cambios where entidad = 'pago' and entidad_id = pg_temp.id('b') and accion = 'registrar_pago'),
  'Dos mensualidades transferidas por separado; el banco repitió la referencia.',
  'el registro de cambios conserva el motivo'
);
select is(
  (select jsonb_array_length(detalle -> 'coincide_con') from public.registro_cambios where entidad = 'pago' and entidad_id = pg_temp.id('b')),
  1, 'el registro de cambios conserva con qué pago coincidía'
);

-- ─── Comprobante que la administración ya registró ─────────────────────────
insert into public.pagos (id, familia_id, origen, medio, importe_declarado_centavos, fecha_pago, referencia, estado,
  ruta, nombre_original, huella_archivo, tipo_mime, tamano_bytes, registrado_por, clave_operacion, area_id) values
  ('20200000-0000-4000-8000-0000000000c1', '20200000-0000-4000-8000-0000000000f1', 'familia', 'transferencia', 6000, '2026-11-02', 'TRF 0042', 'en_revision',
   '20200000-0000-4000-8000-0000000000f1/c1.pdf', 'c1.pdf', repeat('c', 64), 'application/pdf', 1000, 'c0000000-0000-4000-8000-000000000002', gen_random_uuid(), '0a000000-0000-4000-8000-000000000001'),
  ('20200000-0000-4000-8000-0000000000c2', '20200000-0000-4000-8000-0000000000f1', 'familia', 'transferencia', 3100, '2026-11-20', 'NUEVA-1', 'en_revision',
   '20200000-0000-4000-8000-0000000000f1/c2.pdf', 'c2.pdf', repeat('d', 64), 'application/pdf', 1000, 'c0000000-0000-4000-8000-000000000002', gen_random_uuid(), '0a000000-0000-4000-8000-000000000001'),
  ('20200000-0000-4000-8000-0000000000c3', '20200000-0000-4000-8000-0000000000f1', 'familia', 'transferencia', 3100, '2026-11-21', 'OTRA-2', 'en_revision',
   '20200000-0000-4000-8000-0000000000f1/c3.pdf', 'c3.pdf', repeat('d', 64), 'application/pdf', 1000, 'c0000000-0000-4000-8000-000000000002', gen_random_uuid(), '0a000000-0000-4000-8000-000000000001');

set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok(
  $$select public.admin_validar_pago('20200000-0000-4000-8000-0000000000c1', 6000)$$,
  'HTM01', null, 'validar un comprobante de un abono ya registrado pide confirmación'
);
select is((select estado from public.pagos where id = '20200000-0000-4000-8000-0000000000c1'), 'en_revision', 'el comprobante sigue en revisión');
select lives_ok(
  $$select public.admin_observar_pago('20200000-0000-4000-8000-0000000000c1', 'Este abono ya está registrado con su recibo.')$$,
  'la administración puede devolverlo como ya registrado'
);
select lives_ok($$select public.admin_validar_pago('20200000-0000-4000-8000-0000000000c2', 3100)$$,
  'un comprobante sin coincidencias se valida como antes');
select throws_ok(
  $$select public.admin_validar_pago('20200000-0000-4000-8000-0000000000c3', 3100)$$,
  'HTM01', null, 'el mismo archivo enviado otra vez se detecta aunque cambien fecha y referencia'
);
select lives_ok(
  $$select public.admin_validar_pago('20200000-0000-4000-8000-0000000000c3', 3100, 'La familia usó la misma plantilla de comprobante para dos abonos.')$$,
  'con motivo se valida'
);
select is(public.admin_validar_pago('20200000-0000-4000-8000-0000000000c3', 3100),
  (select recibo_numero from public.pagos where id = '20200000-0000-4000-8000-0000000000c3'),
  'repetir la validación devuelve el mismo recibo');

-- ─── Informe de solo lectura ───────────────────────────────────────────────
reset role;
-- Un duplicado histórico, anterior a esta regla, sin confirmación.
insert into public.pagos (id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, referencia, estado,
  registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion, area_id) values
  ('20200000-0000-4000-8000-0000000000d1', '20200000-0000-4000-8000-0000000000f2', 'administracion', 'transferencia', 6000, 6000, '2026-11-02', 'trf.0042', 'validado',
   'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', now(), 990001, gen_random_uuid(), '0a000000-0000-4000-8000-000000000001');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select set_eq(
  $$select least(pago_id, coincide_con), greatest(pago_id, coincide_con), motivo, confirmado from public.admin_posibles_duplicados()
    where familia_id in ('20200000-0000-4000-8000-0000000000f1', '20200000-0000-4000-8000-0000000000f2')$$,
  $$select least(x, y), greatest(x, y), m, c from (values
    (pg_temp.id('b'), pg_temp.id('a'), 'referencia'::text, true),
    ('20200000-0000-4000-8000-0000000000c3'::uuid, '20200000-0000-4000-8000-0000000000c2'::uuid, 'archivo'::text, true),
    ('20200000-0000-4000-8000-0000000000d1'::uuid, (select id from public.pagos where clave_operacion = '20200000-0000-4000-8000-000000000015'), 'referencia'::text, false)
  ) as v (x, y, m, c)$$,
  'el informe lista cada par una vez y separa los confirmados del histórico pendiente'
);
select is(pg_temp.pagos('20200000-0000-4000-8000-0000000000f2'), 2, 'el informe no cambia ningún pago');
reset role;
select throws_ok($$update public.pagos_confirmaciones set motivo = 'otro' where pago_id = '20200000-0000-4000-8000-0000000000c3'$$,
  'P0001', null, 'una confirmación no se reescribe');
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');

-- ─── Permisos ──────────────────────────────────────────────────────────────
select pg_temp.como('c0000000-0000-4000-8000-000000000002');
select throws_ok($$select * from public.admin_posibles_duplicados()$$, '42501', null, 'una familia no lee el informe');
select throws_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 100, '2026-11-02', 'efectivo', null, gen_random_uuid(), 'x')$$,
  '42501', null, 'una familia no registra pagos con confirmación'
);
select throws_ok($$select public.admin_validar_pago('20200000-0000-4000-8000-0000000000c1', 6000, 'x')$$, '42501', null, 'una familia no valida');
select is((select count(*)::int from public.pagos where familia_id = '20200000-0000-4000-8000-0000000000f2'), 0, 'la familia no ve pagos de otra familia');
select is((select count(*)::int from public.pagos where familia_id = '20200000-0000-4000-8000-0000000000f1'), 11, 'la familia ve sus propios pagos');
select is_empty('select 1 from public.pagos_confirmaciones', 'la familia no ve los motivos internos de confirmación');
select throws_ok($$update public.pagos_confirmaciones set motivo = 'x'$$, '42501', null, 'la familia no modifica confirmaciones');
select pg_temp.como('e1000000-0000-4000-8000-000000000001');
select throws_ok($$select * from public.admin_posibles_duplicados()$$, '42501', null, 'un entrenador no lee el informe');
select is((select count(*)::int from public.pagos), 0, 'un entrenador no ve pagos');
select is_empty('select 1 from public.pagos_confirmaciones', 'un entrenador no ve confirmaciones');
reset role;
set local role anon;
select throws_ok($$select * from public.admin_posibles_duplicados()$$, '42501', null, 'anon no lee el informe');
select throws_ok('select * from public.pagos_confirmaciones', '42501', null, 'anon no lee confirmaciones');
select throws_ok(
  $$select public.admin_registrar_pago('20200000-0000-4000-8000-0000000000f1', 100, '2026-11-02', 'efectivo', null, gen_random_uuid())$$,
  '42501', null, 'anon no registra pagos'
);
reset role;
set local role authenticated;
select pg_temp.como('d0000000-0000-4000-8000-000000000001');
select throws_ok($$select privado.coincidencias_pago(null, null, null, null, null, null, null, null)$$, '42501', null,
  'ni la administración llama directamente a las funciones internas');
reset role;

select * from finish();
rollback;
