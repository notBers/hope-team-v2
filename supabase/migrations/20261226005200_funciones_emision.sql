-- HOPE TEAM V2 · Funciones · emision
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.actor_programador() RETURNS uuid LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select '00000000-0000-4000-8000-00000000e301'::uuid $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE FUNCTION privado.candidatos_periodo(p_plan uuid, p_desde date, p_hasta date) RETURNS TABLE(alumno_id uuid, asignacion_id uuid, asignaciones integer) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.alumno_id,
    (array_agg(mp.id order by mp.vigente_desde desc, mp.id))[1],
    count(*)::integer
  from public.matricula_planes mp
  join public.matriculas m on m.id = mp.matricula_id
  where mp.plan_id = p_plan and mp.anulado_en is null
    and daterange(mp.vigente_desde, mp.vigente_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  group by m.alumno_id
$$;

CREATE FUNCTION privado.configuracion_en(p_plan uuid, p_dia date) RETURNS public.configuraciones_emision LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select * from public.configuraciones_emision
  where plan_id = p_plan and vigente_desde <= p_dia
  order by vigente_desde desc, creado_en desc, id desc
  limit 1
$$;

CREATE FUNCTION privado.crear_lote(p_origen text, p_fecha date, p_plan uuid, p_periodo date, p_actor uuid, p_clave uuid, p_area uuid DEFAULT NULL::uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_lote public.lotes_emision;
  v_id uuid;
  v_plan record;
  v_periodo record;
  v_config public.configuraciones_emision;
  v_total integer := 0;
  v_filas integer;
begin
  perform privado.exigir_clave(p_clave);
  if p_fecha is null then
    raise exception 'Indica la fecha de la emisión.' using errcode = 'P0001';
  end if;
  select * into v_lote from public.lotes_emision where clave_operacion = p_clave;
  if not found then
    begin
      insert into public.lotes_emision (area_id, origen, fecha_referencia, plan_id, periodo_desde, creado_por, clave_operacion)
      values (p_area, p_origen, p_fecha, p_plan, p_periodo, p_actor, p_clave)
      returning id into v_id;
    exception when unique_violation then
      -- Otra ejecución lo creó a la vez: se sigue con el suyo.
      select * into v_lote from public.lotes_emision where clave_operacion = p_clave;
    end;
  end if;
  if v_lote.id is not null then
    if (v_lote.origen, v_lote.fecha_referencia, v_lote.plan_id, v_lote.periodo_desde) is distinct from (p_origen, p_fecha, p_plan, p_periodo) then
      perform privado.clave_reutilizada();
    end if;
    -- Un lote manual o de recuperación repetido devuelve el mismo. El lote
    -- programado del día se amplía con los candidatos nuevos (un plan
    -- configurado o un alumno dado de alta después de la primera ejecución).
    if v_lote.origen <> 'programado' then
      return v_lote.id;
    end if;
    v_id := v_lote.id;
  end if;

  for v_plan in
    select p.id, p.periodicidad from public.planes p
    where (p_plan is null or p.id = p_plan) and (p_area is null or p.area_id = p_area) and p.periodicidad in ('mensual', 'semanal')
    order by p.id
  loop
    if p_origen = 'recuperacion' then
      select pd.desde, pd.hasta into v_periodo from privado.periodo_de(v_plan.periodicidad, p_periodo) pd;
      if v_periodo.desde <> p_periodo then
        raise exception 'El período debe empezar el % (inicio del período de este plan).', to_char(v_periodo.desde, 'DD/MM/YYYY')
          using errcode = 'P0001';
      end if;
      v_config := privado.configuracion_en(v_plan.id, v_periodo.desde);
      if v_config.id is null then
        raise exception 'El plan no tiene configuración de emisión para ese período.' using errcode = 'P0001';
      end if;
      select v_periodo.desde as desde, v_periodo.hasta as hasta, v_config.id as configuracion into v_periodo;
    else
      select * into v_periodo from privado.periodo_a_emitir(v_plan.id, p_fecha);
      continue when v_periodo.desde is null;
    end if;
    insert into public.emisiones (lote_id, plan_id, alumno_id, asignacion_id, configuracion_id, periodo_desde, periodo_hasta)
    select v_id, v_plan.id, c.alumno_id, c.asignacion_id, v_periodo.configuracion, v_periodo.desde, v_periodo.hasta
    from privado.candidatos_periodo(v_plan.id, v_periodo.desde, v_periodo.hasta) c
    order by c.alumno_id
    on conflict (alumno_id, plan_id, periodo_desde) do nothing;
    get diagnostics v_filas = row_count;
    v_total := v_total + v_filas;
  end loop;
  if v_lote.id is not null then
    if v_total > 0 then
      update public.lotes_emision set candidatos = candidatos + v_total where id = v_id;
      perform privado.registrar('lote_emision', v_id, null, 'ampliar_lote', jsonb_build_object('candidatos_nuevos', v_total), p_actor);
    end if;
    return v_id;
  end if;
  update public.lotes_emision set candidatos = v_total where id = v_id;
  perform privado.registrar('lote_emision', v_id, null, 'crear_lote',
    jsonb_build_object('origen', p_origen, 'fecha', p_fecha, 'plan_id', p_plan, 'periodo_desde', p_periodo, 'candidatos', v_total), p_actor);
  return v_id;
end;
$$;

CREATE FUNCTION privado.evaluar_emision(p_asignacion uuid, p_desde date, p_hasta date, p_configuracion uuid, p_asignaciones integer, OUT estado text, OUT motivo text, OUT cargo_id uuid, OUT importe_centavos integer, OUT emitir_desde date, OUT emitir_hasta date, OUT vence date, OUT motivo_importe text) RETURNS record LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_asig public.matricula_planes;
  v_matricula public.matriculas;
  v_alumno public.alumnos;
  v_config public.configuraciones_emision;
  v_calculo record;
  v_dias integer;
  v_cubiertos integer;
begin
  select * into v_asig from public.matricula_planes where id = p_asignacion;
  select * into v_matricula from public.matriculas where id = v_asig.matricula_id;
  select * into v_alumno from public.alumnos where id = v_matricula.alumno_id;
  select * into v_config from public.configuraciones_emision where id = p_configuracion;
  emitir_desde := greatest(p_desde, v_asig.vigente_desde);
  emitir_hasta := least(p_hasta, coalesce(v_asig.vigente_hasta, p_hasta));
  vence := greatest(p_desde + v_config.dias_vencimiento, emitir_desde);

  select c.id into cargo_id from public.cargos c
  where c.alumno_id = v_alumno.id and c.plan_id = v_asig.plan_id and c.anulado_en is null
    and daterange(c.periodo_desde, c.periodo_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  order by c.periodo_desde limit 1;
  if cargo_id is not null then
    estado := 'cubierto';
    return;
  end if;
  if v_alumno.archivado_en is not null then
    estado := 'omitido'; motivo := 'El alumno está archivado.'; return;
  end if;
  if v_alumno.estado <> 'activo' then
    estado := 'omitido'; motivo := case v_alumno.estado when 'suspendido' then 'El alumno está suspendido.' else 'El alumno está dado de baja.' end; return;
  end if;
  if exists (select 1 from public.pausas_plan x where x.asignacion_id = p_asignacion and x.anulada_en is null
    and daterange(x.desde, x.hasta, '[]') @> daterange(emitir_desde, emitir_hasta, '[]')) then
    estado := 'omitido'; motivo := 'El plan está en pausa durante el período.'; return;
  end if;
  if exists (select 1 from public.pausas_plan x where x.asignacion_id = p_asignacion and x.anulada_en is null
    and daterange(x.desde, x.hasta, '[]') && daterange(emitir_desde, emitir_hasta, '[]')) then
    estado := 'revision'; motivo := 'El plan está en pausa una parte del período: emite el importe a mano.'; return;
  end if;
  if v_matricula.fecha_baja is not null then
    estado := 'omitido'; motivo := 'La matrícula del alumno está cerrada.'; return;
  end if;
  if v_asig.anulado_en is not null then
    estado := 'omitido'; motivo := 'La asignación del plan se anuló.'; return;
  end if;
  if exists (
    select 1 from public.cargos c
    where c.alumno_id = v_alumno.id and c.plan_id = v_asig.plan_id and c.anulado_en is not null
      and daterange(c.periodo_desde, c.periodo_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    estado := 'omitido';
    motivo := 'Hay un cargo anulado en este período. Para volver a cobrarlo, emítelo a mano desde la ficha del alumno.';
    return;
  end if;
  if p_asignaciones > 1 then
    estado := 'revision'; motivo := 'El alumno tiene dos asignaciones de este plan en el período.'; return;
  end if;

  if emitir_desde = p_desde and emitir_hasta = p_hasta then
    select * into v_calculo from privado.calcular_cargo(p_asignacion, p_desde, p_hasta, false);
    if v_calculo.decision is null then
      estado := 'emitir';
      importe_centavos := v_calculo.importe_centavos;
    elsif v_calculo.importe_centavos is null and v_calculo.decision like 'Con el beneficio vigente el importe es $0.00%' then
      estado := 'beca'; importe_centavos := 0;
    else
      estado := 'revision'; motivo := v_calculo.decision;
    end if;
    return;
  end if;

  -- Período parcial.
  if v_config.parciales = 'revision' then
    estado := 'revision';
    motivo := format('El plan cubre del %s al %s, no el período completo. La configuración deja los períodos parciales para revisión.',
      to_char(emitir_desde, 'DD/MM/YYYY'), to_char(emitir_hasta, 'DD/MM/YYYY'));
    return;
  end if;
  select * into v_calculo from privado.calcular_cargo(p_asignacion, p_desde, p_hasta, true);
  if v_calculo.decision is not null and v_calculo.importe_centavos is null
    and v_calculo.decision not like 'Con el beneficio vigente el importe es $0.00%' then
    estado := 'revision'; motivo := v_calculo.decision; return;
  end if;
  v_dias := p_hasta - p_desde + 1;
  v_cubiertos := emitir_hasta - emitir_desde + 1;
  importe_centavos := (coalesce(v_calculo.importe_centavos, 0) * v_cubiertos * 2 + v_dias) / (v_dias * 2);
  if importe_centavos = 0 then
    estado := 'beca'; importe_centavos := 0; return;
  end if;
  estado := 'emitir';
  motivo_importe := format('Prorrateo automático: %s de %s días del período.', v_cubiertos, v_dias);
end;
$$;

CREATE FUNCTION privado.periodo_a_emitir(p_plan uuid, p_fecha date, OUT desde date, OUT hasta date, OUT configuracion uuid) RETURNS record LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_plan public.planes;
  v_hoy public.configuraciones_emision;
  v_config public.configuraciones_emision;
begin
  select * into v_plan from public.planes where id = p_plan;
  if v_plan.periodicidad not in ('mensual', 'semanal') or v_plan.archivado_en is not null then
    return;
  end if;
  v_hoy := privado.configuracion_en(p_plan, p_fecha + 31);
  if v_hoy.id is null then
    return;
  end if;
  select p.desde, p.hasta into desde, hasta from privado.periodo_de(v_plan.periodicidad, p_fecha + v_hoy.dias_anticipacion) p;
  v_config := privado.configuracion_en(p_plan, desde);
  if v_config.id is null or not v_config.activa or desde < v_config.inicio
    or desde - v_config.dias_anticipacion > p_fecha then
    desde := null;
    hasta := null;
    return;
  end if;
  configuracion := v_config.id;
end;
$$;

CREATE FUNCTION privado.periodo_de(p_periodicidad text, p_dia date, OUT desde date, OUT hasta date) RETURNS record LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select
    case p_periodicidad when 'mensual' then date_trunc('month', p_dia)::date else date_trunc('week', p_dia)::date end,
    case p_periodicidad when 'mensual' then (date_trunc('month', p_dia) + interval '1 month - 1 day')::date
      else (date_trunc('week', p_dia) + interval '6 days')::date end
$$;

CREATE FUNCTION privado.procesar_emisiones(p_lote uuid, p_limite integer, p_actor uuid, p_areas uuid[] DEFAULT NULL::uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_item public.emisiones;
  v_eval record;
  v_cargo uuid;
  v_saldo public.operaciones_saldo;
  v_hechos integer := 0;
  v_cuantos integer;
begin
  for v_item in
    select e.* from public.emisiones e
    where e.estado = 'pendiente' and (p_areas is null or e.plan_id in (select id from public.planes where area_id = any (p_areas)))
      and (e.lote_id = p_lote or (p_lote is null and e.lote_id in (select id from public.lotes_emision where origen = 'programado')))
    -- Distintos meses comparten alumnos. Tomarlos siempre en el mismo orden.
    order by e.alumno_id, e.lote_id, e.id
    limit least(greatest(coalesce(p_limite, 25), 1), 200)
    for update of e skip locked
  loop
    begin
      -- Bloquea alumno y matrícula como una emisión manual antes de evaluar.
      perform 1 from public.alumnos where id = v_item.alumno_id for no key update;
      select count(*)::integer into v_cuantos
      from privado.candidatos_periodo(v_item.plan_id, v_item.periodo_desde, v_item.periodo_hasta) c
      where c.alumno_id = v_item.alumno_id;
      select * into v_eval from privado.evaluar_emision(v_item.asignacion_id, v_item.periodo_desde, v_item.periodo_hasta,
        v_item.configuracion_id, greatest(v_cuantos, 1));
      if v_eval.estado = 'emitir' then
        v_cargo := privado.emitir_cargo(v_item.asignacion_id, v_eval.emitir_desde, v_eval.emitir_hasta, v_eval.vence,
          case when v_eval.motivo_importe is not null then v_eval.importe_centavos end, v_eval.motivo_importe,
          md5('emision:' || v_item.alumno_id || ':' || v_item.plan_id || ':' || v_item.periodo_desde)::uuid, p_actor);
        select * into v_saldo from public.operaciones_saldo where cargo_id = v_cargo order by creado_en desc limit 1;
        update public.emisiones set estado = 'emitido', motivo = null, cargo_id = v_cargo, importe_centavos = v_eval.importe_centavos,
          aplicado_centavos = v_saldo.aplicado_centavos, pendiente_centavos = v_saldo.pendiente_centavos,
          intentos = intentos + 1, procesado_en = now(), procesado_por = p_actor
        where id = v_item.id;
        -- La revisión de saldo (cuenta ambigua) no impide el cargo: queda en
        -- operaciones_saldo y en la ficha.
      else
        update public.emisiones set estado = v_eval.estado, motivo = v_eval.motivo, cargo_id = v_eval.cargo_id,
          importe_centavos = v_eval.importe_centavos, intentos = intentos + 1, procesado_en = now(), procesado_por = p_actor
        where id = v_item.id;
        if v_eval.estado = 'beca' then
          perform privado.registrar('emision', v_item.id, v_item.alumno_id, 'registrar_sin_cargo',
            jsonb_build_object('plan_id', v_item.plan_id, 'periodo_desde', v_item.periodo_desde, 'periodo_hasta', v_item.periodo_hasta,
              'motivo', 'Beneficio que cubre todo el importe'), p_actor);
        end if;
      end if;
    exception when others then
      update public.emisiones set estado = 'fallido', motivo = left(sqlerrm, 500), cargo_id = null,
        intentos = intentos + 1, procesado_en = now(), procesado_por = p_actor
      where id = v_item.id;
    end;
    v_hechos := v_hechos + 1;
  end loop;
  return v_hechos;
end;
$$;

CREATE FUNCTION public.admin_crear_lote_emision(p_fecha date, p_plan uuid, p_periodo date, p_clave uuid, p_area uuid DEFAULT NULL::uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(coalesce(privado.area_de_plan(p_plan), p_area));
  v_actor uuid := (select auth.uid());
begin
  if p_fecha is null or p_fecha > privado.hoy() then
    raise exception 'La fecha de la emisión es hoy o anterior.' using errcode = 'P0001';
  end if;
  if (p_plan is null) <> (p_periodo is null) then
    raise exception 'Para recuperar un período indica el plan y el inicio del período.' using errcode = 'P0001';
  end if;
  return privado.crear_lote(case when p_plan is null then 'manual' else 'recuperacion' end, p_fecha, p_plan, p_periodo, v_actor, p_clave, v_area);
end;
$$;

CREATE FUNCTION public.admin_guardar_configuracion_emision(p_plan uuid, p_vigente_desde date, p_activa boolean, p_inicio date, p_dias_anticipacion integer, p_dias_vencimiento integer, p_parciales text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_plan(p_plan));
  v_plan public.planes;
  v_inicio record;
  v_id uuid;
begin
  select * into v_plan from public.planes where id = p_plan for share;
  if not found then
    raise exception 'No existe ese plan.' using errcode = 'P0001';
  end if;
  if v_plan.archivado_en is not null then
    raise exception 'El plan está archivado. Restáuralo antes de configurarlo.' using errcode = 'P0001';
  end if;
  if v_plan.periodicidad not in ('mensual', 'semanal') then
    raise exception 'La emisión automática solo está disponible para planes mensuales o semanales.' using errcode = 'P0001';
  end if;
  if p_vigente_desde is null or p_vigente_desde < privado.hoy() then
    raise exception 'La configuración rige desde hoy o una fecha posterior.' using errcode = 'P0001';
  end if;
  if p_activa is null then
    raise exception 'Indica si la emisión automática está activa.' using errcode = 'P0001';
  end if;
  if p_inicio is null then
    raise exception 'Indica el primer período que se emite.' using errcode = 'P0001';
  end if;
  select * into v_inicio from privado.periodo_de(v_plan.periodicidad, p_inicio);
  if v_inicio.desde <> p_inicio then
    raise exception '%', case v_plan.periodicidad when 'mensual' then 'El primer período de un plan mensual empieza el día 1.'
      else 'El primer período de un plan semanal empieza un lunes.' end using errcode = 'P0001';
  end if;
  if p_dias_anticipacion is null or p_dias_anticipacion not between 0 and 31 then
    raise exception 'La anticipación va de 0 a 31 días.' using errcode = 'P0001';
  end if;
  if v_plan.periodicidad = 'semanal' and p_dias_anticipacion > 6 then
    raise exception 'En un plan semanal la anticipación va de 0 a 6 días.' using errcode = 'P0001';
  end if;
  if p_dias_vencimiento is null or p_dias_vencimiento not between 0 and 60 then
    raise exception 'El vencimiento va de 0 a 60 días desde el inicio del período.' using errcode = 'P0001';
  end if;
  if p_parciales is null or p_parciales not in ('revision', 'prorrateo') then
    raise exception 'Elige qué hacer con los períodos parciales.' using errcode = 'P0001';
  end if;
  insert into public.configuraciones_emision (plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
  values (p_plan, p_vigente_desde, p_activa, p_inicio, p_dias_anticipacion, p_dias_vencimiento, p_parciales, v_actor)
  returning id into v_id;
  perform privado.registrar('plan', p_plan, null, 'configurar_emision',
    jsonb_build_object('configuracion_id', v_id, 'vigente_desde', p_vigente_desde, 'activa', p_activa, 'inicio', p_inicio,
      'dias_anticipacion', p_dias_anticipacion, 'dias_vencimiento', p_dias_vencimiento, 'parciales', p_parciales), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_pausar_programador(p_pausado boolean, p_lote_maximo integer DEFAULT NULL::integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_general();
begin
  if p_pausado is null then
    raise exception 'Indica si el programador queda en pausa.' using errcode = 'P0001';
  end if;
  if p_lote_maximo is not null and p_lote_maximo not between 1 and 200 then
    raise exception 'El tamaño del lote va de 1 a 200.' using errcode = 'P0001';
  end if;
  update public.programador_emision
  set pausado = p_pausado, lote_maximo = coalesce(p_lote_maximo, lote_maximo), actualizado_por = v_actor, actualizado_en = now()
  where id;
  perform privado.registrar('programador_emision', '00000000-0000-4000-8000-00000000e301', null,
    case when p_pausado then 'pausar' else 'reanudar' end, jsonb_build_object('lote_maximo', p_lote_maximo), v_actor);
end;
$$;

CREATE FUNCTION public.admin_procesar_lote(p_lote uuid, p_limite integer DEFAULT 25) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if p_lote is null or not exists (select 1 from public.lotes_emision where id = p_lote) then
    raise exception 'No existe ese lote.' using errcode = 'P0001';
  end if;
  return privado.procesar_emisiones(p_lote, p_limite, v_actor, array(select privado.areas_gestionadas()));
end;
$$;

CREATE FUNCTION public.admin_reintentar_emision(p_emision uuid, p_motivo text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_emision(p_emision));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_item public.emisiones;
begin
  select * into v_item from public.emisiones where id = p_emision for update;
  if not found then
    raise exception 'No existe esa emisión.' using errcode = 'P0001';
  end if;
  if v_item.estado not in ('omitido', 'revision', 'fallido') then
    raise exception 'Solo se reintenta una emisión omitida, en revisión o fallida.' using errcode = 'P0001';
  end if;
  update public.emisiones set estado = 'pendiente', motivo = null where id = p_emision;
  perform privado.registrar('emision', p_emision, v_item.alumno_id, 'reintentar_emision',
    jsonb_build_object('estado_anterior', v_item.estado, 'motivo_anterior', v_item.motivo, 'motivo', v_motivo), v_actor);
end;
$$;

CREATE FUNCTION public.admin_vista_emision(p_fecha date, p_plan uuid DEFAULT NULL::uuid, p_periodo date DEFAULT NULL::date, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(coalesce(privado.area_de_plan(p_plan), p_area));
  v_plan record;
  v_periodo record;
  v_config public.configuraciones_emision;
  v_cand record;
  v_eval record;
  v_filas jsonb := '[]';
  v_familia uuid;
  v_familias integer;
  v_saldos jsonb := '{}';
  v_libre integer;
  v_aplicar integer;
begin
  if p_fecha is null then
    raise exception 'Indica la fecha de la emisión.' using errcode = 'P0001';
  end if;
  if (p_plan is null) <> (p_periodo is null) then
    raise exception 'Para recuperar un período indica el plan y el inicio del período.' using errcode = 'P0001';
  end if;
  for v_plan in
    select p.id, p.nombre, p.periodicidad from public.planes p
    where (p_plan is null or p.id = p_plan) and p.area_id = v_area and p.periodicidad in ('mensual', 'semanal')
    order by p.nombre, p.id
  loop
    if p_periodo is not null then
      select pd.desde, pd.hasta into v_periodo from privado.periodo_de(v_plan.periodicidad, p_periodo) pd;
      if v_periodo.desde <> p_periodo then
        raise exception 'El período debe empezar el % (inicio del período de este plan).', to_char(v_periodo.desde, 'DD/MM/YYYY')
          using errcode = 'P0001';
      end if;
      v_config := privado.configuracion_en(v_plan.id, v_periodo.desde);
      if v_config.id is null then
        raise exception 'El plan no tiene configuración de emisión para ese período.' using errcode = 'P0001';
      end if;
      select v_periodo.desde as desde, v_periodo.hasta as hasta, v_config.id as configuracion into v_periodo;
    else
      select * into v_periodo from privado.periodo_a_emitir(v_plan.id, p_fecha);
      continue when v_periodo.desde is null;
    end if;
    for v_cand in
      select c.*, a.nombres || ' ' || a.apellidos as alumno,
        (select e.estado from public.emisiones e where e.alumno_id = c.alumno_id and e.plan_id = v_plan.id
          and e.periodo_desde = v_periodo.desde) as ya_procesado
      from privado.candidatos_periodo(v_plan.id, v_periodo.desde, v_periodo.hasta) c
      join public.alumnos a on a.id = c.alumno_id
      order by a.apellidos, a.nombres, c.alumno_id
    loop
      select * into v_eval from privado.evaluar_emision(v_cand.asignacion_id, v_periodo.desde, v_periodo.hasta,
        v_periodo.configuracion, v_cand.asignaciones);
      v_aplicar := 0;
      v_familia := null;
      if v_eval.estado = 'emitir' and v_cand.ya_procesado is null then
        select (array_agg(fa.familia_id))[1], count(*)::integer into v_familia, v_familias
        from public.familia_alumnos fa join public.familias f on f.id = fa.familia_id
        where fa.alumno_id = v_cand.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en) and f.archivado_en is null;
        if v_familias = 1 then
          v_libre := coalesce((v_saldos ->> v_familia::text)::integer, (
            select coalesce(sum(p.importe_centavos - privado.aplicado_de_pago(p.id)), 0)::integer
            from public.pagos p where p.familia_id = v_familia and p.area_id = v_area and p.estado = 'validado'));
          v_aplicar := least(v_libre, v_eval.importe_centavos);
          v_saldos := v_saldos || jsonb_build_object(v_familia::text, v_libre - v_aplicar);
        else
          v_familia := null;
        end if;
      end if;
      v_filas := v_filas || jsonb_build_object(
        'plan_id', v_plan.id, 'plan', v_plan.nombre, 'alumno_id', v_cand.alumno_id, 'alumno', v_cand.alumno,
        'periodo_desde', v_periodo.desde, 'periodo_hasta', v_periodo.hasta,
        'estado', case when v_cand.ya_procesado is not null then 'ya_procesado' else v_eval.estado end,
        'estado_anterior', v_cand.ya_procesado,
        'motivo', coalesce(v_eval.motivo, v_eval.motivo_importe),
        'importe_centavos', v_eval.importe_centavos, 'vence', v_eval.vence,
        'saldo_aplicado_centavos', v_aplicar,
        'cuenta_ambigua', v_eval.estado = 'emitir' and v_familia is null);
    end loop;
  end loop;
  return jsonb_build_object(
    'fecha', p_fecha,
    'candidatos', v_filas,
    'totales', (
      select jsonb_build_object(
        'candidatos', count(*),
        'emitir', count(*) filter (where f ->> 'estado' = 'emitir'),
        'importe_centavos', coalesce(sum((f ->> 'importe_centavos')::integer) filter (where f ->> 'estado' = 'emitir'), 0),
        'saldo_aplicado_centavos', coalesce(sum((f ->> 'saldo_aplicado_centavos')::integer) filter (where f ->> 'estado' = 'emitir'), 0),
        'cubierto', count(*) filter (where f ->> 'estado' = 'cubierto'),
        'beca', count(*) filter (where f ->> 'estado' = 'beca'),
        'omitido', count(*) filter (where f ->> 'estado' = 'omitido'),
        'revision', count(*) filter (where f ->> 'estado' = 'revision'),
        'ya_procesado', count(*) filter (where f ->> 'estado' = 'ya_procesado'),
        'cuenta_ambigua', count(*) filter (where (f ->> 'cuenta_ambigua')::boolean))
      from jsonb_array_elements(v_filas) f)
  );
end;
$$;

CREATE FUNCTION public.servicio_ejecutar_programador(p_fecha date DEFAULT NULL::date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_estado public.programador_emision;
  v_fecha date := coalesce(p_fecha, privado.hoy());
  v_lote uuid;
  v_hechos integer;
begin
  -- Sin bloqueo: una pausa que llega a mitad de una ejecución vale desde la
  -- siguiente llamada, y dos ejecuciones simultáneas no se esperan.
  select * into v_estado from public.programador_emision;
  if v_estado.pausado then
    return jsonb_build_object('pausado', true, 'fecha', v_fecha);
  end if;
  v_lote := privado.crear_lote('programado', v_fecha, null, null, privado.actor_programador(),
    md5('programado:' || v_fecha::text)::uuid);
  -- Un día sin nada que emitir no deja un lote vacío en el historial; basta
  -- con la marca de la última ejecución.
  delete from public.lotes_emision l where l.id = v_lote and l.candidatos = 0
    and not exists (select 1 from public.emisiones e where e.lote_id = l.id);
  if found then
    v_lote := null;
  end if;
  v_hechos := privado.procesar_emisiones(null, v_estado.lote_maximo, privado.actor_programador());
  update public.programador_emision
  set ultima_ejecucion_en = now(), ultima_fecha_referencia = v_fecha
  where id;
  return jsonb_build_object('pausado', false, 'fecha', v_fecha, 'lote_id', v_lote, 'procesados', v_hechos,
    'pendientes', (select count(*) from public.emisiones e join public.lotes_emision l on l.id = e.lote_id
      where l.origen = 'programado' and e.estado = 'pendiente'));
end;
$$;

CREATE FUNCTION privado.area_de_emision(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.area_id from public.emisiones x join public.planes p on p.id = x.plan_id where x.id = p_id
$$;
