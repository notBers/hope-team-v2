-- T027 (PR D): los recordatorios de cobro respetan la pausa de reclamos de
-- D037 (privado.politicas_cobro.pausar_reclamos, por defecto verdadero y sin
-- ratificar). No cambia la política ni su valor.
--
-- · Planificación y simulación: cada cargo de servicio_wa_hechos indica si su
--   reclamo está en pausa. El planificador omite o recorta lo pausado.
-- · Despacho: antes de enviar, wa_motivo_omision vuelve a leer la pausa. Si
--   todo lo reclamado está en revisión, el envío espera en la cola.
-- · Recordatorios del portal (avisos, T010): la vista previa, la cola y el
--   texto entregado cuentan solo lo pendiente que no está en pausa.
--
-- Con pausar_reclamos = falso, reclamo_en_pausa devuelve falso y el
-- comportamiento es el anterior. Reversión: restaurar las dos funciones de
-- 20261231000000_whatsapp.sql y las tres de 20261213000000_avisos.sql, y
-- borrar privado.pendiente_reclamable.

CREATE OR REPLACE FUNCTION public.servicio_wa_hechos(p_desde timestamp with time zone, p_hasta timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with fam as (
    select f.id, f.nombre from public.familias f where f.archivado_en is null
  ),
  alumnos as (
    select fa.familia_id, a.id, a.nombres, a.categoria_id,
      coalesce((
        select jsonb_agg(ag.grupo_id) from public.matriculas m
        join public.asignaciones_grupo ag on ag.matricula_id = m.id and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
        where m.alumno_id = a.id and m.fecha_baja is null
      ), '[]') as grupos,
      exists (select 1 from public.matriculas m where m.alumno_id = a.id and m.fecha_baja is null) as matriculado
    from public.familia_alumnos fa
    join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
    where public.vinculo_vigente(fa.vigente_desde, fa.revocado_en) and fa.familia_id in (select id from fam)
  )
  select jsonb_build_object(
    'familias', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'nombre', f.nombre,
        'alumnos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', split_part(a.nombres, ' ', 1),
          'categoria', a.categoria_id, 'grupos', a.grupos) order by a.nombres)
          from alumnos a where a.familia_id = f.id and a.matriculado), '[]'),
        'contactos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'telefono', c.telefono,
          'finalidades', (select coalesce(jsonb_agg(x.f), '[]') from unnest(array['cobros', 'agenda', 'tienda', 'consultas']) x(f)
            where privado.wa_consentido(c.id, x.f))) order by c.verificado_en)
          from public.wa_contactos c where c.familia_id = f.id and privado.wa_contacto_vigente(c.id)), '[]'),
        'cargos', coalesce((select jsonb_agg(jsonb_build_object('id', p.cargo_id, 'alumno', p.alumno_id, 'vence', p.vence_el, 'saldo', p.saldo,
          'en_pausa', privado.reclamo_en_pausa(f.id, p.cargo_id)))
          from privado.wa_cargos_pendientes(f.id) p), '[]'),
        'a_favor', privado.wa_a_favor(f.id),
        'pedidos', coalesce((select jsonb_agg(jsonb_build_object('id', pe.id, 'numero', pe.numero, 'total', pe.total_centavos,
          'confirmado_en', pe.confirmado_en))
          from public.pedidos pe where pe.familia_id = f.id and pe.estado = 'confirmado'
            and pe.confirmado_en between p_desde - interval '2 days' and p_hasta), '[]'),
        'pagos', coalesce((select jsonb_agg(jsonb_build_object('id', pa.id, 'estado', pa.estado, 'revisado_en', pa.revisado_en,
          'importe', coalesce(pa.importe_centavos, pa.importe_declarado_centavos), 'recibo', pa.recibo_numero, 'fecha', pa.fecha_pago))
          from public.pagos pa where pa.familia_id = f.id and pa.estado in ('validado', 'observado')
            and pa.revisado_en between p_desde - interval '2 days' and p_hasta), '[]')
      ) order by f.nombre, f.id)
      from fam f
    ), '[]'),
    'sesiones', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'tipo', s.tipo, 'grupo', s.grupo_id, 'titulo', s.titulo,
        'inicio', s.inicio, 'estado', s.estado, 'version', s.version, 'actualizado_en', s.actualizado_en,
        'lugar', (select c.nombre from public.canchas c where c.id = s.cancha_id),
        'cambios', coalesce((select jsonb_agg(jsonb_build_object('accion', h.accion, 'en', h.creado_en) order by h.id)
          from public.sesion_historial h where h.sesion_id = s.id and h.accion in ('modificar', 'cancelar')
            and h.creado_en between p_desde - interval '2 days' and p_hasta), '[]')
      ) order by s.inicio, s.id)
      from public.sesiones s
      where s.grupo_id is not null
        and (s.inicio between p_desde - interval '2 days' and p_hasta + interval '31 days'
          or s.actualizado_en between p_desde - interval '2 days' and p_hasta)
    ), '[]')
  )
