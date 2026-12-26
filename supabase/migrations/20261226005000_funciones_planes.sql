-- HOPE TEAM V2 · Funciones · planes
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.calcular_cargo(p_asignacion uuid, p_desde date, p_hasta date, OUT tarifa_id uuid, OUT tarifa_centavos integer, OUT beneficios jsonb, OUT importe_centavos integer, OUT decision text) RETURNS record LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select * from privado.calcular_cargo(p_asignacion, p_desde, p_hasta, false) $$;

CREATE FUNCTION privado.calcular_cargo(p_asignacion uuid, p_desde date, p_hasta date, p_cobertura_parcial boolean, OUT tarifa_id uuid, OUT tarifa_centavos integer, OUT beneficios jsonb, OUT importe_centavos integer, OUT decision text) RETURNS record LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_asignacion public.matricula_planes;
  v_plan public.planes;
  v_tarifa public.tarifas;
  v_periodo daterange := daterange(p_desde, p_hasta, '[]');
  v_total integer;
  v_parciales integer;
  v_beneficio public.beneficios;
begin
  select * into v_asignacion from public.matricula_planes where id = p_asignacion;
  select * into v_plan from public.planes where id = v_asignacion.plan_id;
  select * into v_tarifa from public.tarifas
  where plan_id = v_plan.id and anulada_en is null and vigente_desde <= p_desde
  order by vigente_desde desc limit 1;
  tarifa_id := v_tarifa.id;
  tarifa_centavos := v_tarifa.importe_centavos;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'tipo', b.tipo, 'modalidad', b.modalidad, 'porcentaje', b.porcentaje,
      'importe_centavos', b.importe_centavos, 'vigente_desde', b.vigente_desde, 'vigente_hasta', b.vigente_hasta
    ) order by b.vigente_desde, b.creado_en), '[]'::jsonb),
    count(*)::integer,
    (count(*) filter (where not daterange(b.vigente_desde, b.vigente_hasta, '[]') @> v_periodo))::integer
  into beneficios, v_total, v_parciales
  from public.beneficios b
  where b.asignacion_id = p_asignacion and b.anulado_en is null
    and daterange(b.vigente_desde, b.vigente_hasta, '[]') && v_periodo;

  if not p_cobertura_parcial and not daterange(v_asignacion.vigente_desde, v_asignacion.vigente_hasta, '[]') @> v_periodo then
    decision := 'El alumno no tiene este plan durante todo el período y el prorrateo no está confirmado.';
  elsif v_plan.periodicidad = 'sin_confirmar' then
    decision := 'La frecuencia de este plan no está confirmada.';
  elsif v_plan.periodicidad = 'unica' then
    decision := 'Un plan de pago único requiere indicación manual.';
  elsif v_plan.periodicidad = 'mensual'
    and (p_desde <> date_trunc('month', p_desde)::date or p_hasta <> (date_trunc('month', p_desde) + interval '1 month - 1 day')::date) then
    decision := 'Un plan mensual se calcula por mes completo y el prorrateo no está confirmado.';
  elsif v_plan.periodicidad = 'semanal' and p_hasta - p_desde <> 6 then
    decision := 'Un plan semanal se calcula por semana completa y el prorrateo no está confirmado.';
  elsif v_tarifa.id is null then
    decision := 'El plan no tiene tarifa vigente al inicio del período.';
  elsif exists (
    select 1 from public.tarifas
    where plan_id = v_plan.id and anulada_en is null and vigente_desde > p_desde and vigente_desde <= p_hasta
  ) then
    decision := 'La tarifa cambia dentro del período y el prorrateo no está confirmado.';
  elsif v_total > 1 then
    decision := format('Hay %s beneficios en el período y la acumulación no está confirmada.', v_total);
  elsif v_parciales > 0 then
    decision := 'El beneficio no cubre todo el período y el prorrateo no está confirmado.';
  else
    importe_centavos := v_tarifa.importe_centavos;
    if v_total = 1 then
      select b.* into v_beneficio from public.beneficios b
      where b.id = (calcular_cargo.beneficios -> 0 ->> 'id')::uuid;
      importe_centavos := case v_beneficio.modalidad
        when 'porcentaje' then (v_tarifa.importe_centavos * (100 - v_beneficio.porcentaje) + 50) / 100
        when 'descuento' then greatest(0, v_tarifa.importe_centavos - v_beneficio.importe_centavos)
        else v_beneficio.importe_centavos
      end;
    end if;
    if importe_centavos = 0 then
      importe_centavos := null;
      decision := 'Con el beneficio vigente el importe es $0.00: no hace falta emitir el cargo.';
    end if;
  end if;
