-- Catálogo y solicitudes de servicios: directo, con aprobación, recurrente y
-- con voucher; bloqueo por adeudo vencido de cada área, rechazo y permisos.
-- Datos ficticios; todo se deshace al final.
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', case p
    when 'equipo' then 'd0000000-0000-4000-8000-000000000001'
    when 'comercial' then 'd0000000-0000-4000-8000-000000000002'
    when 'familia' then 'a0000000-0000-4000-8000-000000000001'
    when 'ajena' then 'b0000000-0000-4000-8000-000000000001'
    when 'entrenador' then 'e1000000-0000-4000-8000-000000000001' end)::text, true);
  select null::void;
$$;
create temp table ids (k text primary key, v uuid);
grant select, insert on ids to authenticated;
create function pg_temp.id(p text) returns uuid language sql stable as $$
  select case p when 'fam' then 'a0000000-0000-4000-8000-0000000000f1'::uuid
    when 'mateo' then 'a0000000-0000-4000-8000-0000000000a1'::uuid
    when 'eq' then '0a000000-0000-4000-8000-000000000001'::uuid
    when 'com' then '0a000000-0000-4000-8000-000000000002'::uuid
    else (select v from ids where k = p) end
$$;
create function pg_temp.guardar(p text, x uuid) returns uuid language sql as $$ insert into ids values (p, x) returning v $$;
create function pg_temp.clave(n int) returns uuid language sql immutable as $$ select ('96400000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.hoy() returns date language sql stable security definer as $$ select privado.hoy() $$;
create function pg_temp.pedir(p_plan text, p_alumno uuid default null, p_cantidad int default 1, p_clave uuid default gen_random_uuid()) returns uuid language sql volatile as $$
  select public.familia_solicitar_servicio(pg_temp.id('fam'), p_alumno, pg_temp.id(p_plan), p_cantidad, null, 'Nota', p_clave) $$;
create function pg_temp.solicitud(p uuid) returns public.solicitudes_servicio language sql volatile security definer as $$
  select * from public.solicitudes_servicio where id = p $$;
create function pg_temp.cargos(p uuid) returns integer language sql volatile security definer as $$
  select count(*)::int from public.cargos where solicitud_id = p $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
-- ─── Catálogo ──────────────────────────────────────────────────────────────
select pg_temp.como('equipo');
select pg_temp.guardar('directo', public.admin_guardar_plan(null, 'Playera de equipo S', 'servicio', 'unica', null, 'Se entrega en oficina', true, 'directo'));
select pg_temp.guardar('aprobacion', public.admin_guardar_plan(null, 'Campamento S', 'servicio', 'unica', null, null, true, 'aprobacion'));
select pg_temp.guardar('recurrente', public.admin_guardar_plan(null, 'Comidas S', 'servicio', 'mensual', null, null, true, 'aprobacion'));
select pg_temp.guardar('oculto', public.admin_guardar_plan(null, 'Interno S', 'servicio', 'unica'));
select pg_temp.guardar('sin_precio', public.admin_guardar_plan(null, 'Sin precio S', 'servicio', 'unica', null, null, true, 'directo'));
select public.admin_crear_tarifa(pg_temp.id(k), 3000, pg_temp.hoy()) from unnest(array['directo', 'aprobacion', 'recurrente', 'oculto']) k;
select throws_ok($$select public.admin_guardar_plan(null, 'Afinación del equipo', 'servicio', 'unica', null, null, true, 'voucher')$$,
  'P0001', 'Solo los servicios del taller se atienden con voucher.', 'el equipo no crea servicios que abren vouchers');
select throws_ok($$select public.admin_guardar_plan(null, 'x', 'servicio', 'unica', null, null, true, 'magia')$$, 'P0001', 'Elige cómo se atiende la solicitud.', 'modo válido');
select throws_ok($$select public.admin_guardar_plan(null, 'Ajeno', 'servicio', 'unica', pg_temp.id('com'), null, true, 'directo')$$, '42501', null, 'no publica servicios de otra área');
select pg_temp.como('comercial');
select pg_temp.guardar('taller', public.admin_guardar_plan(null, 'Servicio mayor S', 'servicio', 'unica', null, 'Revisión completa', true, 'voucher'));
select pg_temp.guardar('lavado', public.admin_guardar_plan(null, 'Lavado S', 'servicio', 'unica', null, null, true, 'directo'));
select public.admin_crear_tarifa(pg_temp.id('lavado'), 1500, pg_temp.hoy());
select throws_ok($$select public.admin_archivar_plan(pg_temp.id('directo'), true)$$, '42501', null, 'lo comercial no archiva servicios del equipo');

select pg_temp.como('familia');
select set_eq($$select nombre, modo, tarifa_centavos from public.catalogo_servicios() where nombre like '% S'$$,
  $$values ('Playera de equipo S', 'directo', 3000), ('Campamento S', 'aprobacion', 3000), ('Comidas S', 'aprobacion', 3000),
    ('Servicio mayor S', 'voucher', null), ('Lavado S', 'directo', 1500)$$, 'catálogo: solo lo solicitable y con precio (o a cotizar)');
select is((select count(*)::int from public.planes), 0, 'la familia no lee los planes directamente');

-- ─── Directo ───────────────────────────────────────────────────────────────
select pg_temp.guardar('s_directa', pg_temp.pedir('directo', null, 2, pg_temp.clave(1)));
select is(pg_temp.pedir('directo', null, 2, pg_temp.clave(1)), pg_temp.id('s_directa'), 'reintentar no duplica');
select is((pg_temp.solicitud(pg_temp.id('s_directa'))).estado, 'aprobada', 'directo de una vez se aprueba solo');
select results_eq($$select importe_centavos, area_id, origen, familia_id from public.cargos where solicitud_id = pg_temp.id('s_directa')$$,
  $$values (6000, pg_temp.id('eq'), 'servicio'::text, pg_temp.id('fam'))$$, 'con un solo cargo por cantidad y precio');
select throws_ok($$select pg_temp.pedir('lavado', null, 1, pg_temp.clave(1))$$, 'P0001', null, 'la clave no se reutiliza para otro servicio');
select throws_ok($$select pg_temp.pedir('oculto')$$, 'P0001', 'Ese servicio no está disponible.', 'lo no solicitable no se pide');
select throws_ok($$select pg_temp.pedir('sin_precio')$$, 'P0001', 'Ese servicio no tiene precio vigente.', 'sin precio no se pide');
select throws_ok($$select pg_temp.pedir('directo', null, 0)$$, 'P0001', 'Elige entre 1 y 20.', 'cantidad mínima');
select throws_ok($$select pg_temp.pedir('directo', null, 21)$$, 'P0001', 'Elige entre 1 y 20.', 'cantidad máxima');
select throws_ok($$select pg_temp.pedir('directo', 'b0000000-0000-4000-8000-0000000000a1')$$, '42501', null, 'no para un alumno ajeno');
select throws_ok($$select public.familia_solicitar_servicio('b0000000-0000-4000-8000-0000000000f1', null, pg_temp.id('directo'), 1, null, null, gen_random_uuid())$$, '42501', null, 'ni a nombre de otra cuenta');

-- ─── Con aprobación y rechazo ──────────────────────────────────────────────
select pg_temp.guardar('s_campa', pg_temp.pedir('aprobacion'));
select is((pg_temp.solicitud(pg_temp.id('s_campa'))).estado, 'solicitada', 'queda por aprobar');
select is(pg_temp.cargos(pg_temp.id('s_campa')), 0, 'sin cargo todavía');
select throws_ok($$select public.admin_resolver_solicitud(pg_temp.id('s_campa'), true, null)$$, '42501', null, 'la familia no se aprueba');
select pg_temp.como('comercial');
select throws_ok($$select public.admin_resolver_solicitud(pg_temp.id('s_campa'), true, null)$$, '42501', null, 'lo comercial no resuelve solicitudes del equipo');
select is((select count(*)::int from public.solicitudes_servicio where area_id = pg_temp.id('eq')), 0, 'ni las ve');
select pg_temp.como('entrenador');
select is((select count(*)::int from public.solicitudes_servicio), 0, 'un entrenador no ve solicitudes');
select pg_temp.como('ajena');
select is((select count(*)::int from public.solicitudes_servicio), 0, 'otra familia tampoco');
select throws_ok($$select public.familia_cancelar_solicitud(pg_temp.id('s_campa'))$$, 'P0001', null, 'ni las cancela');
select pg_temp.como('equipo');
select throws_ok($$select public.admin_resolver_solicitud(pg_temp.id('s_campa'), false, '')$$, 'P0001', null, 'rechazar pide motivo');
select lives_ok($$select public.admin_resolver_solicitud(pg_temp.id('s_campa'), false, 'Cupo lleno')$$, 'se rechaza');
select results_eq($$select estado, motivo from public.solicitudes_servicio where id = pg_temp.id('s_campa')$$, $$values ('rechazada'::text, 'Cupo lleno'::text)$$, 'con su motivo');
select is(pg_temp.cargos(pg_temp.id('s_campa')), 0, 'sin cargo');
select throws_ok($$select public.admin_resolver_solicitud(pg_temp.id('s_campa'), true, null)$$, 'P0001', 'La solicitud ya se atendió.', 'no se atiende dos veces');

select pg_temp.como('familia');
select pg_temp.guardar('s_campa2', pg_temp.pedir('aprobacion'));
select lives_ok($$select public.familia_cancelar_solicitud(pg_temp.id('s_campa2'))$$, 'la familia cancela mientras no se atiende');
select pg_temp.guardar('s_campa3', pg_temp.pedir('aprobacion'));
select pg_temp.como('equipo');
select public.admin_resolver_solicitud(pg_temp.id('s_campa3'), true, null);
select is(pg_temp.cargos(pg_temp.id('s_campa3')), 1, 'aprobar genera su cargo');
select pg_temp.como('familia');
select throws_ok($$select public.familia_cancelar_solicitud(pg_temp.id('s_campa3'))$$, 'P0001', null, 'ya aprobada no se cancela');

-- ─── Recurrente: crea el plan del alumno ───────────────────────────────────
select throws_ok($$select pg_temp.pedir('recurrente')$$, 'P0001', 'Elige para quién es el servicio.', 'pide alumno');
select pg_temp.guardar('s_comidas', pg_temp.pedir('recurrente', pg_temp.id('mateo')));
select pg_temp.como('equipo');
select public.admin_resolver_solicitud(pg_temp.id('s_comidas'), true, null, pg_temp.hoy() + 3);
reset role;
select results_eq($$select mp.plan_id, m.alumno_id, mp.vigente_desde from public.solicitudes_servicio s join public.matricula_planes mp on mp.id = s.asignacion_id
    join public.matriculas m on m.id = mp.matricula_id where s.id = pg_temp.id('s_comidas')$$,
  $$values (pg_temp.id('recurrente'), pg_temp.id('mateo'), pg_temp.hoy() + 3)$$, 'aprobada: el alumno queda con el plan');
select is(pg_temp.cargos(pg_temp.id('s_comidas')), 0, 'el cargo lo hará la emisión, no la solicitud');
set local role authenticated;

-- ─── Voucher ───────────────────────────────────────────────────────────────
select pg_temp.como('familia');
select pg_temp.guardar('s_taller', pg_temp.pedir('taller', null, 1, pg_temp.clave(2)));
select is(pg_temp.pedir('taller', null, 1, pg_temp.clave(2)), pg_temp.id('s_taller'), 'reintentar no abre otro voucher');
select results_eq($$select v.tipo, v.estado, v.area_id, v.plan_id from public.vouchers v join public.solicitudes_servicio s on s.voucher_id = v.id where s.id = pg_temp.id('s_taller')$$,
  $$values ('servicio_especial'::text, 'solicitado'::text, pg_temp.id('com'), pg_temp.id('taller'))$$, 'abre un voucher del área comercial');
select is(pg_temp.cargos(pg_temp.id('s_taller')), 0, 'sin cargo hasta aprobar el presupuesto');
select public.familia_cancelar_voucher((pg_temp.solicitud(pg_temp.id('s_taller'))).voucher_id, 'Ya no', gen_random_uuid());
select is((pg_temp.solicitud(pg_temp.id('s_taller'))).estado, 'cancelada', 'cancelar el voucher cancela la solicitud');

-- ─── Adeudo vencido: bloquea solo su área ──────────────────────────────────
-- La emisión manual nunca nace vencida: el atraso se siembra directo.
reset role;
insert into public.cargos (area_id, origen, familia_id, plan_nombre, periodo_desde, periodo_hasta, vence_el, modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
values (pg_temp.id('eq'), 'manual', pg_temp.id('fam'), 'Atrasado', pg_temp.hoy() - 10, pg_temp.hoy() - 10, pg_temp.hoy() - 3, 'manual', 'Prueba', 1000000, 'd0000000-0000-4000-8000-000000000004', gen_random_uuid());
set local role authenticated;
select pg_temp.como('familia');
select throws_ok($$select pg_temp.pedir('directo')$$, 'P0001', 'Tienes un adeudo vencido con esta área. Ponte al corriente para continuar.', 'con adeudo del equipo no pide servicios del equipo');
select is(pg_temp.pedir('directo', null, 2, pg_temp.clave(1)), pg_temp.id('s_directa'), 'un reintento de algo ya hecho sí responde');
select lives_ok($$select pg_temp.pedir('lavado')$$, 'pero sí los comerciales');
select lives_ok($$select public.familia_solicitar_voucher(pg_temp.id('fam'), null, null, 'Ajuste', 'Cambios', null, gen_random_uuid())$$, 'y el taller');
-- La emisión manual nunca nace vencida: el atraso se siembra directo.
reset role;
insert into public.cargos (area_id, origen, familia_id, plan_nombre, periodo_desde, periodo_hasta, vence_el, modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
values (pg_temp.id('com'), 'manual', pg_temp.id('fam'), 'Atrasado taller', pg_temp.hoy() - 10, pg_temp.hoy() - 10, pg_temp.hoy() - 3, 'manual', 'Prueba', 1000000, 'd0000000-0000-4000-8000-000000000004', gen_random_uuid());
set local role authenticated;
select pg_temp.como('familia');
select throws_ok($$select pg_temp.pedir('lavado')$$, 'P0001', 'Tienes un adeudo vencido con esta área. Ponte al corriente para continuar.', 'con adeudo comercial se bloquean los comerciales');
select throws_ok($$select public.familia_solicitar_voucher(pg_temp.id('fam'), null, null, 'Otro', 'x', null, gen_random_uuid())$$, 'P0001', null, 'y el voucher');
select throws_ok($$select pg_temp.pedir('taller')$$, 'P0001', null, 'y el servicio con voucher');
reset role;
update public.areas_financieras set bloquea_vencidos = false where id = pg_temp.id('com');
set local role authenticated;
select pg_temp.como('familia');
select lives_ok($$select pg_temp.pedir('lavado')$$, 'el bloqueo se puede desactivar por área');
reset role;
set local role anon;
select throws_ok($$select * from public.catalogo_servicios()$$, '42501', null, 'una visita no ve el catálogo');
reset role;

select * from finish();
rollback;