$function$;

CREATE OR REPLACE FUNCTION privado.wa_motivo_omision(e wa_envios, p_ahora timestamp with time zone)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_regla public.wa_reglas;
  v_plantilla public.wa_plantillas;
  v_sesion public.sesiones;
begin
  if p_ahora >= e.caduca_en then
    return 'caducado';
  end if;
  if e.regla_id is not null then
    select * into v_regla from public.wa_reglas where id = e.regla_id;
    if v_regla.estado = 'pausada' then return 'esperar'; end if;
    if v_regla.estado <> 'activa' then return 'regla_inactiva'; end if;
  end if;
  if e.contacto_id is not null then
    if not privado.wa_contacto_vigente(e.contacto_id) then return 'contacto_no_vigente'; end if;
    if not privado.wa_consentido(e.contacto_id, privado.wa_finalidad(e.proposito)) then return 'sin_consentimiento'; end if;
  end if;
  if e.plantilla_id is not null then
    select * into v_plantilla from public.wa_plantillas where id = e.plantilla_id;
    if v_plantilla.estado_meta <> 'aprobada' or v_plantilla.archivada_en is not null then return 'plantilla_no_aprobada'; end if;
  end if;
  if e.proposito = 'cobros' then
    if privado.wa_deuda_neta(e.familia_id) = 0 then return 'deuda_saldada'; end if;
    if cardinality(e.referencias) > 0 and not exists (
      select 1 from privado.wa_cargos_pendientes(e.familia_id) p where p.cargo_id = any (e.referencias)
    ) then
      return 'deuda_saldada';
    end if;
    -- D037: mientras un comprobante en revisión cubra todos los cargos que se
    -- reclaman, el mensaje espera. Al confirmar, observar o anular se vuelve a
    -- evaluar; si caduca antes, queda como caducado.
    if not exists (
      select 1 from privado.wa_cargos_pendientes(e.familia_id) p
      where (cardinality(e.referencias) = 0 or p.cargo_id = any (e.referencias))
        and not privado.reclamo_en_pausa(e.familia_id, p.cargo_id)
    ) then
      return 'esperar';
    end if;
  elsif e.proposito = 'agenda' and cardinality(e.referencias) > 0 then
    select * into v_sesion from public.sesiones where id = e.referencias[1];
    if e.unidad like '%:cancelada' then
      if v_sesion.estado <> 'cancelada' then return 'evento_restaurado'; end if;
    else
      if v_sesion.id is null or v_sesion.estado = 'cancelada' then return 'evento_cancelado'; end if;
      if e.referencia_inicio is not null and v_sesion.inicio <> e.referencia_inicio then return 'evento_cambiado'; end if;
      if v_sesion.inicio <= p_ahora and e.unidad not like '%:despues%' and e.unidad not like '%:v%' then return 'evento_pasado'; end if;
    end if;
  elsif e.proposito = 'tienda' and cardinality(e.referencias) > 0 then
    if not exists (select 1 from public.pedidos p where p.id = e.referencias[1] and p.estado = 'confirmado') then
      return 'pedido_no_listo';
    end if;
  elsif e.proposito = 'pagos' and cardinality(e.referencias) > 0 then
    if not exists (select 1 from public.pagos p where p.id = e.referencias[1]
        and p.estado = case when e.unidad like '%:observado' then 'observado' else 'validado' end) then
      return 'pago_cambiado';
    end if;
  end if;
  if not privado.wa_en_ventana(e.ventana, p_ahora) then
    return 'esperar';
  end if;
  return null;
