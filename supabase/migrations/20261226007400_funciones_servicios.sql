-- HOPE TEAM V2 · Funciones · servicios
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

create function public.catalogo_servicios() returns table (id uuid, area_id uuid, area text, nombre text, descripcion text, periodicidad text, modo text, tarifa_centavos integer)
language sql stable security definer set search_path = '' as $$
  select p.id, p.area_id, a.nombre, p.nombre, p.descripcion, p.periodicidad, p.modo_solicitud, t.importe_centavos
  from public.planes p join public.areas_financieras a on a.id = p.area_id
  left join lateral (select importe_centavos from public.tarifas where plan_id = p.id and anulada_en is null and vigente_desde <= privado.hoy()
    order by vigente_desde desc limit 1) t on true
  where p.tipo = 'servicio' and p.solicitable and p.archivado_en is null and (t.importe_centavos is not null or p.modo_solicitud = 'voucher')
    and (select auth.uid()) is not null
  order by a.orden, p.nombre
$$;

create function public.familia_solicitar_servicio(p_familia uuid, p_alumno uuid, p_plan uuid, p_cantidad integer, p_fecha date, p_nota text, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_familia_propia(p_familia);
  v_plan public.planes;
  v_nota text := privado.texto_opcional(p_nota, 'la nota', 500);
  v_tarifa integer;
  v_previa public.solicitudes_servicio;
  v_id uuid;
  v_voucher uuid;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = p_familia for no key update;
  select * into v_previa from public.solicitudes_servicio where clave_operacion = p_clave;
  if found then
    if (v_previa.familia_id, v_previa.plan_id) is distinct from (p_familia, p_plan) then
      perform privado.clave_reutilizada();
    end if;
    return v_previa.id;
  end if;
  select * into v_plan from public.planes where id = p_plan and tipo = 'servicio' and solicitable and archivado_en is null for share;
  if not found then
    raise exception 'Ese servicio no está disponible.' using errcode = 'P0001';
  end if;
  if p_cantidad is null or p_cantidad not between 1 and 20 then
    raise exception 'Elige entre 1 y 20.' using errcode = 'P0001';
  end if;
  if p_fecha is not null and p_fecha < privado.hoy() then
    raise exception 'La fecha ya pasó.' using errcode = 'P0001';
  end if;
  if p_alumno is not null and p_alumno not in (select fa.alumno_id from public.familia_alumnos fa where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)) then
    raise exception 'Ese alumno no está en tu cuenta.' using errcode = '42501';
  end if;
  if v_plan.periodicidad <> 'unica' and p_alumno is null then
    raise exception 'Elige para quién es el servicio.' using errcode = 'P0001';
  end if;
  perform privado.exigir_sin_vencidos(p_familia, v_plan.area_id);
  select importe_centavos into v_tarifa from public.tarifas where plan_id = p_plan and anulada_en is null and vigente_desde <= privado.hoy() order by vigente_desde desc limit 1;
  if v_tarifa is null and v_plan.modo_solicitud <> 'voucher' then
    raise exception 'Ese servicio no tiene precio vigente.' using errcode = 'P0001';
  end if;
  insert into public.solicitudes_servicio (area_id, familia_id, alumno_id, plan_id, servicio, cantidad, importe_centavos, fecha_deseada, nota, creado_por, clave_operacion)
  values (v_plan.area_id, p_familia, p_alumno, p_plan, v_plan.nombre, p_cantidad, v_tarifa * p_cantidad, p_fecha, v_nota, v_actor, p_clave) returning id into v_id;
  perform privado.registrar('solicitud', v_id, p_alumno, 'solicitar_servicio', jsonb_build_object('servicio', v_plan.nombre, 'cantidad', p_cantidad), v_actor);
  if v_plan.modo_solicitud = 'voucher' then
    v_voucher := privado.crear_voucher(p_familia, p_alumno, null, p_plan, 'servicio_especial', v_plan.nombre, coalesce(v_nota, v_plan.descripcion, v_plan.nombre), p_fecha, v_actor, md5(p_clave::text || ':voucher')::uuid);
    update public.solicitudes_servicio set estado = 'aprobada', voucher_id = v_voucher, resuelta_por = v_actor, resuelta_en = now() where id = v_id;
  elsif v_plan.modo_solicitud = 'directo' and v_plan.periodicidad = 'unica' then
    perform privado.aprobar_solicitud(v_id, null, v_actor);
  end if;
  return v_id;
end;
$$;

create function privado.aprobar_solicitud(p_solicitud uuid, p_desde date, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_s public.solicitudes_servicio;
  v_plan public.planes;
  v_cargo uuid;
  v_asignacion uuid;
begin
  select * into v_s from public.solicitudes_servicio where id = p_solicitud for update;
  select * into v_plan from public.planes where id = v_s.plan_id;
  if v_plan.periodicidad = 'unica' then
    v_cargo := privado.cargo_de_cuenta(v_s.area_id, 'servicio', v_s.familia_id,
      left(v_s.servicio || case when v_s.cantidad > 1 then ' × ' || v_s.cantidad else '' end
        || coalesce(' · ' || (select nombres from public.alumnos where id = v_s.alumno_id), ''), 120),
      v_s.importe_centavos, coalesce(v_s.fecha_deseada, privado.hoy()), 'Servicio solicitado', null, p_solicitud, p_actor, md5(p_solicitud::text || ':cargo')::uuid);
  else
    -- Recurrente: se vuelve un plan del alumno y lo cobra la misma emisión automática.
    v_asignacion := public.admin_asignar_plan(v_s.alumno_id, v_s.plan_id, coalesce(p_desde, v_s.fecha_deseada, privado.hoy()), null);
  end if;
  update public.solicitudes_servicio set estado = 'aprobada', cargo_id = v_cargo, asignacion_id = v_asignacion, resuelta_por = p_actor, resuelta_en = now() where id = p_solicitud;
end;
$$;

create function public.admin_resolver_solicitud(p_solicitud uuid, p_aprobar boolean, p_motivo text, p_desde date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_s public.solicitudes_servicio;
  v_actor uuid := privado.exigir_area((select area_id from public.solicitudes_servicio where id = p_solicitud));
begin
  perform 1 from public.familias where id = (select familia_id from public.solicitudes_servicio where id = p_solicitud) for no key update;
  select * into v_s from public.solicitudes_servicio where id = p_solicitud for update;
  if not found then
    raise exception 'No existe esa solicitud.' using errcode = 'P0001';
  end if;
  if v_s.estado <> 'solicitada' then
    raise exception 'La solicitud ya se atendió.' using errcode = 'P0001';
  end if;
  if p_aprobar then
    perform privado.aprobar_solicitud(p_solicitud, p_desde, v_actor);
  else
    update public.solicitudes_servicio set estado = 'rechazada', motivo = privado.texto_requerido(p_motivo, 'el motivo', 300), resuelta_por = v_actor, resuelta_en = now() where id = p_solicitud;
  end if;
  perform privado.registrar('solicitud', p_solicitud, v_s.alumno_id, case when p_aprobar then 'aprobar_solicitud' else 'rechazar_solicitud' end, jsonb_build_object('motivo', p_motivo), v_actor);
end;
$$;

create function public.familia_cancelar_solicitud(p_solicitud uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.solicitudes_servicio set estado = 'cancelada', resuelta_por = (select auth.uid()), resuelta_en = now()
  where id = p_solicitud and estado = 'solicitada' and familia_id in (select privado.familias_vigentes_del_usuario());
  if not found then
    raise exception 'La solicitud ya se atendió o no es tuya.' using errcode = 'P0001';
  end if;
end;
$$;