end;
$$;

CREATE FUNCTION privado.exigir_plan_activo(p_plan uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform 1 from public.planes where id = p_plan for share;
  if not exists (select 1 from public.planes where id = p_plan and archivado_en is null) then
    raise exception 'Elige un plan activo.' using errcode = 'P0001';
  end if;
end;
$$;

CREATE FUNCTION privado.matricula_para_acuerdo(p_alumno uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_matricula uuid;
begin
  perform privado.alumno_activo_para_cambio(p_alumno);
  select id into v_matricula from public.matriculas
  where alumno_id = p_alumno and fecha_baja is null
  order by fecha_alta
  limit 1
  for update;
  if v_matricula is null then
    raise exception 'El alumno está dado de baja. Reactívalo primero.' using errcode = 'P0001';
  end if;
  return v_matricula;
end;
$$;

CREATE FUNCTION public.admin_anular_beneficio(p_beneficio uuid, p_motivo text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_beneficio(p_beneficio));
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_fila public.beneficios;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.beneficios b join public.matriculas m on m.id = b.matricula_id
  where b.id = p_beneficio;
  if v_alumno is null then
    raise exception 'No existe ese beneficio.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.beneficios where id = p_beneficio for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese beneficio ya está anulado.' using errcode = 'P0001';
  end if;
  update public.beneficios set anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo
  where id = p_beneficio;
  perform privado.registrar('beneficio', p_beneficio, v_alumno, 'anular_beneficio',
    jsonb_build_object('tipo', v_fila.tipo, 'motivo', v_motivo), v_actor);
end;
$$;

CREATE FUNCTION public.admin_anular_plan(p_asignacion uuid, p_motivo text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_asignacion(p_asignacion));
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_fila public.matricula_planes;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id
  where mp.id = p_asignacion;
  if v_alumno is null then
    raise exception 'No existe ese plan del alumno.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.matricula_planes where id = p_asignacion for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese plan ya está anulado.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.beneficios where asignacion_id = p_asignacion and anulado_en is null
  ) then
    raise exception 'Anula primero los beneficios asociados a este plan.' using errcode = 'P0001';
  end if;
  update public.matricula_planes set anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo
  where id = p_asignacion;
  perform privado.registrar('matricula_plan', p_asignacion, v_alumno, 'anular_plan',
    jsonb_build_object('plan_id', v_fila.plan_id, 'motivo', v_motivo), v_actor);
end;
$$;

CREATE FUNCTION public.admin_anular_tarifa(p_tarifa uuid, p_motivo text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_tarifa(p_tarifa));
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_tarifa public.tarifas;
begin
  select * into v_tarifa from public.tarifas where id = p_tarifa;
  if not found then
    raise exception 'No existe esa tarifa.' using errcode = 'P0001';
  end if;
  perform 1 from public.planes where id = v_tarifa.plan_id for update;
  select * into v_tarifa from public.tarifas where id = p_tarifa for update;
  if v_tarifa.anulada_en is not null then
    raise exception 'La tarifa ya está anulada.' using errcode = 'P0001';
  end if;
  if v_tarifa.vigente_desde <= privado.hoy() then
    raise exception 'Solo se anula una tarifa que todavía no rige. Programa otra con fecha futura.' using errcode = 'P0001';
  end if;
  update public.tarifas set anulada_en = now(), anulada_por = v_actor, motivo_anulacion = v_motivo where id = p_tarifa;
  perform privado.registrar('tarifa', p_tarifa, null, 'anular',
    jsonb_build_object('plan_id', v_tarifa.plan_id, 'importe_centavos', v_tarifa.importe_centavos,
      'vigente_desde', v_tarifa.vigente_desde, 'motivo', v_motivo), v_actor);
end;
$$;

CREATE FUNCTION public.admin_archivar_plan(p_id uuid, p_archivar boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_plan(p_id));
begin
  -- Bloqueo exclusivo antes de comprobar: coordina con la asignación del plan.
  perform 1 from public.planes where id = p_id for update;
  if p_archivar and exists (
    select 1 from public.matricula_planes
    where plan_id = p_id and anulado_en is null and (vigente_hasta is null or vigente_hasta >= privado.hoy())
  ) then
    raise exception 'Hay alumnos con este plan vigente o programado. Finaliza esos planes antes de archivarlo.'
      using errcode = 'P0001';
  end if;
  update public.planes set archivado_en = case when p_archivar then now() end
  where id = p_id and (archivado_en is null) = p_archivar;
  if not found then
    raise exception 'El plan no existe o ya tiene ese estado.' using errcode = 'P0001';
  end if;
  perform privado.registrar('plan', p_id, null, case when p_archivar then 'archivar' else 'restaurar' end, '{}', v_actor);
end;
$$;

CREATE FUNCTION public.admin_asignar_plan(p_alumno uuid, p_plan uuid, p_desde date, p_hasta date DEFAULT NULL::date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_plan(p_plan));
  v_matricula uuid := privado.matricula_para_acuerdo(p_alumno);
  v_id uuid;
begin
  perform privado.exigir_plan_activo(p_plan);
  if p_desde is null then
    raise exception 'Indica desde qué fecha tiene el plan.' using errcode = 'P0001';
  end if;
  if p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha de fin no puede ser anterior al inicio.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.matricula_planes
    where matricula_id = v_matricula and plan_id = p_plan and anulado_en is null
      and daterange(vigente_desde, vigente_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    raise exception 'El alumno ya tiene este plan en esas fechas.' using errcode = 'P0001';
  end if;
  insert into public.matricula_planes (matricula_id, plan_id, vigente_desde, vigente_hasta, creado_por)
  values (v_matricula, p_plan, p_desde, p_hasta, v_actor)
  returning id into v_id;
  perform privado.registrar('matricula_plan', v_id, p_alumno, 'asignar_plan',
    jsonb_build_object('plan_id', p_plan, 'vigente_desde', p_desde, 'vigente_hasta', p_hasta), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_crear_tarifa(p_plan uuid, p_importe_centavos integer, p_desde date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_plan(p_plan));
  v_plan public.planes;
  v_id uuid;
begin
  -- Exclusivo: ordena tarifas simultáneas del mismo plan y su archivo.
  select * into v_plan from public.planes where id = p_plan for update;
  if not found or v_plan.archivado_en is not null then
    raise exception 'Elige un plan activo.' using errcode = 'P0001';
  end if;
  if p_importe_centavos is null or p_importe_centavos <= 0 or p_importe_centavos > 50000000 then
    raise exception 'El importe debe ser mayor que cero y como máximo $500,000.' using errcode = 'P0001';
  end if;
  if p_desde is null then
    raise exception 'Indica desde qué fecha rige la tarifa.' using errcode = 'P0001';
  end if;
  if p_desde < privado.hoy() then
    raise exception 'Una tarifa nueva empieza hoy o en una fecha futura.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tarifas where plan_id = p_plan and vigente_desde = p_desde and anulada_en is null) then
    raise exception 'El plan ya tiene una tarifa que empieza ese día. Anúlala antes de programar otra.' using errcode = 'P0001';
  end if;
  insert into public.tarifas (plan_id, importe_centavos, vigente_desde, creado_por)
  values (p_plan, p_importe_centavos, p_desde, v_actor)
  returning id into v_id;
  perform privado.registrar('tarifa', v_id, null, 'crear',
    jsonb_build_object('plan_id', p_plan, 'importe_centavos', p_importe_centavos, 'vigente_desde', p_desde), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_finalizar_beneficio(p_beneficio uuid, p_hasta date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_beneficio(p_beneficio));
  v_fila public.beneficios;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.beneficios b join public.matriculas m on m.id = b.matricula_id
  where b.id = p_beneficio;
  if v_alumno is null then
    raise exception 'No existe ese beneficio.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.beneficios where id = p_beneficio for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese beneficio está anulado.' using errcode = 'P0001';
  end if;
  perform privado.validar_nuevo_final(v_fila.vigente_desde, v_fila.vigente_hasta, p_hasta);
  update public.beneficios set vigente_hasta = p_hasta where id = p_beneficio;
  perform privado.registrar('beneficio', p_beneficio, v_alumno, 'finalizar_beneficio',
    jsonb_build_object('tipo', v_fila.tipo, 'hasta_anterior', v_fila.vigente_hasta, 'vigente_hasta', p_hasta), v_actor);
end;
$$;

CREATE FUNCTION public.admin_finalizar_plan(p_asignacion uuid, p_hasta date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_asignacion(p_asignacion));
  v_fila public.matricula_planes;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id
  where mp.id = p_asignacion;
  if v_alumno is null then
    raise exception 'No existe ese plan del alumno.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.matricula_planes where id = p_asignacion for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese plan está anulado.' using errcode = 'P0001';
  end if;
  perform privado.validar_nuevo_final(v_fila.vigente_desde, v_fila.vigente_hasta, p_hasta);
  if exists (
    select 1 from public.beneficios
    where asignacion_id = p_asignacion and anulado_en is null
      and (vigente_hasta is null or vigente_hasta > p_hasta)
  ) then
    raise exception 'Finaliza o anula primero los beneficios que exceden el último día del plan.' using errcode = 'P0001';
  end if;
  update public.matricula_planes set vigente_hasta = p_hasta where id = p_asignacion;
  perform privado.registrar('matricula_plan', p_asignacion, v_alumno, 'finalizar_plan',
    jsonb_build_object('plan_id', v_fila.plan_id, 'hasta_anterior', v_fila.vigente_hasta, 'vigente_hasta', p_hasta), v_actor);
end;
$$;

CREATE FUNCTION public.admin_guardar_plan(p_id uuid, p_nombre text, p_tipo text, p_periodicidad text, p_area uuid DEFAULT NULL::uuid, p_descripcion text DEFAULT NULL::text, p_solicitable boolean DEFAULT false, p_modo text DEFAULT 'aprobacion'::text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_actor uuid := (select auth.uid());
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre del plan');
  v_antes public.planes;
  v_id uuid;
begin
  if p_tipo is null or p_tipo not in ('mensualidad', 'servicio') then
    raise exception 'Elige si es una mensualidad o un servicio adicional.' using errcode = 'P0001';
  end if;
  if p_periodicidad is null or p_periodicidad not in ('mensual', 'semanal', 'unica', 'sin_confirmar') then
    raise exception 'Elige la periodicidad.' using errcode = 'P0001';
  end if;
  if p_id is not null then
    select * into v_antes from public.planes where id = p_id for update;
    if not found then
      raise exception 'No existe ese plan.' using errcode = 'P0001';
    end if;
    if v_antes.archivado_en is not null then
      raise exception 'El plan está archivado. Restáuralo antes de modificarlo.' using errcode = 'P0001';
    end if;
  end if;
  if p_id is not null and v_antes.area_id <> v_area then
    raise exception 'El plan pertenece a otra área.' using errcode = '42501';
  end if;
  if p_modo is null or p_modo not in ('directo', 'aprobacion', 'voucher') then
    raise exception 'Elige cómo se atiende la solicitud.' using errcode = 'P0001';
  end if;
  -- El voucher es del taller: un servicio de otra área abriría un trabajo y un cargo ajenos.
  if p_modo = 'voucher' and v_area <> privado.area_de_modulo('taller') then
    raise exception 'Solo los servicios del taller se atienden con voucher.' using errcode = 'P0001';
  end if;
  if length(p_descripcion) > 400 then
    raise exception 'La descripción admite hasta 400 caracteres.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.planes where lower(nombre) = lower(v_nombre) and area_id = v_area and id is distinct from p_id) then
    raise exception 'Ya existe un plan con ese nombre.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.planes (area_id, nombre, tipo, periodicidad, descripcion, solicitable, modo_solicitud)
    values (v_area, v_nombre, p_tipo, p_periodicidad, nullif(btrim(p_descripcion), ''), coalesce(p_solicitable, false), p_modo)
    returning id into v_id;
    perform privado.registrar('plan', v_id, null, 'crear',
      jsonb_build_object('nombre', v_nombre, 'tipo', p_tipo, 'periodicidad', p_periodicidad), v_actor);
  else
    if (v_antes.nombre, v_antes.tipo, v_antes.periodicidad, v_antes.descripcion, v_antes.solicitable, v_antes.modo_solicitud)
      is not distinct from (v_nombre, p_tipo, p_periodicidad, nullif(btrim(p_descripcion), ''), coalesce(p_solicitable, false), p_modo) then
      return p_id;
    end if;
    update public.planes set nombre = v_nombre, tipo = p_tipo, periodicidad = p_periodicidad,
      descripcion = nullif(btrim(p_descripcion), ''), solicitable = coalesce(p_solicitable, false), modo_solicitud = p_modo where id = p_id;
    v_id := p_id;
    perform privado.registrar('plan', v_id, null, 'corregir',
      jsonb_build_object(
        'antes', jsonb_build_object('nombre', v_antes.nombre, 'tipo', v_antes.tipo, 'periodicidad', v_antes.periodicidad),
        'despues', jsonb_build_object('nombre', v_nombre, 'tipo', p_tipo, 'periodicidad', p_periodicidad)),
      v_actor);
  end if;
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_guardar_regla_cobro(p_clave text, p_porcentaje integer, p_opcion text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_antes public.reglas_cobro;
begin
  select * into v_antes from public.reglas_cobro where clave = p_clave for update;
  if not found then
    raise exception 'No existe esa regla.' using errcode = 'P0001';
  end if;
  if p_clave = 'acumulacion_beneficios' then
    if p_porcentaje is not null or (p_opcion is not null and p_opcion not in ('no_acumula', 'acumula')) then
      raise exception 'Elige si los beneficios se acumulan.' using errcode = 'P0001';
    end if;
  elsif p_opcion is not null or (p_porcentaje is not null and p_porcentaje not between 0 and 100) then
    raise exception 'El porcentaje debe estar entre 0 y 100.' using errcode = 'P0001';
  end if;
  if (v_antes.porcentaje, v_antes.opcion) is not distinct from (p_porcentaje::smallint, p_opcion) then
    return;
  end if;
  update public.reglas_cobro
  set porcentaje = p_porcentaje, opcion = p_opcion, actualizado_en = now(), actualizado_por = v_actor
  where clave = p_clave;
  perform privado.registrar('regla_cobro', v_antes.id, null, 'corregir',
    jsonb_build_object('clave', p_clave,
      'antes', jsonb_build_object('porcentaje', v_antes.porcentaje, 'opcion', v_antes.opcion),
      'despues', jsonb_build_object('porcentaje', p_porcentaje, 'opcion', p_opcion)),
    v_actor);
end;
$$;

CREATE FUNCTION public.admin_registrar_beneficio(p_alumno uuid, p_plan uuid, p_tipo text, p_modalidad text, p_porcentaje integer, p_importe_centavos integer, p_motivo text, p_desde date, p_hasta date DEFAULT NULL::date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_plan(p_plan));
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_matricula uuid := privado.matricula_para_acuerdo(p_alumno);
  v_asignacion uuid;
  v_porcentaje smallint;
  v_importe integer;
  v_id uuid;
begin
  if p_tipo is null or p_tipo not in ('beca', 'hermanos', 'acuerdo', 'excepcion') then
    raise exception 'Elige el tipo de beneficio.' using errcode = 'P0001';
  end if;
  case p_modalidad
    when 'porcentaje' then
      if p_porcentaje is null or p_porcentaje not between 1 and 100 then
        raise exception 'El porcentaje debe estar entre 1 y 100.' using errcode = 'P0001';
      end if;
      v_porcentaje := p_porcentaje;
    when 'descuento' then
      if p_importe_centavos is null or p_importe_centavos <= 0 or p_importe_centavos > 50000000 then
        raise exception 'El descuento debe ser mayor que cero.' using errcode = 'P0001';
      end if;
      v_importe := p_importe_centavos;
    when 'precio' then
      if p_importe_centavos is null or p_importe_centavos < 0 or p_importe_centavos > 50000000 then
        raise exception 'Indica el precio acordado.' using errcode = 'P0001';
      end if;
      v_importe := p_importe_centavos;
    else
      raise exception 'Elige cómo se aplica el beneficio.' using errcode = 'P0001';
  end case;
  if p_desde is null then
    raise exception 'Indica desde qué fecha rige el beneficio.' using errcode = 'P0001';
  end if;
  if p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha de fin no puede ser anterior al inicio.' using errcode = 'P0001';
  end if;
  -- La matrícula ya está bloqueada. La asignación debe cubrir todos los días
  -- del beneficio y su identificador permanece en el historial.
  select id into v_asignacion from public.matricula_planes
  where matricula_id = v_matricula and plan_id = p_plan and anulado_en is null
    and daterange(vigente_desde, vigente_hasta, '[]') @> daterange(p_desde, p_hasta, '[]');
  if not found then
    raise exception 'El alumno no tiene ese plan durante toda la vigencia del beneficio.' using errcode = 'P0001';
  end if;
  insert into public.beneficios (asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, importe_centavos, motivo,
    vigente_desde, vigente_hasta, creado_por)
  values (v_asignacion, v_matricula, p_plan, p_tipo, p_modalidad, v_porcentaje, v_importe, v_motivo, p_desde, p_hasta, v_actor)
  returning id into v_id;
  perform privado.registrar('beneficio', v_id, p_alumno, 'registrar_beneficio',
    jsonb_build_object('plan_id', p_plan, 'asignacion_id', v_asignacion, 'tipo', p_tipo, 'modalidad', p_modalidad, 'porcentaje', v_porcentaje,
      'importe_centavos', v_importe, 'motivo', v_motivo, 'vigente_desde', p_desde, 'vigente_hasta', p_hasta),
    v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.familia_planes() RETURNS TABLE(alumno_id uuid, plan text, periodicidad text, vigente_desde date, vigente_hasta date, tarifa_centavos integer, area_id uuid, tipo text, en_pausa_hasta date) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.alumno_id, p.nombre, p.periodicidad, mp.vigente_desde, mp.vigente_hasta,
    (select t.importe_centavos from public.tarifas t
      where t.plan_id = p.id and t.anulada_en is null and t.vigente_desde <= privado.hoy()
      order by t.vigente_desde desc limit 1),
    p.area_id, p.tipo,
    (select max(x.hasta) from public.pausas_plan x where x.asignacion_id = mp.id and x.anulada_en is null and privado.hoy() between x.desde and x.hasta)
  from public.matricula_planes mp
  join public.matriculas m on m.id = mp.matricula_id
  join public.planes p on p.id = mp.plan_id
  where m.alumno_id in (select privado.alumnos_vigentes_del_usuario((select auth.uid())))
    and m.fecha_baja is null
    and mp.anulado_en is null
    and (mp.vigente_hasta is null or mp.vigente_hasta >= privado.hoy())
  order by p.tipo, p.nombre, mp.vigente_desde
$$;

CREATE FUNCTION public.tarifa_vigente(p_plan uuid, p_fecha date) RETURNS public.tarifas LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select * from public.tarifas
  where plan_id = p_plan and anulada_en is null and vigente_desde <= p_fecha
  order by vigente_desde desc
  limit 1
$$;

CREATE FUNCTION privado.area_de_plan(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select area_id from public.planes where id = p_id
$$;

CREATE FUNCTION privado.area_de_tarifa(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.area_id from public.tarifas x join public.planes p on p.id = x.plan_id where x.id = p_id
$$;

CREATE FUNCTION privado.area_de_asignacion(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.area_id from public.matricula_planes x join public.planes p on p.id = x.plan_id where x.id = p_id
$$;

CREATE FUNCTION privado.area_de_beneficio(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.area_id from public.beneficios x join public.planes p on p.id = x.plan_id where x.id = p_id
$$;

create function public.admin_pausar_plan(p_asignacion uuid, p_desde date, p_hasta date, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_asignacion(p_asignacion));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la pausa', 300);
  v_id uuid;
begin
  perform 1 from public.matricula_planes where id = p_asignacion and anulado_en is null for update;
  if not found then
    raise exception 'No existe ese plan del alumno.' using errcode = 'P0001';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception 'Revisa las fechas de la pausa.' using errcode = 'P0001';
  end if;
  begin
    insert into public.pausas_plan (asignacion_id, desde, hasta, motivo, creado_por) values (p_asignacion, p_desde, p_hasta, v_motivo, v_actor) returning id into v_id;
  exception when exclusion_violation then
    raise exception 'Ya hay una pausa en esas fechas.' using errcode = 'P0001';
  end;
  perform privado.registrar('matricula_plan', p_asignacion, null, 'pausar_plan', jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'motivo', v_motivo), v_actor);
  return v_id;
end;
$$;

create function public.admin_anular_pausa_plan(p_pausa uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_asignacion uuid := (select asignacion_id from public.pausas_plan where id = p_pausa);
  v_actor uuid := privado.exigir_area(privado.area_de_asignacion(v_asignacion));
begin
  update public.pausas_plan set anulada_en = now(), anulada_por = v_actor where id = p_pausa and anulada_en is null;
  if not found then
    raise exception 'Esa pausa no existe o ya se quitó.' using errcode = 'P0001';
  end if;
  perform privado.registrar('matricula_plan', v_asignacion, null, 'quitar_pausa', jsonb_build_object('pausa_id', p_pausa), v_actor);
end;
$$;