end;
$function$;

-- ─── Recordatorios del portal (T010) ───────────────────────────────────────
-- Lo pendiente que se puede reclamar: el de pendiente_de_familia sin los
-- cargos en pausa. La vista previa, la puesta en cola y el texto que se
-- entrega lo usan, de modo que un recordatorio preparado antes de enviar un
-- comprobante se omite o reclama solo el resto al procesarse.
create function privado.pendiente_reclamable(p_familia uuid)
returns table (pendiente integer, cargos integer)
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(c.importe_centavos - privado.aplicado_a_cargo(c.id)), 0)::integer, count(*)::integer
  from public.cargos c
  where c.anulado_en is null
    and c.importe_centavos > privado.aplicado_a_cargo(c.id)
    and not privado.reclamo_en_pausa(p_familia, c.id)
    and c.alumno_id in (
      select fa.alumno_id from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      join public.familias f on f.id = fa.familia_id and f.archivado_en is null
      where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    )
$$;
revoke all on function privado.pendiente_reclamable(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_vista_previa_recordatorios()
 RETURNS TABLE(familia_id uuid, familia text, pendiente_centavos integer, cargos integer, en_cola boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_mes date := date_trunc('month', privado.hoy_quito())::date;
begin
  perform privado.exigir_administrador();
  return query
  select f.id, f.nombre, p.pendiente, p.cargos,
    exists (select 1 from public.envios e where e.clave = 'recordatorio:' || f.id || ':' || to_char(v_mes, 'YYYY-MM'))
  from public.familias f
  cross join lateral privado.pendiente_reclamable(f.id) p
  where f.archivado_en is null and p.pendiente > 0
  order by f.nombre, f.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_preparar_recordatorios(p_familias uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := privado.exigir_administrador();
  v_mes date := date_trunc('month', privado.hoy_quito())::date;
  v_familias uuid[];
  v_confirmadas uuid[] := array(select unnest(p_familias) order by 1);
  v_nuevos integer;
begin
  select array_agg(f.id order by f.id) into v_familias from public.familias f
  cross join lateral privado.pendiente_reclamable(f.id) p
  where f.archivado_en is null and p.pendiente > 0;
  if v_familias is null then
    raise exception 'Ninguna familia tiene saldo pendiente.' using errcode = 'P0001';
  end if;
  if v_confirmadas <> v_familias then
    raise exception 'Las familias con saldo cambiaron. Revisa la vista previa.' using errcode = 'P0001';
  end if;
  insert into public.envios (clave, tipo, familia_id, periodo, creado_por)
  select 'recordatorio:' || f.id || ':' || to_char(v_mes, 'YYYY-MM'), 'recordatorio', f.id, v_mes, v_actor
  from unnest(v_familias) as f(id)
  on conflict (clave) do nothing;
  get diagnostics v_nuevos = row_count;
  return v_nuevos;
end;
$function$;

CREATE OR REPLACE FUNCTION privado.texto_envio(e envios, OUT asunto text, OUT contenido text)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_aviso public.avisos;
  v_pendiente integer;
  v_familia text := (select nombre from public.familias where id = e.familia_id);
begin
  if e.tipo = 'aviso' then
    select * into v_aviso from public.avisos where id = e.aviso_id;
    asunto := v_aviso.titulo;
    contenido := v_aviso.cuerpo;
    return;
  end if;
  select p.pendiente into v_pendiente from privado.pendiente_reclamable(e.familia_id) p;
  if coalesce(v_pendiente, 0) <= 0 then
    return;
  end if;
  -- Texto provisional: el definitivo necesita la aprobación del club.
  asunto := 'Recordatorio de pago (prueba)';
  contenido := format('%s: saldo pendiente de %s. Mensaje de prueba del canal simulado.', v_familia, privado.usd(v_pendiente));
end;
$function$;
