-- T027 (PR D): los recordatorios de cobro respetan la pausa de reclamos de
-- D037 en las dos configuraciones de privado.politicas_cobro, sin cambiar el
-- valor por defecto. Planificación (servicio_wa_hechos) y despacho
-- (wa_motivo_omision) releen la revisión. Datos ficticios de 2030. Todo se
-- deshace al final.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into public.familias (id, nombre) values ('9e270000-0000-4000-8000-0000000000f1', 'Familia Pausa');
insert into public.familia_miembros (familia_id, user_id, vigente_desde) values
  ('9e270000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000001', '2026-01-01');
insert into public.alumnos (id, nombres, apellidos, categoria_id)
select ('9e270000-0000-4000-8000-0000000000a' || n)::uuid, (array['Mateo', 'Lucía'])[n], 'Pausa', (select id from public.categorias order by orden limit 1)
from generate_series(1, 2) n;
insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde)
select '9e270000-0000-4000-8000-0000000000f1', ('9e270000-0000-4000-8000-0000000000a' || n)::uuid, '2026-01-01' from generate_series(1, 2) n;
insert into public.planes (id, nombre, tipo, periodicidad, area_id) values ('9e270000-0000-4000-8000-0000000000b1', 'Plan Pausa', 'mensualidad', 'mensual', '0a000000-0000-4000-8000-000000000001');
insert into public.matriculas (id, alumno_id, fecha_alta)
select ('9e270000-0000-4000-8000-0000000000c' || n)::uuid, ('9e270000-0000-4000-8000-0000000000a' || n)::uuid, '2026-01-01'
from generate_series(1, 2) n;
insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
select ('9e270000-0000-4000-8000-0000000000d' || n)::uuid, ('9e270000-0000-4000-8000-0000000000c' || n)::uuid, '9e270000-0000-4000-8000-0000000000b1', '2026-01-01'
from generate_series(1, 2) n;
insert into public.cargos (area_id, id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
  modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
select '0a000000-0000-4000-8000-000000000001'::uuid, ('9e270000-0000-4000-8000-0000000000e' || n)::uuid, ('9e270000-0000-4000-8000-0000000000c' || n)::uuid,
  ('9e270000-0000-4000-8000-0000000000a' || n)::uuid, ('9e270000-0000-4000-8000-0000000000d' || n)::uuid,
  '9e270000-0000-4000-8000-0000000000b1', 'Plan Pausa', '2030-06-01', '2030-06-30', '2030-06-20',
  'manual', 'Dato ficticio', 6000, 'd0000000-0000-4000-8000-000000000001', gen_random_uuid()
from generate_series(1, 2) n;

-- Dos recordatorios en cola: uno por el cargo de Mateo y otro por fecha, sin cargo de referencia.
insert into public.wa_envios (id, clave, simulado, proposito, categoria, familia_id, telefono, unidad, ocurrencia, programado_para, caduca_en, contenido, referencias)
values
  ('9e270000-0000-4000-8000-000000000101', 'whatsapp:cobros:pausa:1', true, 'cobros', 'utility', '9e270000-0000-4000-8000-0000000000f1', '+598990000001',
    'vence:2030-06-20', '2030-06-17 13:00+00', '2030-06-17 13:00+00', '2030-06-18 13:00+00', '{"tipo":"texto","texto":"x"}',
    array['9e270000-0000-4000-8000-0000000000e1']::uuid[]),
  ('9e270000-0000-4000-8000-000000000102', 'whatsapp:cobros:pausa:2', true, 'cobros', 'utility', '9e270000-0000-4000-8000-0000000000f1', '+598990000001',
    'fecha:2030-06-17', '2030-06-17 13:00+00', '2030-06-17 13:00+00', '2030-06-18 13:00+00', '{"tipo":"texto","texto":"x"}', '{}');

-- Recordatorio del portal (T010) en cola para el mes.
insert into public.envios (id, clave, tipo, familia_id, periodo, creado_por, area_id)
values ('9e270000-0000-4000-8000-000000000201', 'recordatorio:pausa', 'recordatorio', '9e270000-0000-4000-8000-0000000000f1',
  '2030-06-01', 'd0000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-000000000001');
create function pg_temp.vista() returns integer language sql as $$
  select pendiente_centavos from public.admin_vista_previa_recordatorios() where familia_id = '9e270000-0000-4000-8000-0000000000f1'
$$;
create function pg_temp.texto() returns text language sql stable as $$
  select (privado.texto_envio(e)).contenido from public.envios e where e.id = '9e270000-0000-4000-8000-000000000201'
$$;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

create function pg_temp.motivo(p_envio text) returns text language sql stable as $$
  select privado.wa_motivo_omision(e, timestamptz '2030-06-17 14:00+00') from public.wa_envios e where e.id = p_envio::uuid
$$;
create function pg_temp.en_pausa(p_cargo text) returns boolean language sql stable as $$
  select (c ->> 'en_pausa')::boolean
  from jsonb_array_elements(public.servicio_wa_hechos('2030-06-01', '2030-06-30') -> 'familias') f,
    jsonb_array_elements(f -> 'cargos') c
  where f ->> 'id' = '9e270000-0000-4000-8000-0000000000f1' and c ->> 'id' = p_cargo
$$;
-- La familia envía un comprobante como lo hace el servidor.
create function pg_temp.enviar(p_n int, p_modo text, p_lineas jsonb) returns uuid language plpgsql as $$
declare v_ruta text := '9e270000-0000-4000-8000-0000000000f1/' || gen_random_uuid() || '.pdf'; v uuid;
begin
  insert into storage.objects (bucket_id, name, metadata) values ('comprobantes-pagos', v_ruta, '{"mimetype":"application/pdf","size":2048}');
  select pago_id into v from public.familia_enviar_comprobante('a0000000-0000-4000-8000-000000000001', '9e270000-0000-4000-8000-0000000000f1',
    v_ruta, 'pausa' || p_n || '.pdf', 6000, '2026-06-10', 'PAUSA-' || p_n, md5(p_n::text) || md5(p_n::text || 'x'),
    p_modo, 0, p_lineas, null, gen_random_uuid(), '0a000000-0000-4000-8000-000000000001');
  return v;
end $$;

select is((select pausar_reclamos from privado.politicas_cobro), true, 'D037 sigue proponiendo pausar por defecto, sin ratificar');

-- Sin comprobantes: todo se reclama.
select is(pg_temp.en_pausa('9e270000-0000-4000-8000-0000000000e1'), false, 'sin revisión el cargo se reclama');
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000101'), null, 'y el recordatorio sale');

-- Comprobante en revisión que paga el cargo de Mateo.
select pg_temp.enviar(1, 'cargos', '[{"cargo_id":"9e270000-0000-4000-8000-0000000000e1","importe_centavos":6000}]');
select is(pg_temp.en_pausa('9e270000-0000-4000-8000-0000000000e1'), true, 'pausar: el cargo en revisión no se planifica');
select is(pg_temp.en_pausa('9e270000-0000-4000-8000-0000000000e2'), false, 'pausar: el de Lucía, sin propuesta, sí');
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000101'), 'esperar', 'pausar: el recordatorio del cargo en revisión espera en la cola');
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000102'), null, 'pausar: el de fecha sale porque queda Lucía por pagar');
select is(pg_temp.vista(), 6000, 'pausar: el recordatorio del portal reclama solo los MXN 60 de Lucía');
select ok(pg_temp.texto() like '%$60.00%', 'pausar: y su texto también');

-- Configuración alternativa de D037: recordar aunque haya revisión.
update privado.politicas_cobro set pausar_reclamos = false;
select is(pg_temp.en_pausa('9e270000-0000-4000-8000-0000000000e1'), false, 'sin pausa: el cargo en revisión se planifica');
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000101'), null, 'sin pausa: el recordatorio sale');
select is(pg_temp.vista(), 12000, 'sin pausa: el recordatorio del portal reclama todo');
update privado.politicas_cobro set pausar_reclamos = true;

-- «No sé cómo repartirlo»: pausa toda la cuenta hasta clasificar.
select pg_temp.enviar(2, 'ayuda', '[]');
select is(pg_temp.en_pausa('9e270000-0000-4000-8000-0000000000e2'), true, 'pausar: una ayuda sin destino pausa también a Lucía');
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000102'), 'esperar', 'pausar: y el recordatorio por fecha espera');
select is(pg_temp.vista(), null, 'pausar: la familia sale de la vista previa de recordatorios');
select is(pg_temp.texto(), null, 'pausar: y el recordatorio ya en cola se omite al procesarse');

-- Al observar los comprobantes se vuelve a reclamar sin más.
select public.admin_observar_pago(id, 'Imagen ilegible') from public.pagos where familia_id = '9e270000-0000-4000-8000-0000000000f1' and estado = 'en_revision';
select is(pg_temp.en_pausa('9e270000-0000-4000-8000-0000000000e1'), false, 'observado: el cargo vuelve a reclamarse');
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000101'), null, 'observado: el recordatorio en espera sale');
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000102'), null, 'observado: también el de fecha');
select is(pg_temp.vista(), 12000, 'observado: el recordatorio del portal vuelve a reclamar todo');

-- La deuda se relee al despachar: pagada, no se envía aunque esté en pausa.
update public.wa_envios set referencias = array['9e270000-0000-4000-8000-0000000000e9']::uuid[] where id = '9e270000-0000-4000-8000-000000000101';
select is(pg_temp.motivo('9e270000-0000-4000-8000-000000000101'), 'deuda_saldada', 'un recordatorio de un cargo que ya no está pendiente se omite');
select ok(not has_function_privilege('authenticated', 'privado.reclamo_en_pausa(uuid, uuid)', 'execute'), 'la política no se consulta desde el navegador');

select * from finish();
rollback;
