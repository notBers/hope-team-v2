-- HOPE TEAM V2 · Funciones · cobros
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.aplicado_a_cargo(p_cargo uuid) RETURNS integer LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select coalesce(sum(importe_centavos), 0)::integer from public.aplicaciones_pago where cargo_id = p_cargo $$;

CREATE FUNCTION privado.aplicado_de_pago(p_pago uuid) RETURNS integer LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ 
  -- Lo que ya no está disponible: aplicado a cargos y devuelto.
  select (coalesce((select sum(importe_centavos) from public.aplicaciones_pago where pago_id = p_pago), 0)
    + coalesce((select sum(importe_centavos) from public.devoluciones where pago_id = p_pago and anulada_en is null), 0))::integer
 $$;

CREATE FUNCTION privado.aplicar_destinos(p_pago uuid, p_lineas jsonb, p_clave uuid) RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_linea record;
  v_hechas uuid[] := '{}';
begin
  for v_linea in select * from privado.leer_destinos(p_lineas) order by orden loop
    v_hechas := v_hechas || public.admin_aplicar_pago(p_pago, v_linea.cargo_id, v_linea.importe,
      md5(p_clave::text || ':' || p_pago::text || ':' || v_linea.cargo_id::text)::uuid);
  end loop;
  return v_hechas;
end;
$$;

CREATE FUNCTION privado.aplicar_saldo(p_cargo uuid, p_actor uuid, p_clave uuid) RETURNS public.operaciones_saldo LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_resultado public.operaciones_saldo;
  v_responsable record;
  v_cargo public.cargos;
  v_pago record;
  v_pendiente integer;
  v_aplicado integer := 0;
  v_monto integer;
  v_detalle jsonb := '[]';
  v_aplicacion uuid;
  v_pagos uuid[] := '{}';
begin
  select * into v_resultado from public.operaciones_saldo where clave_operacion = p_clave;
  if found then
    if v_resultado.cargo_id <> p_cargo then
      perform privado.clave_reutilizada();
    end if;
    return v_resultado;
  end if;

  select * into v_responsable from privado.familia_responsable_de_cargo(p_cargo);
  if v_responsable.familia_id is not null
    and exists (select 1 from public.pagos where familia_id = v_responsable.familia_id and area_id = privado.area_de_cargo(p_cargo) and estado = 'validado') then
    -- La familia va antes que sus pagos, como al registrar, validar o cerrar.
    perform 1 from public.familias where id = v_responsable.familia_id for no key update;
    with bloqueados as (
      select id from public.pagos
      where familia_id = v_responsable.familia_id and area_id = privado.area_de_cargo(p_cargo) and estado = 'validado'
      order by id
      for update
    )
    select coalesce(array_agg(id), '{}') into v_pagos from bloqueados;
  end if;
  select * into v_cargo from public.cargos where id = p_cargo for update;
  if not found then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  if v_cargo.anulado_en is not null then
    raise exception 'El cargo está anulado.' using errcode = 'P0001';
  end if;
  -- Otro intento con la misma clave pudo confirmar mientras esperábamos.
  select * into v_resultado from public.operaciones_saldo where clave_operacion = p_clave;
  if found then
    if v_resultado.cargo_id <> p_cargo then
      perform privado.clave_reutilizada();
    end if;
    return v_resultado;
  end if;

  v_pendiente := v_cargo.importe_centavos - privado.aplicado_a_cargo(p_cargo);

  if v_responsable.familia_id is null then
    insert into public.operaciones_saldo (clave_operacion, cargo_id, estado, aplicado_centavos, pendiente_centavos, motivo, creado_por)
    values (p_clave, p_cargo, 'revision', 0, v_pendiente, v_responsable.motivo, p_actor)
    returning * into v_resultado;
    perform privado.registrar('cargo', p_cargo, v_cargo.alumno_id, 'saldo_en_revision',
      jsonb_build_object('motivo', v_responsable.motivo, 'pendiente_centavos', v_pendiente), p_actor);
    return v_resultado;
  end if;

  if v_pendiente > 0 then
    for v_pago in
      select p.id from public.pagos p
      where p.id = any (v_pagos)
      order by p.fecha_pago, p.id
    loop
      exit when v_pendiente = 0;
      -- Solo los pagos ya bloqueados: uno validado mientras se esperaba el
      -- cargo queda como saldo a favor, igual que si se validara después.
      select p.id, p.recibo_numero, p.importe_centavos - privado.aplicado_de_pago(p.id) as disponible into v_pago
      from public.pagos p where p.id = v_pago.id and p.estado = 'validado' for update;
      continue when not found or v_pago.disponible <= 0;
      v_monto := least(v_pago.disponible, v_pendiente);
      insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, origen, creado_por, clave_operacion)
      values (v_pago.id, p_cargo, v_monto, 'automatica', p_actor, md5(p_clave::text || ':' || v_pago.id::text)::uuid)
      returning id into v_aplicacion;
      perform privado.registrar('aplicacion_pago', v_aplicacion, v_cargo.alumno_id, 'aplicar_saldo',
        jsonb_build_object('pago_id', v_pago.id, 'cargo_id', p_cargo, 'recibo', v_pago.recibo_numero, 'plan_id', v_cargo.plan_id,
          'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta, 'importe_centavos', v_monto,
          'familia_id', v_responsable.familia_id), p_actor);
      v_detalle := v_detalle || jsonb_build_object('aplicacion_id', v_aplicacion, 'pago_id', v_pago.id,
        'recibo_numero', v_pago.recibo_numero, 'importe_centavos', v_monto);
      v_aplicado := v_aplicado + v_monto;
      v_pendiente := v_pendiente - v_monto;
    end loop;
  end if;

  insert into public.operaciones_saldo (clave_operacion, cargo_id, familia_id, estado, aplicado_centavos, pendiente_centavos, detalle, creado_por)
  values (p_clave, p_cargo, v_responsable.familia_id,
    case
      when v_aplicado = 0 and v_pendiente = 0 then 'pagado'
      when v_aplicado = 0 then 'sin_saldo'
      when v_pendiente = 0 then 'aplicado'
      else 'parcial'
    end,
    v_aplicado, v_pendiente, v_detalle, p_actor)
  returning * into v_resultado;
  return v_resultado;
end;
$$;

CREATE FUNCTION privado.asentar_cobro(p_pago uuid, p_cuenta uuid, p_fecha date, p_motivo text, p_clave uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_cuenta is not null then
    if p_motivo is not null then
      raise exception 'Elige una cuenta o deja el registro pendiente, no las dos cosas.' using errcode = 'P0001';
    end if;
    return public.admin_registrar_pago_en_cuenta(p_pago, p_cuenta, p_fecha, md5(p_clave::text || ':caja')::uuid);
  end if;
  if not (select asiento_pendiente from privado.politicas_cobro) then
    raise exception 'Elige la cuenta donde entró el dinero.' using errcode = 'P0001';
  end if;
  if p_motivo is null then
    raise exception 'Elige la cuenta donde entró el dinero o explica por qué queda pendiente.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

CREATE FUNCTION privado.busqueda_pago(p_familia text, p_referencia text, p_recibo bigint) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO ''
    AS $$
  select privado.texto_busqueda(concat_ws(' ', p_familia, p_referencia,
    case when p_recibo is not null then 'r-' || lpad(p_recibo::text, 6, '0') || ' ' || p_recibo::text end))
$$;

CREATE FUNCTION privado.cargo_en_corte(p_cargo uuid, p_corte date) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.cargos c
    where c.id = p_cargo and (
      c.area_id in (select privado.areas_visibles())
      or c.alumno_id in (select privado.alumnos_vigentes_del_usuario())
      or c.familia_id in (select privado.familias_vigentes_del_usuario())
      or exists (
        select 1 from public.aplicaciones_pago a
        join public.pagos p on p.id = a.pago_id
        where a.cargo_id = c.id and p.familia_id in (select privado.familias_vigentes_del_usuario())
      )
    ) and c.anulado_en is null and (p_corte is null or c.periodo_desde <= p_corte))
$$;

CREATE FUNCTION privado.cobro_repetido(p_clave uuid, p_huella text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_previa public.operaciones_cobro;
begin
  select * into v_previa from public.operaciones_cobro where clave_operacion = p_clave;
  if not found then
    return null;
  end if;
  if v_previa.huella <> p_huella then
    perform privado.clave_reutilizada();
  end if;
  return v_previa.resultado || jsonb_build_object('operacion_id', v_previa.id, 'repetido', true);
end;
$$;

CREATE FUNCTION privado.coincidencias_json(p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid, p_area uuid) RETURNS jsonb LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  perform privado.bloquear_archivo(p_huella);
  return privado.consultar_coincidencias(p_familia, p_medio, p_importe, p_fecha, p_referencia, p_huella, p_excluir, p_area);
end;
$$;

CREATE FUNCTION privado.coincidencias_pago(p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid, p_area uuid) RETURNS TABLE(pago_id uuid, motivo text, estado text, origen text, medio text, importe_centavos integer, fecha_pago date, referencia text, recibo_numero integer, otra_familia boolean, otra_area boolean) LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with dato as (select privado.normalizar_referencia(p_referencia) as referencia),
  mismo_archivo as (
    select p.id from public.pagos p where p_huella is not null and p.huella_archivo = p_huella
      and p.estado in ('en_revision', 'validado')
    union
    select p.vinculado_a from public.pagos p where p_huella is not null and p.huella_archivo = p_huella
      and p.estado = 'vinculado'
  ),
  candidatos as (
    select a.id, 1 as prioridad, 'archivo' as motivo from mismo_archivo a
    union all
    select p.id, 2, 'referencia' from public.pagos p, dato d
    where p.familia_id = p_familia and p.area_id = p_area and p.referencia_normalizada = d.referencia and p.medio = p_medio
      and coalesce(p.importe_centavos, p.importe_declarado_centavos) = p_importe
    union all
    select p.id, 3, 'fecha_importe' from public.pagos p, dato d
    where p.familia_id = p_familia and p.area_id = p_area and p.medio = 'transferencia' and p_medio = 'transferencia' and p.fecha_pago = p_fecha
      and coalesce(p.importe_centavos, p.importe_declarado_centavos) = p_importe
      and (p.referencia_normalizada is null or d.referencia is null)
  ),
  unicos as (select distinct on (id) id, motivo from candidatos order by id, prioridad)
  select p.id, u.motivo, p.estado, p.origen, p.medio, coalesce(p.importe_centavos, p.importe_declarado_centavos),
    p.fecha_pago, p.referencia, p.recibo_numero, p.familia_id <> p_familia, p.area_id <> p_area
  from unicos u join public.pagos p on p.id = u.id
  where p.estado in ('en_revision', 'validado') and p.id is distinct from p_excluir
  order by p.registrado_en, p.id
$$;

CREATE FUNCTION privado.comprobar_operacion_cobro() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_aplicado bigint;
  v_liberado bigint;
begin
  select coalesce(sum(a.importe_centavos) filter (where a.importe_centavos > 0), 0),
    coalesce(-sum(a.importe_centavos) filter (where a.importe_centavos < 0), 0)
  into v_aplicado, v_liberado
  from public.operacion_cobro_aplicaciones o join public.aplicaciones_pago a on a.id = o.aplicacion_id
  where o.operacion_id = new.id;
  if (v_aplicado, v_liberado) is distinct from (new.aplicado_centavos::bigint, new.liberado_centavos::bigint) then
    raise exception 'La operación no coincide con sus aplicaciones.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

CREATE FUNCTION privado.comprobar_propuesta() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.lineas_centavos <> (select coalesce(sum(importe_centavos), 0) from public.propuesta_lineas where propuesta_id = new.id)
    or not exists (select 1 from public.pagos where id = new.pago_id and origen = 'familia'
      and importe_declarado_centavos = new.declarado_centavos) then
    raise exception 'La distribución propuesta no coincide con el comprobante.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

CREATE FUNCTION privado.concepto_pago(p_pago public.pagos) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select left(format('Pago %s · %s', 'R-' || lpad(p_pago.recibo_numero::text, 6, '0'), f.nombre), 120)
  from public.familias f where f.id = p_pago.familia_id
$$;

CREATE FUNCTION privado.confirmar_coincidencia(p_pago uuid, p_motivo text, p_coincidencias jsonb, p_actor uuid) RETURNS void LANGUAGE sql
    SET search_path TO ''
    AS $$
  insert into public.pagos_confirmaciones (pago_id, motivo, coincide_con, confirmado_por)
  select p_pago, p_motivo, array(select (e ->> 'id')::uuid from jsonb_array_elements(p_coincidencias) e), p_actor
  where p_motivo is not null
$$;

CREATE FUNCTION privado.consultar_coincidencias(p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid, p_area uuid) RETURNS jsonb LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.pago_id, 'motivo', c.motivo, 'estado', c.estado, 'origen', c.origen, 'medio', c.medio,
    'importe_centavos', case when not c.otra_area then c.importe_centavos end, 'fecha_pago', c.fecha_pago,
    'referencia', case when not c.otra_area then c.referencia end, 'recibo_numero', case when not c.otra_area then c.recibo_numero end,
    'otra_familia', c.otra_familia, 'otra_area', c.otra_area)), '[]'::jsonb)
  from privado.coincidencias_pago(p_familia, p_medio, p_importe, p_fecha, p_referencia, p_huella, p_excluir, p_area) c
$$;

CREATE FUNCTION privado.cubierto_en(p_cargo uuid) RETURNS timestamp with time zone LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select min(x.creado_en) from (
    select a.creado_en, c.importe_centavos,
      sum(a.importe_centavos) over (order by a.creado_en, a.importe_centavos < 0, a.id) as acumulado
    from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id
    where a.cargo_id = p_cargo
  ) x
  where x.acumulado >= x.importe_centavos
$$;

CREATE FUNCTION privado.efectos_anulacion(p_pago uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with vigentes as (
    select a.id, a.cargo_id, a.importe_centavos, a.origen, c.plan_nombre, c.periodo_desde, c.periodo_hasta,
      c.importe_centavos as cargo_importe, privado.aplicado_a_cargo(c.id) as cargo_aplicado,
      coalesce(al.nombres || ' ' || al.apellidos, privado.etiqueta_origen(c.origen)) as alumno
    from public.aplicaciones_pago a
    join public.cargos c on c.id = a.cargo_id
    left join public.alumnos al on al.id = c.alumno_id
    where a.pago_id = p_pago and a.corrige_id is null
      and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
  ),
  caja as (
    select m.id, m.cuenta_id, cf.nombre as cuenta, cf.archivado_en is not null as archivada, m.fecha, m.importe_centavos
    from public.movimientos_financieros m
    join public.cuentas_financieras cf on cf.id = m.cuenta_id
    where m.pago_id = p_pago and m.revierte_id is null
      and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id)
  )
  select jsonb_build_object(
    'aplicaciones', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'cargo_id', cargo_id, 'importe_centavos', importe_centavos, 'origen', origen, 'alumno', alumno,
        'plan', plan_nombre, 'periodo_desde', periodo_desde, 'periodo_hasta', periodo_hasta,
        'cargo_pendiente_despues', cargo_importe - cargo_aplicado + importe_centavos)
        order by periodo_desde, id) from vigentes), '[]'),
    'reabierto_centavos', (select coalesce(sum(importe_centavos), 0) from vigentes),
    'caja', (select jsonb_build_object('movimiento_id', id, 'cuenta_id', cuenta_id, 'cuenta', cuenta, 'archivada', archivada,
        'fecha', fecha, 'importe_centavos', importe_centavos) from caja limit 1),
    'caja_estado', case
      when exists (select 1 from caja) then 'vigente'
      when exists (select 1 from public.movimientos_financieros m where m.pago_id = p_pago) then 'revertido'
      else 'sin_registrar'
    end,
    'saldo_a_favor_centavos', (select p.importe_centavos - privado.aplicado_de_pago(p.id) from public.pagos p where p.id = p_pago)
  )
$$;

CREATE FUNCTION privado.emitir_cargo(p_asignacion uuid, p_desde date, p_hasta date, p_vence date, p_importe_centavos integer, p_motivo text, p_clave uuid, p_actor uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := p_actor;
  v_existente public.cargos;
  v_alumno uuid;
  v_matricula uuid;
  v_asignacion public.matricula_planes;
  v_plan public.planes;
  v_calculo record;
  v_modo text;
  v_motivo text := case when p_importe_centavos is not null
    then privado.texto_requerido(p_motivo, 'el motivo del importe', 300) end;
  v_importe integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  select m.alumno_id into v_alumno
  from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id
  where mp.id = p_asignacion;
  if v_alumno is null then
    raise exception 'Elige un plan del alumno.' using errcode = 'P0001';
  end if;
  -- Bloquea alumno y matrícula: ordena emisiones y cambios de plan simultáneos.
  v_matricula := privado.matricula_para_acuerdo(v_alumno);

  select * into v_existente from public.cargos where clave_operacion = p_clave;
  if found then
    if (v_existente.asignacion_id, v_existente.periodo_desde, v_existente.periodo_hasta, v_existente.vence_el,
        case when v_existente.modo = 'manual' then v_existente.importe_centavos end, v_existente.motivo_importe)
        is distinct from (p_asignacion, p_desde, p_hasta, p_vence, p_importe_centavos, v_motivo) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;

  select * into v_asignacion from public.matricula_planes where id = p_asignacion;
  if v_asignacion.matricula_id <> v_matricula or v_asignacion.anulado_en is not null then
    raise exception 'Ese plan del alumno está anulado o pertenece a una matrícula cerrada.' using errcode = 'P0001';
  end if;
  if p_desde is null or p_hasta is null then
    raise exception 'Indica el período del cargo.' using errcode = 'P0001';
  end if;
  if p_hasta < p_desde then
    raise exception 'El período termina antes de empezar.' using errcode = 'P0001';
  end if;
  if p_hasta - p_desde > 366 then
    raise exception 'El período no puede superar un año.' using errcode = 'P0001';
  end if;
  if p_vence is null or p_vence < p_desde then
    raise exception 'El vencimiento debe ser el primer día del período o posterior.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.cargos
    where alumno_id = v_alumno and plan_id = v_asignacion.plan_id and anulado_en is null
      and daterange(periodo_desde, periodo_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    raise exception 'Este plan ya tiene un cargo en ese período.' using errcode = 'P0001';
  end if;

  select * into v_calculo from privado.calcular_cargo(p_asignacion, p_desde, p_hasta);
  if p_importe_centavos is null then
    if v_calculo.decision is not null then
      raise exception '% Indica el importe y el motivo.', v_calculo.decision using errcode = 'P0001';
    end if;
    v_modo := 'calculado';
    v_importe := v_calculo.importe_centavos;
  else
    if p_importe_centavos <= 0 or p_importe_centavos > 50000000 then
      raise exception 'El importe debe ser mayor que cero y como máximo $500,000.' using errcode = 'P0001';
    end if;
    v_modo := 'manual';
    v_importe := p_importe_centavos;
  end if;

  select * into v_plan from public.planes where id = v_asignacion.plan_id;
  insert into public.cargos (area_id, matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta,
    vence_el, tarifa_id, tarifa_centavos, beneficios, modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
  values (v_plan.area_id, v_matricula, v_alumno, p_asignacion, v_plan.id, v_plan.nombre, p_desde, p_hasta,
    p_vence, v_calculo.tarifa_id, v_calculo.tarifa_centavos, v_calculo.beneficios, v_modo, v_motivo, v_importe, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('cargo', v_id, v_alumno, 'emitir_cargo',
    jsonb_build_object('plan_id', v_plan.id, 'periodo_desde', p_desde, 'periodo_hasta', p_hasta, 'vence_el', p_vence,
      'importe_centavos', v_importe, 'modo', v_modo, 'motivo', v_motivo), v_actor);
  perform privado.aplicar_saldo(v_id, v_actor, p_clave);
  return v_id;
end;
$$;

CREATE FUNCTION privado.estado_destinos(p_familia uuid, p_area uuid, p_cargos uuid[], p_excluir_pago uuid) RETURNS TABLE(cargo_id uuid, importe_centavos integer, aplicado_centavos integer, pendiente_centavos integer, en_revision_otros_centavos integer, estado text) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with alcance as (
    select c.id from public.cargos c where c.id = any (p_cargos)
    union
    select c.id from public.familia_alumnos fa join public.cargos c on c.alumno_id = fa.alumno_id
    where p_cargos is null and fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
      and c.anulado_en is null and c.area_id = p_area
    union
    select c.id from public.cargos c where p_cargos is null and c.familia_id = p_familia and c.anulado_en is null and c.area_id = p_area
  )
  select c.id, c.importe_centavos, s.aplicado, c.importe_centavos - s.aplicado, r.total,
    case
      when not (case when c.familia_id is not null then c.familia_id = p_familia
        else exists (select 1 from public.familia_alumnos fa where fa.familia_id = p_familia and fa.alumno_id = c.alumno_id
          and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)) end) then 'sin_vinculo'
      when c.area_id is distinct from p_area then 'otra_area'
      when c.anulado_en is not null then 'anulado'
      when p.estado = 'confirmado' and not privado.reserva_vigente(p.id) then 'reserva_vencida'
      when c.importe_centavos <= s.aplicado then 'pagado'
      else 'vigente'
    end
  from alcance x
  join public.cargos c on c.id = x.id
  left join public.pedidos p on p.id = c.pedido_id
  cross join lateral (select coalesce(sum(a.importe_centavos), 0)::integer as aplicado
    from public.aplicaciones_pago a where a.cargo_id = c.id) s
  cross join lateral (select least(coalesce(sum(l.importe_centavos), 0), 2147483647)::integer as total
    from public.propuesta_lineas l join public.propuestas_pago pr on pr.id = l.propuesta_id
    join public.pagos g on g.id = pr.pago_id
    where l.cargo_id = c.id and g.estado = 'en_revision' and g.id is distinct from p_excluir_pago) r
  where p_cargos is not null or c.importe_centavos > s.aplicado
$$;

CREATE FUNCTION privado.exigir_cierre_propuesta() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.propuestas_pago where pago_id = new.id)
    and not exists (select 1 from public.operaciones_cobro where pago_id = new.id and tipo = 'comprobante') then
    raise exception 'Este comprobante tiene una distribución propuesta. Revísala y confirma todo junto.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

CREATE FUNCTION privado.exigir_confirmacion(p_coincidencias jsonb, p_motivo text) RETURNS text LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_motivo text := nullif(regexp_replace(trim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), '');
begin
  if jsonb_array_length(p_coincidencias) = 0 then
    return null;
  end if;
  if v_motivo is null then
    raise exception 'Hay un pago parecido de esta familia. Revisa si es el mismo abono antes de continuar.'
      using errcode = 'HTM01', detail = p_coincidencias::text;
  end if;
  if length(v_motivo) > 300 then
    raise exception 'Usa como máximo 300 caracteres en el motivo.' using errcode = 'P0001';
  end if;
  return v_motivo;
end;
$$;

CREATE FUNCTION privado.exigir_cuenta_para_pago(p_cuenta public.cuentas_financieras, p_pago public.pagos) RETURNS void LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  if p_cuenta.area_id <> p_pago.area_id then
    raise exception 'Esa cuenta es de otra área. Elige una cuenta del área que recibió el pago.' using errcode = 'P0001';
  end if;
  if p_pago.medio = 'nota_credito' then
    raise exception 'Una nota de crédito no mueve dinero: no entra en caja ni banco.' using errcode = 'P0001';
  end if;
  if p_pago.medio = 'efectivo' and p_cuenta.tipo <> 'caja' then
    raise exception 'Un pago en efectivo se registra en una caja.' using errcode = 'P0001';
  end if;
  if p_pago.medio = 'transferencia' and p_cuenta.tipo <> 'banco' then
    raise exception 'Una transferencia se registra en una cuenta bancaria.' using errcode = 'P0001';
  end if;
end;
$$;

CREATE FUNCTION privado.exigir_destinos(p_familia uuid, p_area uuid, p_lineas jsonb, p_excluir_pago uuid, p_liberadas uuid[] DEFAULT '{}'::uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cargos uuid[];
  v_cambios jsonb;
begin
  select coalesce(array_agg(l.cargo_id), '{}') into v_cargos from privado.leer_destinos(p_lineas) l;
  perform 1 from public.cargos
  where id = any (v_cargos) or id in (select a.cargo_id from public.aplicaciones_pago a where a.id = any (p_liberadas))
  order by id for update;
  if exists (select 1 from privado.leer_destinos(p_lineas) l where l.pendiente is null) then
    raise exception 'Falta el saldo revisado de cada cargo. Recarga la página.' using errcode = 'P0001';
  end if;
  -- Consulta posterior al bloqueo: ve lo que confirmó quien iba delante.
  select jsonb_agg(jsonb_build_object('cargo_id', l.cargo_id, 'importe_centavos', l.importe,
    'motivo', case
      when e.cargo_id is null then 'inexistente'
      when e.estado not in ('vigente', 'pagado') then e.estado
      when e.pendiente_centavos <> l.pendiente then 'saldo'
      when e.en_revision_otros_centavos <> l.en_revision_otros then 'otro_comprobante'
      else 'excede'
    end,
    'antes', jsonb_build_object('pendiente_centavos', l.pendiente, 'en_revision_otros_centavos', l.en_revision_otros),
    'ahora', jsonb_build_object('pendiente_centavos', case when e.estado in ('vigente', 'pagado') then e.pendiente_centavos else 0 end,
      'en_revision_otros_centavos', coalesce(e.en_revision_otros_centavos, 0), 'estado', coalesce(e.estado, 'inexistente')))
    order by l.orden)
  into v_cambios
  from privado.leer_destinos(p_lineas) l
  left join privado.estado_destinos(p_familia, p_area, v_cargos, p_excluir_pago) e on e.cargo_id = l.cargo_id
  left join lateral (select coalesce(sum(a.importe_centavos), 0)::integer as total from public.aplicaciones_pago a
    where a.id = any (p_liberadas) and a.cargo_id = l.cargo_id) lib on true
  where e.cargo_id is null
    or e.estado not in ('vigente', 'pagado')
    or e.pendiente_centavos <> l.pendiente
    or e.en_revision_otros_centavos <> l.en_revision_otros
    or l.importe > e.pendiente_centavos + lib.total;
  if v_cambios is not null then
    raise exception 'La cuenta cambió desde que la revisaste. No se confirmó nada: revisa los cargos señalados.'
      using errcode = 'HTM02', detail = v_cambios::text;
  end if;
end;
$$;

CREATE FUNCTION privado.exigir_pago_validado_aplicacion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.importe_centavos > 0 and not exists (
    select 1 from public.pagos where id = new.pago_id and estado = 'validado'
  ) then
    raise exception 'Solo se aplica un pago validado.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

CREATE FUNCTION privado.exigir_reparto(p_recibido integer, p_credito integer, p_lineas jsonb) RETURNS integer LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_aplicar bigint;
begin
  perform privado.importe_movimiento(p_recibido);
  if p_credito is null or p_credito < 0 then
    raise exception 'Indica cuánto queda como saldo a favor, aunque sea cero.' using errcode = 'P0001';
  end if;
  select coalesce(sum(l.importe), 0) into v_aplicar from privado.leer_destinos(p_lineas) l;
  if v_aplicar + p_credito <> p_recibido then
    raise exception 'La distribución suma % y se recibieron %. Ajusta los importes o el saldo a favor.',
      privado.mxn(least(v_aplicar + p_credito, 2147483647)::integer), privado.mxn(p_recibido) using errcode = 'P0001';
  end if;
  return v_aplicar;
end;
$$;

CREATE FUNCTION privado.familia_responsable_de_cargo(p_cargo uuid, OUT familia_id uuid, OUT motivo text) RETURNS record LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_familias uuid[];
begin
  -- Un cargo de tienda, taller, servicio o manual pertenece a la cuenta que lo pidió.
  select array[c.familia_id] into v_familias
  from public.cargos c join public.familias f on f.id = c.familia_id
  where c.id = p_cargo and c.familia_id is not null and f.archivado_en is null;
  if found then
    familia_id := v_familias[1];
    return;
  end if;
  select array_agg(distinct fa.familia_id) into v_familias
  from public.cargos c
  join public.familia_alumnos fa on fa.alumno_id = c.alumno_id
  join public.familias f on f.id = fa.familia_id
  where c.id = p_cargo
    and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    and f.archivado_en is null;
  if coalesce(cardinality(v_familias), 0) = 0 then
    motivo := 'El alumno no tiene una familia vigente: no hay saldo a favor que aplicar.';
  elsif cardinality(v_familias) > 1 then
    motivo := 'El alumno pertenece a más de una familia: elige a mano qué pago aplicar.';
  else
    familia_id := v_familias[1];
  end if;
end;
$$;

CREATE FUNCTION privado.guardar_cobro(p_operacion public.operaciones_cobro, p_aplicaciones uuid[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_id uuid := gen_random_uuid();
  v_pago public.pagos;
  v_resultado jsonb;
begin
  select * into v_pago from public.pagos where id = p_operacion.pago_id;
  v_resultado := jsonb_strip_nulls(jsonb_build_object(
    'tipo', p_operacion.tipo, 'familia_id', p_operacion.familia_id, 'pago_id', p_operacion.pago_id,
    'recibo_numero', v_pago.recibo_numero, 'pago_vinculado_id', p_operacion.pago_vinculado_id,
    'recibido_centavos', p_operacion.recibido_centavos, 'aplicado_centavos', p_operacion.aplicado_centavos,
    'liberado_centavos', p_operacion.liberado_centavos, 'credito_centavos', p_operacion.credito_centavos,
    'movimiento_id', p_operacion.movimiento_id, 'asiento_pendiente', p_operacion.motivo_sin_asiento is not null))
    || jsonb_build_object('aplicaciones', (select coalesce(jsonb_agg(jsonb_build_object('aplicacion_id', a.id, 'pago_id', a.pago_id,
      'recibo_numero', p.recibo_numero, 'cargo_id', a.cargo_id, 'importe_centavos', a.importe_centavos,
      'pendiente_despues_centavos', c.importe_centavos - privado.aplicado_a_cargo(c.id)) order by x.n), '[]')
      from unnest(p_aplicaciones) with ordinality x (id, n)
      join public.aplicaciones_pago a on a.id = x.id join public.pagos p on p.id = a.pago_id join public.cargos c on c.id = a.cargo_id));
  begin
    insert into public.operaciones_cobro (id, clave_operacion, huella, tipo, familia_id, area_id, pago_id, propuesta_id, pago_vinculado_id,
      recibido_centavos, credito_centavos, aplicado_centavos, liberado_centavos, movimiento_id, motivo_sin_asiento, explicacion,
      nota, resultado, creado_por)
    values (v_id, p_operacion.clave_operacion, p_operacion.huella, p_operacion.tipo, p_operacion.familia_id, p_operacion.area_id, p_operacion.pago_id,
      p_operacion.propuesta_id, p_operacion.pago_vinculado_id, p_operacion.recibido_centavos, p_operacion.credito_centavos,
      p_operacion.aplicado_centavos, coalesce(p_operacion.liberado_centavos, 0), p_operacion.movimiento_id,
      p_operacion.motivo_sin_asiento, p_operacion.explicacion, p_operacion.nota, v_resultado, p_operacion.creado_por);
  exception when unique_violation then
    -- La misma clave se usó a la vez en otra cuenta: esta operación se deshace.
    perform privado.clave_reutilizada();
  end;
  insert into public.operacion_cobro_aplicaciones (aplicacion_id, operacion_id) select x, v_id from unnest(p_aplicaciones) x;
  perform privado.registrar('operacion_cobro', v_id, null, 'cobro_' || p_operacion.tipo,
    v_resultado || jsonb_strip_nulls(jsonb_build_object('explicacion', p_operacion.explicacion, 'nota', p_operacion.nota,
      'motivo_sin_asiento', p_operacion.motivo_sin_asiento)), p_operacion.creado_por);
  return v_resultado || jsonb_build_object('operacion_id', v_id, 'repetido', false);
end;
$$;

CREATE FUNCTION privado.leer_destinos(p_lineas jsonb) RETURNS TABLE(orden integer, cargo_id uuid, importe integer, pendiente integer, en_revision_otros integer) LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  v_linea jsonb;
  v_vistos uuid[] := '{}';
begin
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then
    raise exception 'La distribución no es válida. Recarga la página.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 100 then
    raise exception 'Una distribución admite hasta 100 cargos.' using errcode = 'P0001';
  end if;
  orden := 0;
  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    orden := orden + 1;
    begin
      if jsonb_typeof(v_linea -> 'importe_centavos') is distinct from 'number'
        or coalesce(jsonb_typeof(v_linea -> 'pendiente_centavos'), 'null') not in ('number', 'null')
        or coalesce(jsonb_typeof(v_linea -> 'en_revision_otros_centavos'), 'null') not in ('number', 'null') then
        raise exception 'tipo';
      end if;
      cargo_id := (v_linea ->> 'cargo_id')::uuid;
      importe := (v_linea ->> 'importe_centavos')::integer;
      pendiente := (v_linea ->> 'pendiente_centavos')::integer;
      en_revision_otros := coalesce((v_linea ->> 'en_revision_otros_centavos')::integer, 0);
      if cargo_id is null then
        raise exception 'cargo';
      end if;
    exception when others then
      raise exception 'La distribución no es válida. Recarga la página.' using errcode = 'P0001';
    end;
    if importe < 1 or importe > 50000000 then
      raise exception 'Cada importe debe ser mayor que cero y como máximo $500,000.' using errcode = 'P0001';
    end if;
    if cargo_id = any (v_vistos) then
      raise exception 'La distribución repite un cargo.' using errcode = 'P0001';
    end if;
    v_vistos := v_vistos || cargo_id;
    return next;
  end loop;
end;
$$;

CREATE FUNCTION privado.pago_en_corte(p_pago uuid, p_corte date) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.pagos p
    where p.id = p_pago and (
      p.area_id in (select privado.areas_visibles())
      or p.familia_id in (select privado.familias_vigentes_del_usuario())
      or exists (
        select 1 from public.aplicaciones_pago a
        join public.cargos c on c.id = a.cargo_id
        where a.pago_id = p.id and c.alumno_id in (select privado.alumnos_vigentes_del_usuario())
      )
    ) and p.estado = 'validado' and (p_corte is null or p.fecha_pago <= p_corte))
$$;

CREATE FUNCTION privado.pendiente_de_familia(p_familia uuid, p_area uuid) RETURNS TABLE(pendiente integer, cargos integer) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(sum(c.importe_centavos - privado.aplicado_a_cargo(c.id)), 0)::integer, count(*)::integer
  from public.cargos c
  where c.anulado_en is null and c.area_id = p_area
    and c.importe_centavos > privado.aplicado_a_cargo(c.id)
    and (c.familia_id = p_familia or c.alumno_id in (
      select fa.alumno_id from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      join public.familias f on f.id = fa.familia_id and f.archivado_en is null
      where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    ))
$$;

CREATE FUNCTION privado.pendiente_reclamable(p_familia uuid, p_area uuid) RETURNS TABLE(pendiente integer, cargos integer) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(sum(c.importe_centavos - privado.aplicado_a_cargo(c.id)), 0)::integer, count(*)::integer
  from public.cargos c
  where c.anulado_en is null and c.area_id = p_area
    and c.importe_centavos > privado.aplicado_a_cargo(c.id)
    and not privado.reclamo_en_pausa(p_familia, c.id)
    and (c.familia_id = p_familia or c.alumno_id in (
      select fa.alumno_id from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      join public.familias f on f.id = fa.familia_id and f.archivado_en is null
      where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    ))
$$;

CREATE FUNCTION privado.reclamo_en_pausa(p_familia uuid, p_cargo uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select pausar_reclamos from privado.politicas_cobro) and (
    exists (select 1 from public.propuesta_lineas l join public.propuestas_pago pr on pr.id = l.propuesta_id
      join public.pagos p on p.id = pr.pago_id where l.cargo_id = p_cargo and p.estado = 'en_revision')
    or exists (select 1 from public.pagos p left join public.propuestas_pago pr on pr.pago_id = p.id
      where p.familia_id = p_familia and p.area_id = privado.area_de_cargo(p_cargo) and p.estado = 'en_revision' and (pr.id is null or pr.modo = 'ayuda')))
$$;

CREATE FUNCTION privado.saldo_libre(p_familia uuid, p_area uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(sum(p.importe_centavos - privado.aplicado_de_pago(p.id)), 0)::integer
  from public.pagos p where p.familia_id = p_familia and p.area_id = p_area and p.estado = 'validado'
$$;

CREATE FUNCTION privado.validar_corte(p_corte date) RETURNS date LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_corte > privado.hoy() then
    raise exception 'La fecha de corte no puede ser futura.' using errcode = 'P0001';
  end if;
  return p_corte;
end;
$$;

CREATE FUNCTION privado.validar_datos_pago(p_importe integer, p_fecha date, p_referencia text) RETURNS text LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_referencia text := nullif(regexp_replace(trim(coalesce(p_referencia, '')), '\s+', ' ', 'g'), '');
begin
  if p_importe is null or p_importe <= 0 or p_importe > 50000000 then
    raise exception 'El importe debe ser mayor que cero y como máximo $500,000.' using errcode = 'P0001';
  end if;
  if p_fecha is null then
    raise exception 'Indica la fecha del pago.' using errcode = 'P0001';
  end if;
  if p_fecha > privado.hoy() then
    raise exception 'La fecha del pago no puede ser futura.' using errcode = 'P0001';
  end if;
  if length(v_referencia) > 80 then
    raise exception 'Usa como máximo 80 caracteres en la referencia.' using errcode = 'P0001';
  end if;
  return v_referencia;
end;
$$;

CREATE FUNCTION public.admin_anular_cargo(p_cargo uuid, p_motivo text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_cargo(p_cargo));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_cargo public.cargos;
begin
  select * into v_cargo from public.cargos where id = p_cargo for update;
  if not found then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  if v_cargo.anulado_en is not null then
    raise exception 'El cargo ya está anulado.' using errcode = 'P0001';
  end if;
  if privado.aplicado_a_cargo(p_cargo) <> 0 then
    raise exception 'El cargo tiene pagos aplicados. Corrige esas aplicaciones antes de anularlo.' using errcode = 'P0001';
  end if;
  update public.cargos set anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo where id = p_cargo;
  perform privado.registrar('cargo', p_cargo, v_cargo.alumno_id, 'anular_cargo',
    jsonb_build_object('plan_id', v_cargo.plan_id, 'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta,
      'importe_centavos', v_cargo.importe_centavos, 'motivo', v_motivo), v_actor);
end;
$$;

CREATE FUNCTION public.admin_anular_pago(p_pago uuid, p_motivo text, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la anulación', 300);
  v_pago public.pagos;
  v_efectos jsonb;
  v_aplicacion record;
  v_correccion uuid;
  v_movimiento public.movimientos_financieros;
  v_reversion uuid;
  v_concepto_motivo text;
begin
  perform privado.exigir_clave(p_clave);
  -- Orden común: pago, cargos, movimientos y cuentas.
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  if v_pago.clave_anulacion = p_clave then
    if v_pago.motivo_anulacion is distinct from v_motivo then
      perform privado.clave_reutilizada();
    end if;
    return (select detalle from public.registro_cambios
      where entidad = 'pago' and entidad_id = p_pago and accion = 'anular_pago'
      order by id desc limit 1);
  end if;
  if exists (select 1 from public.pagos where clave_anulacion = p_clave) then
    perform privado.clave_reutilizada();
  end if;
  if v_pago.estado = 'anulado' then
    raise exception 'El pago ya está anulado. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo se anula un pago validado. Un comprobante en revisión se observa.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.devoluciones where pago_id = p_pago and anulada_en is null) then
    raise exception 'El pago tiene una devolución vigente. Anula primero la devolución.' using errcode = 'P0001';
  end if;

  perform 1 from public.cargos
  where id in (select cargo_id from public.aplicaciones_pago where pago_id = p_pago)
  order by id
  for update;
  perform 1 from public.movimientos_financieros where pago_id = p_pago order by id for update;
  v_efectos := privado.efectos_anulacion(p_pago);

  for v_aplicacion in
    select a.id, a.cargo_id, a.importe_centavos, c.alumno_id, c.plan_id, c.periodo_desde, c.periodo_hasta
    from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id
    where a.pago_id = p_pago and a.corrige_id is null
      and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
    order by a.creado_en, a.id
  loop
    insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, origen, creado_por, clave_operacion)
    values (p_pago, v_aplicacion.cargo_id, -v_aplicacion.importe_centavos, v_aplicacion.id,
      left('Pago anulado: ' || v_motivo, 300), 'anulacion', v_actor, md5(p_clave::text || ':' || v_aplicacion.id::text)::uuid)
    returning id into v_correccion;
    perform privado.registrar('aplicacion_pago', v_correccion, v_aplicacion.alumno_id, 'corregir_aplicacion',
      jsonb_build_object('pago_id', p_pago, 'cargo_id', v_aplicacion.cargo_id, 'corrige_id', v_aplicacion.id,
        'plan_id', v_aplicacion.plan_id, 'periodo_desde', v_aplicacion.periodo_desde, 'periodo_hasta', v_aplicacion.periodo_hasta,
        'importe_centavos', v_aplicacion.importe_centavos, 'motivo', v_motivo, 'origen', 'anulacion'), v_actor);
  end loop;

  select m.* into v_movimiento from public.movimientos_financieros m
  where m.pago_id = p_pago and m.revierte_id is null
    and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id);
  if found then
    perform 1 from public.cuentas_financieras where id = v_movimiento.cuenta_id for share;
    if exists (select 1 from public.cuentas_financieras where id = v_movimiento.cuenta_id and archivado_en is not null) then
      raise exception 'El ingreso del pago está en una cuenta archivada. Restáurala antes de anular el pago.' using errcode = 'P0001';
    end if;
    v_concepto_motivo := left(format('Pago %s anulado: %s', 'R-' || lpad(v_pago.recibo_numero::text, 6, '0'), v_motivo), 300);
    insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id,
      revierte_id, motivo, registrado_por, clave_operacion)
    values (v_movimiento.cuenta_id, v_movimiento.tipo, v_movimiento.fecha, v_movimiento.concepto, v_movimiento.referencia,
      -v_movimiento.importe_centavos, p_pago, v_movimiento.id, v_concepto_motivo, v_actor, md5(p_clave::text || ':caja')::uuid)
    returning id into v_reversion;
    perform privado.registrar('movimiento_financiero', v_movimiento.id, null, 'corregir_movimiento',
      jsonb_build_object('reversion_id', v_reversion, 'reemplazo_id', null, 'motivo', v_concepto_motivo,
        'antes', jsonb_build_object('cuenta_id', v_movimiento.cuenta_id, 'tipo', v_movimiento.tipo, 'fecha', v_movimiento.fecha,
          'concepto', v_movimiento.concepto, 'importe_centavos', v_movimiento.importe_centavos),
        'despues', null, 'pago_id', p_pago, 'origen', 'anulacion'), v_actor);
  end if;

  update public.pagos
  set estado = 'anulado', anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo, clave_anulacion = p_clave
  where id = p_pago;

  v_efectos := v_efectos || jsonb_build_object('pago_id', p_pago, 'recibo_numero', v_pago.recibo_numero,
    'importe_centavos', v_pago.importe_centavos, 'familia_id', v_pago.familia_id, 'motivo', v_motivo,
    'reversion_id', v_reversion);
  perform privado.registrar('pago', p_pago, null, 'anular_pago', v_efectos, v_actor);
  return v_efectos;
end;
$$;

CREATE FUNCTION public.admin_aplicar_credito(p_familia uuid, p_disponible_centavos integer, p_lineas jsonb, p_nota text, p_clave uuid, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_actor uuid := (select auth.uid());
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_huella text;
  v_previo jsonb;
  v_aplicar bigint;
  v_disponible integer;
  v_linea record;
  v_pago record;
  v_falta integer;
  v_monto integer;
  v_hechas uuid[] := '{}';
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  select coalesce(sum(l.importe), 0) into v_aplicar from privado.leer_destinos(p_lineas) l;
  if v_aplicar = 0 then
    raise exception 'Elige al menos un cargo.' using errcode = 'P0001';
  end if;
  v_huella := md5(jsonb_build_array('credito', p_familia, v_area, p_disponible_centavos, p_lineas, v_nota)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  perform 1 from public.familias where id = p_familia for update;
  if not found then
    raise exception 'No existe esa familia.' using errcode = 'P0001';
  end if;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  perform 1 from public.pagos where familia_id = p_familia and area_id = v_area and estado = 'validado' order by id for update;
  v_disponible := privado.saldo_libre(p_familia, v_area);
  if v_disponible is distinct from p_disponible_centavos then
    raise exception 'El saldo a favor cambió desde que lo revisaste. No se aplicó nada.' using errcode = 'HTM02',
      detail = jsonb_build_array(jsonb_build_object('motivo', 'credito',
        'antes', jsonb_build_object('disponible_centavos', p_disponible_centavos),
        'ahora', jsonb_build_object('disponible_centavos', v_disponible)))::text;
  end if;
  if v_aplicar > v_disponible then
    raise exception 'La cuenta solo tiene % a favor.', privado.mxn(v_disponible) using errcode = 'P0001';
  end if;
  perform privado.exigir_destinos(p_familia, v_area, p_lineas, null);

  for v_linea in select * from privado.leer_destinos(p_lineas) order by orden loop
    v_falta := v_linea.importe;
    for v_pago in
      select p.id, p.importe_centavos - privado.aplicado_de_pago(p.id) as libre from public.pagos p
      where p.familia_id = p_familia and p.area_id = v_area and p.estado = 'validado'
        and p.importe_centavos > privado.aplicado_de_pago(p.id)
      order by p.fecha_pago, p.id
    loop
      exit when v_falta = 0;
      v_monto := least(v_pago.libre, v_falta);
      v_hechas := v_hechas || public.admin_aplicar_pago(v_pago.id, v_linea.cargo_id, v_monto,
        md5(p_clave::text || ':' || v_pago.id::text || ':' || v_linea.cargo_id::text)::uuid);
      v_falta := v_falta - v_monto;
    end loop;
  end loop;

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'credito';
  v_operacion.familia_id := p_familia;
  v_operacion.area_id := v_area;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

CREATE FUNCTION public.admin_aplicar_pago(p_pago uuid, p_cargo uuid, p_importe_centavos integer, p_clave uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_pago public.pagos;
  v_cargo public.cargos;
  v_existente public.aplicaciones_pago;
  v_disponible integer;
  v_pendiente integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  -- Orden de bloqueo: pago y luego cargo.
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_existente from public.aplicaciones_pago where clave_operacion = p_clave;
  if found then
    if (v_existente.pago_id, v_existente.cargo_id, v_existente.importe_centavos) is distinct from (p_pago, p_cargo, p_importe_centavos) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Valida el pago antes de aplicarlo.' using errcode = 'P0001';
  end if;
  select * into v_cargo from public.cargos where id = p_cargo for update;
  if not found then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  if v_cargo.anulado_en is not null then
    raise exception 'El cargo está anulado.' using errcode = 'P0001';
  end if;
  if v_cargo.area_id <> v_pago.area_id then
    raise exception 'El pago y el cargo son de áreas distintas: el dinero del equipo no paga tienda ni taller, ni al revés.' using errcode = 'P0001';
  end if;
  if v_cargo.familia_id is not null then
    if v_cargo.familia_id <> v_pago.familia_id then
      raise exception 'El cargo es de otra cuenta.' using errcode = 'P0001';
    end if;
  elsif not exists (
    select 1 from public.familia_alumnos
    where familia_id = v_pago.familia_id and alumno_id = v_cargo.alumno_id
      and public.vinculo_vigente(vigente_desde, revocado_en)
  ) then
    raise exception 'El cargo es de un alumno que no está vinculado a la familia que pagó.' using errcode = 'P0001';
  end if;
  if p_importe_centavos is null or p_importe_centavos <= 0 then
    raise exception 'El importe a aplicar debe ser mayor que cero.' using errcode = 'P0001';
  end if;
  v_disponible := v_pago.importe_centavos - privado.aplicado_de_pago(p_pago);
  if v_disponible = 0 then
    raise exception 'El pago ya está aplicado por completo.' using errcode = 'P0001';
  end if;
  if p_importe_centavos > v_disponible then
    raise exception 'El pago solo tiene % disponibles.', privado.mxn(v_disponible) using errcode = 'P0001';
  end if;
  v_pendiente := v_cargo.importe_centavos - privado.aplicado_a_cargo(p_cargo);
  if v_pendiente = 0 then
    raise exception 'El cargo ya está pagado.' using errcode = 'P0001';
  end if;
  if p_importe_centavos > v_pendiente then
    raise exception 'El cargo solo tiene % pendientes.', privado.mxn(v_pendiente) using errcode = 'P0001';
  end if;
  insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
  values (p_pago, p_cargo, p_importe_centavos, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('aplicacion_pago', v_id, v_cargo.alumno_id, 'aplicar_pago',
    jsonb_build_object('pago_id', p_pago, 'cargo_id', p_cargo, 'recibo', v_pago.recibo_numero, 'plan_id', v_cargo.plan_id,
      'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta, 'importe_centavos', p_importe_centavos), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_aplicar_saldo(p_cargo uuid, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_cargo(p_cargo));
  v_resultado public.operaciones_saldo;
begin
  perform privado.exigir_clave(p_clave);
  v_resultado := privado.aplicar_saldo(p_cargo, v_actor, p_clave);
  return jsonb_build_object('estado', v_resultado.estado, 'aplicado_centavos', v_resultado.aplicado_centavos,
    'pendiente_centavos', v_resultado.pendiente_centavos, 'motivo', v_resultado.motivo, 'detalle', v_resultado.detalle);
end;
$$;

CREATE FUNCTION public.admin_cerrar_comprobante(p_pago uuid, p_recibido_centavos integer, p_credito_centavos integer, p_lineas jsonb, p_cuenta uuid, p_fecha_ingreso date, p_motivo_sin_asiento text, p_explicacion text, p_nota text, p_motivo_coincidencia text, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_sin_asiento text := privado.texto_opcional(p_motivo_sin_asiento, 'el motivo', 300);
  v_aplicar integer;
  v_huella text;
  v_previo jsonb;
  v_familia uuid;
  v_pago public.pagos;
  v_propuesta public.propuestas_pago;
  v_operacion public.operaciones_cobro;
  v_hechas uuid[];
begin
  perform privado.exigir_clave(p_clave);
  v_aplicar := privado.exigir_reparto(p_recibido_centavos, p_credito_centavos, p_lineas);
  v_huella := md5(jsonb_build_array('comprobante', p_pago, p_recibido_centavos, p_credito_centavos, p_lineas, p_cuenta,
    p_fecha_ingreso, v_sin_asiento, v_explicacion, v_nota)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  select familia_id into v_familia from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia for update;
  select * into v_pago from public.pagos where id = p_pago for update;
  -- Otro envío de la misma confirmación pudo terminar mientras esperábamos.
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  if v_pago.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;

  select * into v_propuesta from public.propuestas_pago where pago_id = p_pago;
  -- Con el mismo total y las mismas líneas, el saldo a favor también es el mismo.
  if v_explicacion is null and (p_recibido_centavos <> v_pago.importe_declarado_centavos
    or (v_propuesta.modo in ('cargos', 'anticipo') and exists (
      select 1 from privado.leer_destinos(p_lineas) l
      full join (select * from public.propuesta_lineas where propuesta_id = v_propuesta.id) s on s.cargo_id = l.cargo_id
      where s.importe_centavos is distinct from l.importe))) then
    raise exception 'Lo aprobado es distinto de lo que pidió la familia. Explícale el cambio.' using errcode = 'P0001';
  end if;
  perform privado.exigir_destinos(v_familia, v_pago.area_id, p_lineas, p_pago);

  perform public.admin_validar_pago(p_pago, p_recibido_centavos, p_motivo_coincidencia);
  v_hechas := privado.aplicar_destinos(p_pago, p_lineas, p_clave);
  v_operacion.movimiento_id := privado.asentar_cobro(p_pago, p_cuenta, p_fecha_ingreso, v_sin_asiento, p_clave);

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'comprobante';
  v_operacion.familia_id := v_familia;
  v_operacion.area_id := v_pago.area_id;
  v_operacion.pago_id := p_pago;
  v_operacion.propuesta_id := v_propuesta.id;
  v_operacion.recibido_centavos := p_recibido_centavos;
  v_operacion.credito_centavos := p_credito_centavos;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.motivo_sin_asiento := v_sin_asiento;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

CREATE FUNCTION public.admin_cobrar(p_familia uuid, p_medio text, p_fecha date, p_referencia text, p_recibido_centavos integer, p_credito_centavos integer, p_lineas jsonb, p_cuenta uuid, p_fecha_ingreso date, p_motivo_sin_asiento text, p_explicacion text, p_nota text, p_motivo_coincidencia text, p_clave uuid, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_actor uuid := (select auth.uid());
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_sin_asiento text := privado.texto_opcional(p_motivo_sin_asiento, 'el motivo', 300);
  v_referencia text;
  v_aplicar integer;
  v_huella text;
  v_previo jsonb;
  v_operacion public.operaciones_cobro;
  v_hechas uuid[];
begin
  perform privado.exigir_clave(p_clave);
  v_aplicar := privado.exigir_reparto(p_recibido_centavos, p_credito_centavos, p_lineas);
  v_referencia := privado.validar_datos_pago(p_recibido_centavos, p_fecha, p_referencia);
  v_huella := md5(jsonb_build_array('oficina', p_familia, v_area, p_medio, p_fecha, v_referencia, p_recibido_centavos, p_credito_centavos,
    p_lineas, p_cuenta, p_fecha_ingreso, v_sin_asiento, v_explicacion, v_nota)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  perform 1 from public.familias where id = p_familia for update;
  if not found then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  perform privado.exigir_destinos(p_familia, v_area, p_lineas, null);

  -- La clave del pago se deriva: una clave usada con el registro anterior no
  -- puede confundirse con esta operación.
  v_operacion.pago_id := public.admin_registrar_pago(p_familia, p_recibido_centavos, p_fecha, p_medio, v_referencia,
    md5(p_clave::text || ':pago')::uuid, p_motivo_coincidencia, v_area);
  v_hechas := privado.aplicar_destinos(v_operacion.pago_id, p_lineas, p_clave);
  v_operacion.movimiento_id := privado.asentar_cobro(v_operacion.pago_id, p_cuenta, p_fecha_ingreso, v_sin_asiento, p_clave);

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'oficina';
  v_operacion.familia_id := p_familia;
  v_operacion.area_id := v_area;
  v_operacion.recibido_centavos := p_recibido_centavos;
  v_operacion.credito_centavos := p_credito_centavos;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.motivo_sin_asiento := v_sin_asiento;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

CREATE FUNCTION public.admin_cobros(p_texto text DEFAULT NULL::text, p_familia uuid DEFAULT NULL::uuid, p_vencidos boolean DEFAULT false, p_parciales boolean DEFAULT false, p_origen text DEFAULT NULL::text, p_saldados boolean DEFAULT false, p_limite integer DEFAULT 25, p_desplazamiento integer DEFAULT 0, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    SET plan_cache_mode TO 'force_custom_plan'
    AS $$
declare
  v_areas uuid[] := privado.areas_para_leer(p_area);
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_hoy date := privado.hoy();
  v_resultado jsonb;
begin
  if p_origen is not null and p_origen not in ('academia', 'tienda', 'taller', 'servicio', 'manual') then
    raise exception 'Elige un origen válido.' using errcode = 'P0001';
  end if;

  with
  -- Con una familia, solo sus cargos: los de sus alumnos vigentes y sus pedidos.
  alcance as (
    select fa.alumno_id from public.familia_alumnos fa
    where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
  ),
  candidatos as (
    select c.* from public.cargos c
    where c.area_id = any (v_areas) and (p_origen is null or c.origen = p_origen)
      and (p_familia is null or c.familia_id = p_familia or c.alumno_id in (select a.alumno_id from alcance a))
  ),
  aplicado as (
    select ap.cargo_id, sum(ap.importe_centavos) as aplicado
    from public.aplicaciones_pago ap where ap.cargo_id in (select k.id from candidatos k)
    group by ap.cargo_id
  ),
  base as (
    select c.id, c.origen, c.alumno_id, c.familia_id, c.pedido_id, c.plan_nombre, c.periodo_desde, c.periodo_hasta,
      c.vence_el, c.emitido_en, c.importe_centavos, c.anulado_en, c.area_id, c.voucher_id, coalesce(a.aplicado, 0)::integer as aplicado
    from candidatos c
    left join aplicado a on a.cargo_id = c.id
    where case when coalesce(p_saldados, false)
        then c.anulado_en is not null or c.importe_centavos <= coalesce(a.aplicado, 0)
        else c.anulado_en is null and c.importe_centavos > coalesce(a.aplicado, 0) end
  ),
  -- Familias con vínculo vigente: de academia por el alumno, de tienda por el
  -- pedido. Se agregan en un solo paso por cargo (una agrupación, sin cruzar
  -- dos resultados intermedios fila a fila).
  vinculos as (
    select b.id as cargo_id, fa.familia_id from base b
    join public.familia_alumnos fa on fa.alumno_id = b.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    where b.origen = 'academia'
    union
    select b.id, b.familia_id from base b where b.familia_id is not null
  ),
  con_familias as (
    select b.id, b.origen, b.alumno_id, b.familia_id, b.pedido_id, b.plan_nombre, b.periodo_desde, b.periodo_hasta,
      b.vence_el, b.emitido_en, b.importe_centavos, b.anulado_en, b.area_id, b.voucher_id, b.aplicado,
      string_agg(f.nombre, ' ') as nombres,
      coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'nombre', f.nombre) order by f.nombre, f.id) filter (where f.id is not null), '[]') as familias
    from base b
    left join vinculos v on v.cargo_id = b.id
    left join public.familias f on f.id = v.familia_id
    group by b.id, b.origen, b.alumno_id, b.familia_id, b.pedido_id, b.plan_nombre, b.periodo_desde, b.periodo_hasta,
      b.vence_el, b.emitido_en, b.importe_centavos, b.anulado_en, b.area_id, b.voucher_id, b.aplicado
  ),
  filtrados as (
    select b.*, b.importe_centavos - b.aplicado as pendiente,
      case when al.id is null then null else al.nombres || ' ' || al.apellidos end as alumno,
      al.archivado_en is not null as alumno_archivado,
      pe.numero as pedido_numero
    from con_familias b
    left join public.alumnos al on al.id = b.alumno_id
    left join public.pedidos pe on pe.id = b.pedido_id
    where (not coalesce(p_vencidos, false) or (b.anulado_en is null and b.vence_el < v_hoy and b.importe_centavos > b.aplicado))
      and (not coalesce(p_parciales, false) or b.aplicado > 0)
      and (cardinality(v_palabras) = 0 or privado.coincide(privado.texto_busqueda(concat_ws(' ',
        al.nombres, al.apellidos, b.plan_nombre, case when pe.numero is not null then privado.numero_pedido(pe.numero) end,
        b.nombres)), v_palabras))
  ),
  pagina as (
    select g.*, row_number() over (order by g.vence_el, g.emitido_en, g.id) as n
    from filtrados g
    order by n
    limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'hoy', v_hoy,
    'total', (select count(*) from filtrados),
    'pendiente_centavos', (select coalesce(sum(greatest(pendiente, 0)) filter (where anulado_en is null), 0) from filtrados),
    'vencido_centavos', (select coalesce(sum(pendiente) filter (where anulado_en is null and pendiente > 0 and vence_el < v_hoy), 0) from filtrados),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'cargo_id', g.id, 'area_id', g.area_id, 'voucher_id', g.voucher_id, 'origen', g.origen, 'concepto', g.plan_nombre,
          'periodo_desde', g.periodo_desde, 'periodo_hasta', g.periodo_hasta, 'vence_el', g.vence_el,
          'dias_vencido', case when g.anulado_en is null and g.pendiente > 0 and g.vence_el < v_hoy then v_hoy - g.vence_el else 0 end,
          'importe_centavos', g.importe_centavos, 'aplicado_centavos', g.aplicado, 'pendiente_centavos', greatest(g.pendiente, 0),
          'anulado', g.anulado_en is not null,
          'alumno_id', g.alumno_id, 'alumno', g.alumno, 'alumno_archivado', g.alumno_archivado,
          'pedido_id', g.pedido_id, 'pedido_numero', g.pedido_numero,
          'familias', g.familias,
          -- Lo que proponen comprobantes en revisión para este cargo (lectura
          -- de D037: hoy no pausa ningún recordatorio).
          'en_revision_centavos', (select coalesce(sum(l.importe_centavos), 0) from public.propuesta_lineas l
            join public.propuestas_pago pr on pr.id = l.propuesta_id join public.pagos p on p.id = pr.pago_id
            where l.cargo_id = g.id and p.estado = 'en_revision'))
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

CREATE FUNCTION public.admin_corregir_aplicacion(p_aplicacion uuid, p_motivo text, p_clave uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_aplicacion(p_aplicacion));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_original public.aplicaciones_pago;
  v_existente public.aplicaciones_pago;
  v_cargo public.cargos;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  select * into v_original from public.aplicaciones_pago where id = p_aplicacion;
  if not found then
    raise exception 'No existe esa aplicación.' using errcode = 'P0001';
  end if;
  perform 1 from public.pagos where id = v_original.pago_id for update;
  select * into v_cargo from public.cargos where id = v_original.cargo_id for update;
  select * into v_existente from public.aplicaciones_pago where clave_operacion = p_clave;
  if found then
    if (v_existente.corrige_id, v_existente.motivo) is distinct from (p_aplicacion, v_motivo) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  if v_original.corrige_id is not null then
    raise exception 'Una corrección no se corrige. Aplica el pago de nuevo si hace falta.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.aplicaciones_pago where corrige_id = p_aplicacion) then
    raise exception 'Esta aplicación ya fue corregida.' using errcode = 'P0001';
  end if;
  insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, creado_por, clave_operacion)
  values (v_original.pago_id, v_original.cargo_id, -v_original.importe_centavos, p_aplicacion, v_motivo, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('aplicacion_pago', v_id, v_cargo.alumno_id, 'corregir_aplicacion',
    jsonb_build_object('pago_id', v_original.pago_id, 'cargo_id', v_original.cargo_id, 'corrige_id', p_aplicacion,
      'plan_id', v_cargo.plan_id, 'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta,
      'importe_centavos', v_original.importe_centavos, 'motivo', v_motivo), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_cuenta_familia(p_familia uuid, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := privado.areas_para_leer(p_area);
  v_familia public.familias;
begin
  select * into v_familia from public.familias where id = p_familia;
  if not found then
    raise exception 'No existe esa familia.' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'familia', jsonb_build_object('id', v_familia.id, 'nombre', v_familia.nombre),
    'credito_centavos', (select coalesce(sum(privado.saldo_libre(p_familia, x)), 0) from unnest(v_areas) x),
    'areas', (select jsonb_agg(jsonb_build_object('area_id', ar.id, 'nombre', ar.nombre, 'credito_centavos', privado.saldo_libre(p_familia, ar.id),
        'pendiente_centavos', (select coalesce(sum(e.pendiente_centavos), 0) from privado.estado_destinos(p_familia, ar.id, null, null) e))
        order by ar.orden) from public.areas_financieras ar where ar.id = any (v_areas)),
    'en_revision_centavos', (select coalesce(sum(p.importe_declarado_centavos), 0) from public.pagos p where p.familia_id = p_familia and p.area_id = any (v_areas) and p.estado = 'en_revision'),
    'en_revision', (select count(*) from public.pagos p where p.familia_id = p_familia and p.area_id = any (v_areas) and p.estado = 'en_revision'),
    'observados', (select count(*) from public.pagos p where p.familia_id = p_familia and p.area_id = any (v_areas) and p.estado = 'observado'),
    'pedidos_abiertos', (select count(*) from public.pedidos pe where pe.familia_id = p_familia and pe.area_id = any (v_areas) and pe.estado = 'confirmado'),
    'alumnos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombres || ' ' || a.apellidos,
        'compartido', exists (select 1 from public.familia_alumnos o where o.alumno_id = a.id and o.familia_id <> p_familia
          and public.vinculo_vigente(o.vigente_desde, o.revocado_en)))
        order by a.nombres, a.apellidos, a.id)
      from public.familia_alumnos fa join public.alumnos a on a.id = fa.alumno_id
      where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)), '[]'));
end;
$$;

CREATE FUNCTION public.admin_emitir_cargo(p_asignacion uuid, p_desde date, p_hasta date, p_vence date, p_importe_centavos integer, p_motivo text, p_clave uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return privado.emitir_cargo(p_asignacion, p_desde, p_hasta, p_vence, p_importe_centavos, p_motivo, p_clave,
    privado.exigir_area(privado.area_de_asignacion(p_asignacion)));
end;
$$;

CREATE FUNCTION public.admin_historial_pagos(p_estado text, p_texto text DEFAULT NULL::text, p_familia uuid DEFAULT NULL::uuid, p_medio text DEFAULT NULL::text, p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date, p_limite integer DEFAULT 25, p_desplazamiento integer DEFAULT 0, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := privado.areas_para_leer(p_area);
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  if p_estado is null or p_estado not in ('en_revision', 'validado', 'observado', 'anulado', 'vinculado') then
    raise exception 'Elige el estado de los pagos.' using errcode = 'P0001';
  end if;
  if p_medio is not null and p_medio not in ('transferencia', 'efectivo', 'nota_credito') then
    raise exception 'Elige un medio de pago válido.' using errcode = 'P0001';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha final es anterior a la inicial.' using errcode = 'P0001';
  end if;

  with filtrados as (
    select p.*, f.nombre as familia
    from public.pagos p
    join public.familias f on f.id = p.familia_id
    where p.area_id = any (v_areas) and p.estado = p_estado
      and (p_familia is null or p.familia_id = p_familia)
      and (p_medio is null or p.medio = p_medio)
      and (p_desde is null or p.fecha_pago >= p_desde)
      and (p_hasta is null or p.fecha_pago <= p_hasta)
      and (cardinality(v_palabras) = 0 or privado.coincide(privado.busqueda_pago(f.nombre, p.referencia, p.recibo_numero), v_palabras))
  ),
  pagina as (
    select *, row_number() over orden as n from filtrados
    window orden as (order by
      case when p_estado = 'en_revision' then registrado_en end asc,
      case when p_estado = 'validado' then fecha_pago end desc,
      case when p_estado = 'validado' then recibo_numero end desc,
      case when p_estado = 'observado' then registrado_en end desc,
      case when p_estado = 'anulado' then anulado_en end desc,
      case when p_estado = 'vinculado' then revisado_en end desc,
      case when p_estado = 'en_revision' then id end asc,
      id desc)
    order by n
    limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'importe_centavos', (select coalesce(sum(coalesce(importe_centavos, importe_declarado_centavos)), 0) from filtrados),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'area_id', g.area_id, 'familia_id', g.familia_id, 'familia', g.familia, 'origen', g.origen, 'medio', g.medio,
          'importe_declarado_centavos', g.importe_declarado_centavos, 'importe_centavos', g.importe_centavos,
          'fecha_pago', g.fecha_pago, 'referencia', g.referencia, 'estado', g.estado, 'observacion', g.observacion,
          'nombre_original', g.nombre_original, 'registrado_en', g.registrado_en, 'revisado_en', g.revisado_en,
          'recibo_numero', g.recibo_numero, 'anulado_en', g.anulado_en, 'motivo_anulacion', g.motivo_anulacion,
          'aplicado', privado.aplicado_de_pago(g.id),
          -- T027: cómo pidió repartirlo la familia. Nulo en comprobantes anteriores
          -- a las propuestas y en pagos de oficina.
          'modo', (select pr.modo from public.propuestas_pago pr where pr.pago_id = g.id),
          'sustituye_pago_id', (select pr.sustituye_pago_id from public.propuestas_pago pr where pr.pago_id = g.id),
          'vinculado_a', g.vinculado_a,
          'vinculado_recibo', (select x.recibo_numero from public.pagos x where x.id = g.vinculado_a))
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

CREATE FUNCTION public.admin_observar_pago(p_pago uuid, p_observacion text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_observacion text := privado.texto_requerido(p_observacion, 'qué debe corregir la familia', 500);
  v_pago public.pagos;
begin
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;
  update public.pagos set estado = 'observado', observacion = v_observacion, revisado_por = v_actor, revisado_en = now()
  where id = p_pago;
  perform privado.registrar('pago', p_pago, null, 'observar_pago',
    jsonb_build_object('familia_id', v_pago.familia_id, 'observacion', v_observacion), v_actor);
end;
$$;

CREATE FUNCTION public.admin_pagos_por_registrar(p_limite integer DEFAULT 25, p_desplazamiento integer DEFAULT 0, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := privado.areas_para_leer(p_area);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  with filtrados as (
    select p.id, p.familia_id, f.nombre as familia, p.recibo_numero, p.medio, p.fecha_pago, p.importe_centavos,
      p.revisado_en as pendiente_desde, o.motivo_sin_asiento as motivo_pendiente, u.email as responsable
    from public.pagos p
    join public.familias f on f.id = p.familia_id
    left join public.operaciones_cobro o on o.pago_id = p.id and o.tipo in ('comprobante', 'oficina')
    left join auth.users u on u.id = p.revisado_por
    where p.estado = 'validado' and p.area_id = any (v_areas) and p.medio <> 'nota_credito'
      and coalesce((select sum(m.importe_centavos) from public.movimientos_financieros m where m.pago_id = p.id), 0) = 0
  ),
  pagina as (
    select *, row_number() over (order by fecha_pago desc, recibo_numero desc, id desc) as n from filtrados
    order by n limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'importe_centavos', (select coalesce(sum(importe_centavos), 0) from filtrados),
    'filas', coalesce((select jsonb_agg(to_jsonb(g) - 'n' order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

CREATE FUNCTION public.admin_posibles_duplicados(p_area uuid DEFAULT NULL::uuid) RETURNS TABLE(pago_id uuid, coincide_con uuid, motivo text, confirmado boolean, familia_id uuid, familia text, medio text, importe_centavos integer, fecha_pago date, referencia text, estado text, recibo_numero integer, otro_fecha_pago date, otro_referencia text, otro_estado text, otro_recibo_numero integer) LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := privado.areas_para_leer(p_area);
begin
  return query
  with vigentes as materialized (
    select p.*, coalesce(p.importe_centavos, p.importe_declarado_centavos) as importe
    from public.pagos p
    where p.estado in ('en_revision', 'validado') and p.area_id = any (v_areas)
  ),
  candidatos as (
    select p.id as posterior, o.id as anterior, 1 as prioridad, 'archivo'::text as criterio
    from vigentes p
    join vigentes o on o.familia_id = p.familia_id and o.area_id = p.area_id and o.huella_archivo = p.huella_archivo
    where (o.registrado_en, o.id) < (p.registrado_en, p.id)
    union all
    select p.id, o.id, 2, 'referencia'
    from vigentes p
    join vigentes o on o.familia_id = p.familia_id and o.area_id = p.area_id and o.medio = p.medio and o.importe = p.importe
      and o.referencia_normalizada = p.referencia_normalizada
    where (o.registrado_en, o.id) < (p.registrado_en, p.id)
    union all
    select p.id, o.id, 3, 'fecha_importe'
    from vigentes p
    join vigentes o on o.familia_id = p.familia_id and o.area_id = p.area_id and o.medio = p.medio and o.importe = p.importe
      and o.fecha_pago = p.fecha_pago
    where p.medio = 'transferencia'
      and (p.referencia_normalizada is null or o.referencia_normalizada is null)
      and (o.registrado_en, o.id) < (p.registrado_en, p.id)
  ),
  pares as (
    select distinct on (c.posterior, c.anterior) c.posterior, c.anterior, c.criterio
    from candidatos c
    order by c.posterior, c.anterior, c.prioridad
  )
  select p.id, o.id, par.criterio,
    exists (select 1 from public.pagos_confirmaciones k
      where (k.pago_id = p.id and o.id = any (k.coincide_con)) or (k.pago_id = o.id and p.id = any (k.coincide_con))),
    p.familia_id, f.nombre, p.medio, p.importe, p.fecha_pago, p.referencia,
    p.estado, p.recibo_numero, o.fecha_pago, o.referencia, o.estado, o.recibo_numero
  from pares par
  join vigentes p on p.id = par.posterior
  join vigentes o on o.id = par.anterior
  join public.familias f on f.id = p.familia_id
  order by f.nombre, p.familia_id, p.registrado_en desc, p.id;
end;
$$;

CREATE FUNCTION public.admin_reabrir_comprobante(p_comprobante uuid, p_motivo text, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_comprobante));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_huella text := md5(jsonb_build_array('reapertura', p_comprobante, v_motivo)::text);
  v_previo jsonb;
  v_comprobante public.pagos;
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = (select familia_id from public.pagos where id = p_comprobante) for update;
  select * into v_comprobante from public.pagos where id = p_comprobante for update;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  if v_comprobante.estado is distinct from 'vinculado' then
    raise exception 'Solo se reabre un comprobante vinculado a otro pago.' using errcode = 'P0001';
  end if;
  update public.pagos set estado = 'en_revision', vinculado_a = null, revisado_por = null, revisado_en = null
  where id = p_comprobante;

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'reapertura';
  v_operacion.familia_id := v_comprobante.familia_id;
  v_operacion.area_id := v_comprobante.area_id;
  v_operacion.pago_id := p_comprobante;
  v_operacion.pago_vinculado_id := v_comprobante.vinculado_a;
  v_operacion.aplicado_centavos := 0;
  v_operacion.nota := v_motivo;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, '{}');
end;
$$;

CREATE FUNCTION public.admin_reasignar_pago(p_pago uuid, p_aplicaciones uuid[], p_lineas jsonb, p_motivo text, p_explicacion text, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_quitar uuid[];
  v_huella text;
  v_previo jsonb;
  v_familia uuid;
  v_pago public.pagos;
  v_aplicar bigint;
  v_liberar bigint;
  v_id uuid;
  v_hechas uuid[] := '{}';
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  select coalesce(array_agg(distinct x order by x), '{}') into v_quitar from unnest(p_aplicaciones) x where x is not null;
  if cardinality(v_quitar) = 0 then
    raise exception 'Elige qué aplicación corriges.' using errcode = 'P0001';
  end if;
  select coalesce(sum(l.importe), 0) into v_aplicar from privado.leer_destinos(p_lineas) l;
  v_huella := md5(jsonb_build_array('reasignacion', p_pago, v_quitar, p_lineas, v_motivo, v_explicacion)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  select familia_id into v_familia from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia for update;
  select * into v_pago from public.pagos where id = p_pago for update;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo se corrige la distribución de un pago validado.' using errcode = 'P0001';
  end if;
  select sum(a.importe_centavos) into v_liberar from public.aplicaciones_pago a
  where a.id = any (v_quitar) and a.pago_id = p_pago and a.corrige_id is null
    and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
  having count(*) = cardinality(v_quitar);
  if v_liberar is null then
    raise exception 'Una de las aplicaciones ya se corrigió o es de otro pago. Recarga la página.' using errcode = 'P0001';
  end if;
  perform privado.exigir_destinos(v_familia, v_pago.area_id, p_lineas, null, v_quitar);

  foreach v_id in array v_quitar loop
    v_hechas := v_hechas || public.admin_corregir_aplicacion(v_id, v_motivo, md5(p_clave::text || ':corrige:' || v_id::text)::uuid);
  end loop;
  v_hechas := v_hechas || privado.aplicar_destinos(p_pago, p_lineas, p_clave);

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'reasignacion';
  v_operacion.familia_id := v_familia;
  v_operacion.area_id := v_pago.area_id;
  v_operacion.pago_id := p_pago;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.liberado_centavos := v_liberar;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_motivo;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

CREATE FUNCTION public.admin_registrar_pago(p_familia uuid, p_importe_centavos integer, p_fecha date, p_medio text, p_referencia text, p_clave uuid, p_motivo_coincidencia text DEFAULT NULL::text, p_area uuid DEFAULT NULL::uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_actor uuid := (select auth.uid());
  v_existente public.pagos;
  v_referencia text;
  v_coincidencias jsonb;
  v_motivo text;
  v_id uuid;
  v_recibo integer;
begin
  perform privado.exigir_clave(p_clave);
  v_referencia := privado.validar_datos_pago(p_importe_centavos, p_fecha, p_referencia);
  -- Reintento de la misma operación: devuelve el pago ya registrado.
  select * into v_existente from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_existente.origen, v_existente.familia_id, v_existente.area_id, v_existente.importe_centavos, v_existente.fecha_pago,
        v_existente.medio, v_existente.referencia)
        is distinct from ('administracion', p_familia, v_area, p_importe_centavos, p_fecha, p_medio, v_referencia) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  -- Bloquea la familia: dos registros simultáneos se deciden uno detrás de otro
  -- y el segundo ve el primero como coincidencia.
  perform 1 from public.familias where id = p_familia and archivado_en is null for update;
  if not found then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  if p_medio is null or p_medio not in ('transferencia', 'efectivo') then
    raise exception 'Elige el medio de pago.' using errcode = 'P0001';
  end if;
  -- Otro envío con la misma clave pudo confirmar mientras esperábamos.
  select * into v_existente from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_existente.origen, v_existente.familia_id, v_existente.area_id, v_existente.importe_centavos, v_existente.fecha_pago,
        v_existente.medio, v_existente.referencia)
        is distinct from ('administracion', p_familia, v_area, p_importe_centavos, p_fecha, p_medio, v_referencia) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  v_coincidencias := privado.coincidencias_json(p_familia, p_medio, p_importe_centavos, p_fecha, v_referencia, null, null, v_area);
  v_motivo := privado.exigir_confirmacion(v_coincidencias, p_motivo_coincidencia);

  begin
    -- Si la inserción falla, el bloque deshace también el número: sin huecos.
    v_recibo := privado.siguiente_numero('recibo');
    insert into public.pagos (familia_id, area_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, referencia,
      estado, registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion)
    values (p_familia, v_area, 'administracion', p_medio, p_importe_centavos, p_importe_centavos, p_fecha, v_referencia,
      'validado', v_actor, v_actor, now(), v_recibo, p_clave)
    returning id into v_id;
  exception when unique_violation then
    select * into v_existente from public.pagos where clave_operacion = p_clave;
    if not found then
      raise;
    end if;
    if (v_existente.origen, v_existente.familia_id, v_existente.area_id, v_existente.importe_centavos, v_existente.fecha_pago,
        v_existente.medio, v_existente.referencia)
        is distinct from ('administracion', p_familia, v_area, p_importe_centavos, p_fecha, p_medio, v_referencia) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end;
  perform privado.confirmar_coincidencia(v_id, v_motivo, v_coincidencias, v_actor);
  perform privado.registrar('pago', v_id, null, 'registrar_pago',
    jsonb_build_object('familia_id', p_familia, 'importe_centavos', p_importe_centavos, 'medio', p_medio,
      'fecha_pago', p_fecha, 'recibo', v_recibo)
      || case when v_motivo is null then '{}'::jsonb
         else jsonb_build_object('coincidencia_motivo', v_motivo, 'coincide_con', v_coincidencias) end,
    v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_registrar_pago_en_cuenta(p_pago uuid, p_cuenta uuid, p_fecha date, p_clave uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_pago public.pagos;
  v_cuenta public.cuentas_financieras;
  v_existente public.movimientos_financieros;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  -- Orden de bloqueo: pago, luego cuenta.
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
  if found then
    if (v_existente.pago_id, v_existente.cuenta_id, v_existente.fecha, v_existente.revierte_id, v_existente.reemplaza_id)
        is distinct from (p_pago, p_cuenta, p_fecha, null::uuid, null::uuid) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo un pago validado entra en caja o banco.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.movimientos_financieros m
    where m.pago_id = p_pago and m.revierte_id is null
      and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id)
  ) then
    raise exception 'Este pago ya está registrado en caja o banco.' using errcode = 'P0001';
  end if;
  perform privado.validar_fecha_movimiento(p_fecha);
  if p_fecha < v_pago.fecha_pago then
    raise exception 'El dinero no puede entrar antes de la fecha del pago (%).', to_char(v_pago.fecha_pago, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  v_cuenta := privado.cuenta_activa(p_cuenta);
  perform privado.exigir_cuenta_para_pago(v_cuenta, v_pago);

  insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id, registrado_por, clave_operacion)
  values (p_cuenta, 'ingreso', p_fecha, privado.concepto_pago(v_pago), v_pago.referencia, v_pago.importe_centavos, p_pago, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('movimiento_financiero', v_id, null, 'registrar_pago_en_cuenta',
    jsonb_build_object('cuenta_id', p_cuenta, 'pago_id', p_pago, 'familia_id', v_pago.familia_id, 'recibo', v_pago.recibo_numero,
      'fecha', p_fecha, 'importe_centavos', v_pago.importe_centavos), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_validar_pago(p_pago uuid, p_importe_centavos integer, p_motivo_coincidencia text DEFAULT NULL::text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_pago public.pagos;
  v_coincidencias jsonb;
  v_motivo text;
  v_recibo integer;
begin
  select * into v_pago from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  -- Mismo orden de bloqueo que el registro: primero la familia, luego el pago.
  perform 1 from public.familias where id = v_pago.familia_id for update;
  select * into v_pago from public.pagos where id = p_pago for update;
  if v_pago.estado = 'validado' then
    if v_pago.importe_centavos = p_importe_centavos then
      return v_pago.recibo_numero;
    end if;
    raise exception 'El pago ya fue validado por otro importe. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;
  if p_importe_centavos is null or p_importe_centavos <= 0 or p_importe_centavos > 50000000 then
    raise exception 'El importe validado debe ser mayor que cero y como máximo $500,000.' using errcode = 'P0001';
  end if;
  -- Solo cuentan los pagos ya validados: dos comprobantes en revisión se
  -- resuelven al validar el segundo.
  select coalesce(jsonb_agg(e), '[]'::jsonb) into v_coincidencias
  from jsonb_array_elements(privado.coincidencias_json(v_pago.familia_id, v_pago.medio, p_importe_centavos, v_pago.fecha_pago,
    v_pago.referencia, v_pago.huella_archivo, v_pago.id, v_pago.area_id)) e
  where e ->> 'estado' = 'validado';
  v_motivo := privado.exigir_confirmacion(v_coincidencias, p_motivo_coincidencia);
  v_recibo := privado.siguiente_numero('recibo');
  update public.pagos
  set estado = 'validado', importe_centavos = p_importe_centavos, revisado_por = v_actor, revisado_en = now(), recibo_numero = v_recibo
  where id = p_pago;
  perform privado.confirmar_coincidencia(p_pago, v_motivo, v_coincidencias, v_actor);
  perform privado.registrar('pago', p_pago, null, 'validar_pago',
    jsonb_build_object('familia_id', v_pago.familia_id, 'importe_declarado_centavos', v_pago.importe_declarado_centavos,
      'importe_centavos', p_importe_centavos, 'recibo', v_recibo)
      || case when v_motivo is null then '{}'::jsonb
         else jsonb_build_object('coincidencia_motivo', v_motivo, 'coincide_con', v_coincidencias) end,
    v_actor);
  return v_recibo;
end;
$$;

CREATE FUNCTION public.admin_vincular_comprobante(p_comprobante uuid, p_pago uuid, p_explicacion text, p_nota text, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_comprobante));
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_huella text := md5(jsonb_build_array('evidencia', p_comprobante, p_pago, v_explicacion, v_nota)::text);
  v_previo jsonb;
  v_familia uuid;
  v_comprobante public.pagos;
  v_pago public.pagos;
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  select familia_id into v_familia from public.pagos where id = p_comprobante;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia for update;
  perform 1 from public.pagos where id in (p_comprobante, p_pago) order by id for update;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  select * into v_comprobante from public.pagos where id = p_comprobante;
  select * into v_pago from public.pagos where id = p_pago;
  if v_comprobante.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_pago.id is null or v_pago.familia_id <> v_familia or v_pago.area_id <> v_comprobante.area_id or v_pago.origen <> 'administracion' or v_pago.estado <> 'validado' then
    raise exception 'Elige un pago vigente que la administración registró para esta misma cuenta y área.' using errcode = 'P0001';
  end if;
  if v_pago.medio <> v_comprobante.medio then
    raise exception 'El comprobante es de una transferencia y ese pago se recibió en efectivo.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pagos where vinculado_a = p_pago) then
    raise exception 'Ese pago ya tiene otro comprobante vinculado.' using errcode = 'P0001';
  end if;
  if v_explicacion is null and v_pago.importe_centavos <> v_comprobante.importe_declarado_centavos then
    raise exception 'El comprobante declara % y el pago registrado es de %. Explica la diferencia a la familia.',
      privado.mxn(v_comprobante.importe_declarado_centavos), privado.mxn(v_pago.importe_centavos) using errcode = 'P0001';
  end if;
  update public.pagos set estado = 'vinculado', vinculado_a = p_pago, revisado_por = v_actor, revisado_en = now()
  where id = p_comprobante;

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'evidencia';
  v_operacion.familia_id := v_familia;
  v_operacion.area_id := v_comprobante.area_id;
  v_operacion.pago_id := p_comprobante;
  v_operacion.pago_vinculado_id := p_pago;
  v_operacion.aplicado_centavos := 0;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, '{}');
end;
$$;

CREATE FUNCTION public.admin_vista_anulacion_pago(p_pago uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_pago public.pagos;
begin
  perform privado.exigir_area(privado.area_de_pago(p_pago));
  select * into v_pago from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo se anula un pago validado.' using errcode = 'P0001';
  end if;
  return privado.efectos_anulacion(p_pago);
end;
$$;

CREATE FUNCTION public.admin_vista_cobro(p_familia uuid, p_pago uuid DEFAULT NULL::uuid, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_familia uuid := p_familia;
  v_pago public.pagos;
  v_propuesta public.propuestas_pago;
  v_cargos uuid[];
  v_area uuid;
begin
  if p_pago is not null then
    select * into v_pago from public.pagos where id = p_pago;
    if not found or (p_familia is not null and p_familia <> v_pago.familia_id) then
      raise exception 'No existe ese pago.' using errcode = 'P0001';
    end if;
    v_area := v_pago.area_id;
    perform privado.areas_para_leer(v_area);
    v_familia := v_pago.familia_id;
    select * into v_propuesta from public.propuestas_pago where pago_id = p_pago;
  else
    v_area := privado.area_para_operar(p_area);
  end if;
  if not exists (select 1 from public.familias where id = v_familia) then
    raise exception 'No existe esa familia.' using errcode = 'P0001';
  end if;
  -- Los pagables y, además, los que pidió la familia aunque ya no lo sean.
  select array_agg(x.id) into v_cargos from (
    select e.cargo_id as id from privado.estado_destinos(v_familia, v_area, null, p_pago) e
    union select l.cargo_id from public.propuesta_lineas l where l.propuesta_id = v_propuesta.id) x;
  return jsonb_build_object(
    'familia', (select jsonb_build_object('id', f.id, 'nombre', f.nombre) from public.familias f where f.id = v_familia),
    'area_id', v_area,
    'credito_centavos', privado.saldo_libre(v_familia, v_area),
    'en_revision_centavos', (select coalesce(sum(p.importe_declarado_centavos), 0) from public.pagos p
      where p.familia_id = v_familia and p.area_id = v_area and p.estado = 'en_revision'),
    'asiento_pendiente_permitido', (select asiento_pendiente from privado.politicas_cobro),
    'cargos', (select coalesce(jsonb_agg(jsonb_build_object('cargo_id', c.id, 'origen', c.origen, 'concepto', c.plan_nombre,
        'alumno_id', c.alumno_id, 'alumno', a.nombres || ' ' || a.apellidos, 'pedido_id', c.pedido_id,
        'periodo_desde', c.periodo_desde, 'periodo_hasta', c.periodo_hasta, 'vence_el', c.vence_el,
        'importe_centavos', e.importe_centavos, 'aplicado_centavos', e.aplicado_centavos, 'pendiente_centavos', e.pendiente_centavos,
        'en_revision_otros_centavos', e.en_revision_otros_centavos, 'estado', e.estado,
        'propuesto_centavos', l.importe_centavos, 'pendiente_al_enviar_centavos', l.pendiente_centavos)
        order by c.vence_el, c.emitido_en, c.id), '[]')
      from privado.estado_destinos(v_familia, v_area, coalesce(v_cargos, '{}'), p_pago) e
      join public.cargos c on c.id = e.cargo_id
      left join public.alumnos a on a.id = c.alumno_id
      left join public.propuesta_lineas l on l.propuesta_id = v_propuesta.id and l.cargo_id = c.id),
    'pago', case when p_pago is null then null else jsonb_build_object('id', v_pago.id, 'estado', v_pago.estado, 'origen', v_pago.origen,
      'medio', v_pago.medio, 'fecha_pago', v_pago.fecha_pago, 'referencia', v_pago.referencia,
      'declarado_centavos', v_pago.importe_declarado_centavos, 'recibido_centavos', v_pago.importe_centavos) end,
    -- Nulo: el comprobante es anterior a las propuestas.
    'propuesta', case when v_propuesta.id is null then null else jsonb_build_object('id', v_propuesta.id, 'modo', v_propuesta.modo,
      'credito_centavos', v_propuesta.credito_centavos, 'por_asignar_centavos', v_propuesta.por_asignar_centavos,
      'sustituye_pago_id', v_propuesta.sustituye_pago_id, 'enviada_en', v_propuesta.enviada_en) end,
    'coincidencias', case when p_pago is null then '[]'::jsonb else privado.consultar_coincidencias(v_familia, v_pago.medio,
      coalesce(v_pago.importe_centavos, v_pago.importe_declarado_centavos), v_pago.fecha_pago, v_pago.referencia,
      v_pago.huella_archivo, v_pago.id, v_area) end);
end;
$$;

CREATE FUNCTION public.familia_destinos_pago(p_familia uuid, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  -- Con área, su cuenta. Sin área, una entrada por cada una: nunca se suman.
  select case when p_area is not null then privado.destinos_de_area(p_familia, p_area)
    else (select jsonb_agg(privado.destinos_de_area(p_familia, a.id) order by a.orden) from public.areas_financieras a) end
$$;

CREATE FUNCTION public.familia_enviar_comprobante(p_usuario uuid, p_familia uuid, p_ruta text, p_nombre text, p_importe_centavos integer, p_fecha date, p_referencia text, p_huella text, p_modo text, p_credito_centavos integer, p_lineas jsonb, p_sustituye uuid, p_clave uuid, p_area uuid DEFAULT NULL::uuid) RETURNS TABLE(pago_id uuid, propuesta_id uuid, nuevo boolean) LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_registro record;
  v_huella text;
  v_lineas bigint;
  v_credito integer := coalesce(p_credito_centavos, 0);
  v_previa public.propuestas_pago;
  v_propuesta uuid;
  v_cambios jsonb;
  v_repetido public.pagos;
  v_areas uuid[];
  v_area uuid := p_area;
begin
  if p_modo is null or p_modo not in ('cargos', 'anticipo', 'ayuda') then
    raise exception 'Elige qué estás pagando, déjalo como anticipo o pide ayuda.' using errcode = 'P0001';
  end if;
  select coalesce(sum(l.importe), 0) into v_lineas from privado.leer_destinos(p_lineas) l;
  v_huella := md5(jsonb_build_object('modo', p_modo, 'credito', v_credito, 'sustituye', p_sustituye,
    'lineas', (select coalesce(jsonb_agg(jsonb_build_array(l.cargo_id, l.importe) order by l.cargo_id), '[]')
      from privado.leer_destinos(p_lineas) l))::text);

  -- Un comprobante es de una sola área: la de sus cargos o la elegida.
  select array_agg(distinct c.area_id) into v_areas from public.cargos c where c.id in (select l.cargo_id from privado.leer_destinos(p_lineas) l);
  if cardinality(v_areas) > 1 or (v_area is not null and v_areas[1] <> v_area) then
    raise exception 'Un comprobante no puede mezclar pagos al equipo con pagos a la tienda o el taller. Envía uno por cada transferencia.' using errcode = 'P0001';
  end if;
  v_area := coalesce(v_area, v_areas[1]);
  if v_area is null or not exists (select 1 from public.areas_financieras where id = v_area) then
    raise exception 'Elige a quién le hiciste la transferencia: al equipo o a la tienda y taller.' using errcode = 'P0001';
  end if;

  -- Comprueba familia, archivo, datos y clave como en T006.
  select * into v_registro from public.familia_registrar_comprobante(p_usuario, p_familia, p_ruta, p_nombre,
    p_importe_centavos, p_fecha, p_referencia, p_clave, p_huella, v_area);
  if not v_registro.nuevo then
    select * into v_previa from public.propuestas_pago pr where pr.pago_id = v_registro.pago_id;
    if v_previa.id is null or v_previa.huella <> v_huella then
      perform privado.clave_reutilizada();
    end if;
    return query select v_registro.pago_id, v_previa.id, false;
    return;
  end if;

  if v_credito < 0 then
    raise exception 'El saldo a favor no puede ser negativo.' using errcode = 'P0001';
  end if;
  if p_modo = 'cargos' and v_lineas = 0 then
    raise exception 'Elige al menos un cargo.' using errcode = 'P0001';
  end if;
  if p_modo <> 'cargos' and v_lineas > 0 then
    raise exception 'Un anticipo o una ayuda no llevan cargos elegidos.' using errcode = 'P0001';
  end if;
  if p_modo = 'ayuda' and v_credito <> 0 then
    raise exception 'Al pedir ayuda, el importe queda por asignar.' using errcode = 'P0001';
  end if;
  if p_modo <> 'ayuda' and v_lineas + v_credito <> p_importe_centavos then
    raise exception 'La distribución suma % y transferiste %. Ajusta los importes o marca el resto como saldo a favor.',
      privado.mxn(least(v_lineas + v_credito, 2147483647)::integer), privado.mxn(p_importe_centavos) using errcode = 'P0001';
  end if;
  if p_sustituye is not null and not exists (select 1 from public.pagos p
    where p.id = p_sustituye and p.familia_id = p_familia and p.area_id = v_area and p.origen = 'familia' and p.estado = 'observado') then
    raise exception 'El comprobante que corriges no está esperando corrección.' using errcode = 'P0001';
  end if;

  -- Cargos por id y después el archivo, en el orden común.
  perform 1 from public.cargos c where c.id in (select l.cargo_id from privado.leer_destinos(p_lineas) l) order by c.id for key share;
  perform privado.bloquear_archivo(p_huella);
  select p.* into v_repetido from public.pagos p
  where p.familia_id = p_familia and p.huella_archivo = p_huella and p.id <> v_registro.pago_id
    and p.estado in ('en_revision', 'validado', 'vinculado')
  order by p.registrado_en limit 1;
  if found then
    raise exception 'Ya enviaste este mismo archivo el %. Si es otra transferencia, adjunta su propio comprobante.',
      to_char(v_repetido.registrado_en at time zone 'America/Mexico_City', 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  -- Un cargo ajeno o inexistente se rechaza sin decir cuál de los dos es.
  if exists (
    select 1 from privado.leer_destinos(p_lineas) l
    left join privado.estado_destinos(p_familia, v_area, (select array_agg(x.cargo_id) from privado.leer_destinos(p_lineas) x), null) e
      on e.cargo_id = l.cargo_id
    left join public.cargos c on c.id = l.cargo_id
    left join public.alumnos a on a.id = c.alumno_id
    where e.cargo_id is null or e.estado in ('sin_vinculo', 'otra_area') or a.archivado_en is not null
  ) then
    raise exception 'Uno de los cargos no pertenece a esa cuenta familiar.' using errcode = '42501';
  end if;
  select jsonb_agg(jsonb_build_object('cargo_id', l.cargo_id, 'importe_centavos', l.importe,
    'motivo', case when e.estado = 'vigente' then 'excede' else e.estado end,
    'ahora', jsonb_build_object('pendiente_centavos', case when e.estado in ('vigente', 'pagado') then e.pendiente_centavos else 0 end,
      'estado', e.estado)) order by l.orden)
  into v_cambios
  from privado.leer_destinos(p_lineas) l
  join privado.estado_destinos(p_familia, v_area, (select array_agg(x.cargo_id) from privado.leer_destinos(p_lineas) x), null) e
    on e.cargo_id = l.cargo_id
  where e.estado <> 'vigente' or l.importe > e.pendiente_centavos;
  if v_cambios is not null then
    raise exception 'Uno de los cargos cambió. Revisa los importes antes de enviar.' using errcode = 'HTM02', detail = v_cambios::text;
  end if;

  begin
    insert into public.propuestas_pago (pago_id, modo, declarado_centavos, lineas_centavos, credito_centavos,
      por_asignar_centavos, sustituye_pago_id, huella, enviada_por)
    values (v_registro.pago_id, p_modo, p_importe_centavos, v_lineas, v_credito,
      case when p_modo = 'ayuda' then p_importe_centavos else 0 end, p_sustituye, v_huella, p_usuario)
    returning id into v_propuesta;
  exception when unique_violation then
    raise exception 'Ya enviaste otro comprobante para esa corrección.' using errcode = 'P0001';
  end;
  insert into public.propuesta_lineas (propuesta_id, cargo_id, importe_centavos, cargo_importe_centavos, pendiente_centavos)
  select v_propuesta, l.cargo_id, l.importe, e.importe_centavos, e.pendiente_centavos
  from privado.leer_destinos(p_lineas) l
  join privado.estado_destinos(p_familia, v_area, (select array_agg(x.cargo_id) from privado.leer_destinos(p_lineas) x), null) e
    on e.cargo_id = l.cargo_id
  order by l.cargo_id;
  perform privado.registrar('pago', v_registro.pago_id, null, 'proponer_distribucion',
    jsonb_build_object('familia_id', p_familia, 'propuesta_id', v_propuesta, 'modo', p_modo, 'aplicar_centavos', v_lineas,
      'credito_centavos', v_credito, 'sustituye', p_sustituye), p_usuario);
  return query select v_registro.pago_id, v_propuesta, true;
end;
$$;

CREATE FUNCTION public.familia_puede_enviar_pago(p_familia uuid) RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists (select 1 from privado.familias_vigentes_del_usuario() f where f = p_familia)
$$;

CREATE FUNCTION public.familia_registrar_comprobante(p_usuario uuid, p_familia uuid, p_ruta text, p_nombre text, p_importe_centavos integer, p_fecha date, p_referencia text, p_clave uuid, p_huella text, p_area uuid) RETURNS TABLE(pago_id uuid, nuevo boolean) LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_existente public.pagos;
  v_referencia text;
  v_nombre text;
  v_objeto record;
  v_id uuid;
begin
  if p_usuario is null or p_familia is null or p_familia not in (select privado.familias_vigentes_de(p_usuario)) then
    raise exception 'No puedes enviar pagos para esa familia.' using errcode = '42501';
  end if;
  perform privado.exigir_clave(p_clave);
  v_referencia := privado.validar_datos_pago(p_importe_centavos, p_fecha, p_referencia);
  v_nombre := privado.texto_requerido(p_nombre, 'el nombre del archivo', 120);
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then
    raise exception 'No se pudo verificar el comprobante. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  select * into v_existente from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_existente.origen, v_existente.familia_id, v_existente.area_id, v_existente.registrado_por, v_existente.importe_declarado_centavos,
        v_existente.fecha_pago, v_existente.referencia, v_existente.nombre_original, v_existente.huella_archivo)
        is distinct from ('familia', p_familia, p_area, p_usuario, p_importe_centavos, p_fecha, v_referencia, v_nombre, p_huella) then
      perform privado.clave_reutilizada();
    end if;
    return query select v_existente.id, false;
    return;
  end if;
  -- Misma forma de ruta que los documentos: <carpeta>/<identificador>.<extensión>.
  if privado.alumno_de_ruta(p_ruta) is distinct from p_familia then
    raise exception 'El archivo no corresponde a esa familia.' using errcode = 'P0001';
  end if;
  select o.metadata ->> 'mimetype' as mime, (o.metadata ->> 'size')::bigint as tamano into v_objeto
  from storage.objects o
  where o.bucket_id = 'comprobantes-pagos' and o.name = p_ruta;
  if not found then
    raise exception 'No encontramos el comprobante subido. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;

  begin
    insert into public.pagos (area_id, familia_id, origen, medio, importe_declarado_centavos, fecha_pago, referencia, estado,
      ruta, nombre_original, huella_archivo, tipo_mime, tamano_bytes, registrado_por, clave_operacion)
    values (p_area, p_familia, 'familia', 'transferencia', p_importe_centavos, p_fecha, v_referencia, 'en_revision',
      p_ruta, v_nombre, p_huella, v_objeto.mime, v_objeto.tamano, p_usuario, p_clave)
    returning id into v_id;
  exception when unique_violation then
    -- Otro envío con la misma clave confirmó primero.
    select * into v_existente from public.pagos where clave_operacion = p_clave;
    if not found then
      raise exception 'Ese comprobante ya está registrado.' using errcode = 'P0001';
    end if;
    if (v_existente.origen, v_existente.familia_id, v_existente.area_id, v_existente.registrado_por, v_existente.importe_declarado_centavos,
        v_existente.fecha_pago, v_existente.referencia, v_existente.nombre_original, v_existente.huella_archivo)
        is distinct from ('familia', p_familia, p_area, p_usuario, p_importe_centavos, p_fecha, v_referencia, v_nombre, p_huella) then
      perform privado.clave_reutilizada();
    end if;
    return query select v_existente.id, false;
    return;
  end;
  perform privado.registrar('pago', v_id, null, 'enviar_comprobante',
    jsonb_build_object('familia_id', p_familia, 'area_id', p_area, 'importe_declarado_centavos', p_importe_centavos, 'fecha_pago', p_fecha), p_usuario);
  return query select v_id, true;
end;
$_$;

CREATE FUNCTION public.historial_cargos(p_alumno uuid DEFAULT NULL::uuid, p_abiertos boolean DEFAULT false, p_anio integer DEFAULT NULL::integer, p_hasta date DEFAULT NULL::date, p_hasta_id uuid DEFAULT NULL::uuid, p_extra integer DEFAULT 20, p_tienda_familia uuid DEFAULT NULL::uuid, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_limite integer;
  v_filas jsonb;
  v_total integer;
  v_anios jsonb;
begin
  perform privado.validar_cursor(p_hasta, p_hasta_id, p_extra, p_anio);
  if p_abiertos is null then
    raise exception 'Elige qué cargos consultar.' using errcode = '22023';
  end if;

  -- Una sola consulta: la función es stable y PostgREST la ejecuta en una
  -- transacción de solo lectura.
  with base as (
    select c.id, c.area_id, c.voucher_id, c.origen, c.familia_id, c.pedido_id, c.alumno_id, c.asignacion_id, c.plan_nombre, c.periodo_desde, c.periodo_hasta, c.vence_el,
      c.tarifa_centavos, c.beneficios, c.modo, c.motivo_importe, c.importe_centavos, c.emitido_en,
      c.anulado_en, c.motivo_anulacion, coalesce(a.aplicado, 0)::bigint as aplicado
    from public.cargos c
    left join lateral (
      select sum(ap.importe_centavos) as aplicado from public.aplicaciones_pago ap where ap.cargo_id = c.id
    ) a on true
    where (p_area is null or c.area_id = p_area) and (p_alumno is null or c.alumno_id = p_alumno)
      and (p_tienda_familia is null or c.familia_id = p_tienda_familia)
      and (
        (p_abiertos and c.anulado_en is null and c.importe_centavos > coalesce(a.aplicado, 0))
        or (not p_abiertos and (c.anulado_en is not null or c.importe_centavos <= coalesce(a.aplicado, 0)))
      )
  ),
  anios as (
    select coalesce(jsonb_agg(x.anio order by x.anio desc), '[]') as lista
    from (select distinct extract(year from b.periodo_desde)::integer as anio from base b) x
  ),
  sel as (
    select b.*, row_number() over (
      order by case when p_abiertos then b.periodo_desde end asc, case when p_abiertos then b.id end asc,
               b.periodo_desde desc, b.id desc
    ) as n
    from base b
    where p_anio is null or extract(year from b.periodo_desde)::integer = p_anio
  ),
  corte as (
    -- Filas ya mostradas: las que van hasta la clave del cursor, aunque esa
    -- fila haya cambiado de lista (se pagó o se anuló) desde que se cargó.
    select least(
      (select count(*) from sel s where p_hasta is not null and case when p_abiertos
         then (s.periodo_desde, s.id) <= (p_hasta, p_hasta_id)
         else (s.periodo_desde, s.id) >= (p_hasta, p_hasta_id) end)::integer + p_extra,
      300) as limite
  )
  select (select count(*) from sel)::integer, anios.lista, corte.limite,
    coalesce((select jsonb_agg(to_jsonb(s) - 'n' order by s.n) from sel s where s.n <= corte.limite), '[]')
  into v_total, v_anios, v_limite, v_filas
  from anios, corte;

  return jsonb_build_object('total', v_total, 'anios', v_anios, 'filas', v_filas, 'mas', v_total > v_limite, 'tope', v_limite >= 300 and v_total > 300);
end;
$$;

CREATE FUNCTION public.historial_pagos_cuenta(p_familia uuid DEFAULT NULL::uuid, p_anio integer DEFAULT NULL::integer, p_hasta date DEFAULT NULL::date, p_hasta_id uuid DEFAULT NULL::uuid, p_extra integer DEFAULT 20, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_previas integer := 0;
  v_limite integer;
  v_total integer;
  v_importe bigint;
  v_filas jsonb;
  v_anios jsonb;
begin
  perform privado.validar_cursor(p_hasta, p_hasta_id, p_extra, p_anio);

  select coalesce(jsonb_agg(distinct extract(year from p.fecha_pago)::integer order by extract(year from p.fecha_pago)::integer desc), '[]')
  into v_anios
  from public.pagos p
  where (p_area is null or p.area_id = p_area) and p.estado in ('validado', 'anulado', 'vinculado') and (p_familia is null or p.familia_id = p_familia);

  select count(*), coalesce(sum(p.importe_centavos) filter (where p.estado = 'validado' and p.medio <> 'nota_credito'), 0)
  into v_total, v_importe
  from public.pagos p
  where (p_area is null or p.area_id = p_area) and p.estado in ('validado', 'anulado', 'vinculado')
    and (p_familia is null or p.familia_id = p_familia)
    and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1));

  if p_hasta is not null then
    select count(*) into v_previas
    from public.pagos p
    where (p_area is null or p.area_id = p_area) and p.estado in ('validado', 'anulado', 'vinculado')
      and (p_familia is null or p.familia_id = p_familia)
      and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1))
      and (p.fecha_pago, p.id) >= (p_hasta, p_hasta_id);
  end if;
  v_limite := least(v_previas + p_extra, 300);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id, 'area_id', p.area_id, 'familia_id', p.familia_id, 'familia', f.nombre, 'origen', p.origen, 'medio', p.medio,
      'importe_declarado_centavos', p.importe_declarado_centavos, 'importe_centavos', p.importe_centavos,
      'fecha_pago', p.fecha_pago, 'referencia', p.referencia, 'estado', p.estado, 'observacion', p.observacion,
      'nombre_original', p.nombre_original, 'registrado_en', p.registrado_en, 'revisado_en', p.revisado_en,
      'recibo_numero', p.recibo_numero, 'anulado_en', p.anulado_en, 'motivo_anulacion', p.motivo_anulacion,
      'aplicado', coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.pago_id = p.id), 0),
      'devuelto', coalesce((select sum(d.importe_centavos) from public.devoluciones d where d.pago_id = p.id and d.anulada_en is null), 0)
    ) order by p.fecha_pago desc, p.id desc), '[]')
  into v_filas
  from (
    select p.* from public.pagos p
    where (p_area is null or p.area_id = p_area) and p.estado in ('validado', 'anulado', 'vinculado')
      and (p_familia is null or p.familia_id = p_familia)
      and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1))
    order by p.fecha_pago desc, p.id desc
    limit v_limite
  ) p
  left join public.familias f on f.id = p.familia_id;

  return jsonb_build_object(
    'total', v_total, 'importe_validado_centavos', v_importe, 'anios', v_anios, 'filas', v_filas,
    'mas', v_total > v_limite, 'tope', v_limite >= 300 and v_total > 300
  );
end;
$$;

CREATE FUNCTION public.resultado_pago(p_pago uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_pago public.pagos;
  v_propuesta public.propuestas_pago;
  v_admin boolean := privado.area_de_pago(p_pago) in (select privado.areas_visibles());
begin
  select * into v_pago from public.pagos p
  where p.id = p_pago and (v_admin or p.familia_id in (select privado.familias_vigentes_del_usuario()));
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_propuesta from public.propuestas_pago where pago_id = p_pago;
  return jsonb_build_object(
    'pago_id', v_pago.id, 'area_id', v_pago.area_id, 'estado', v_pago.estado, 'recibo_numero', v_pago.recibo_numero,
    'declarado_centavos', v_pago.importe_declarado_centavos, 'recibido_centavos', v_pago.importe_centavos,
    'modo', v_propuesta.modo, 'credito_pedido_centavos', v_propuesta.credito_centavos,
    'credito_aprobado_centavos', (select o.credito_centavos from public.operaciones_cobro o
      where o.pago_id = p_pago and o.tipo in ('comprobante', 'oficina')),
    'vinculado_a_recibo', (select x.recibo_numero from public.pagos x where x.id = v_pago.vinculado_a),
    'explicaciones', (select coalesce(jsonb_agg(jsonb_build_object('tipo', o.tipo, 'texto', o.explicacion, 'fecha', o.creado_en)
        order by o.creado_en, o.id), '[]')
      from public.operaciones_cobro o where o.pago_id = p_pago and o.explicacion is not null),
    'lineas', (select coalesce(jsonb_agg(jsonb_build_object(
        'cargo_id', case when v.visible then c.id end, 'concepto', case when v.visible then c.plan_nombre end,
        'origen', case when v.visible then c.origen end,
        'alumno', case when v.visible then (select al.nombres || ' ' || al.apellidos from public.alumnos al where al.id = c.alumno_id) end,
        'periodo_desde', case when v.visible then c.periodo_desde end, 'periodo_hasta', case when v.visible then c.periodo_hasta end,
        'pedido_centavos', l.importe_centavos, 'aprobado_centavos', coalesce(ap.total, 0)) order by c.vence_el, c.id), '[]')
      from (select importe_centavos, cargo_id from public.propuesta_lineas where propuesta_id = v_propuesta.id) l
      full join (select a.cargo_id, sum(a.importe_centavos)::integer as total
        from public.operaciones_cobro o join public.operacion_cobro_aplicaciones oa on oa.operacion_id = o.id
        join public.aplicaciones_pago a on a.id = oa.aplicacion_id
        where o.pago_id = p_pago and o.tipo in ('comprobante', 'oficina') group by a.cargo_id) ap on ap.cargo_id = l.cargo_id
      join public.cargos c on c.id = coalesce(l.cargo_id, ap.cargo_id)
      cross join lateral (select v_admin or c.familia_id in (select privado.familias_vigentes_del_usuario())
        or c.alumno_id in (select privado.alumnos_vigentes_del_usuario()) as visible) v));
end;
$$;

CREATE FUNCTION public.saldo_cargos(p_corte date DEFAULT NULL::date, p_area uuid DEFAULT NULL::uuid) RETURNS TABLE(cargos bigint, aplicado bigint, pendiente bigint, cantidad bigint) LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_corte date := privado.validar_corte(p_corte);
begin
  return query
    with corte as (select v_corte as dia),
    c as (
      select c.id, c.importe_centavos
      from public.cargos c, corte
      where c.anulado_en is null and (p_area is null or c.area_id = p_area) and (corte.dia is null or c.periodo_desde <= corte.dia)
    ),
    ap as (
      select a.cargo_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.cargo_id in (select id from c) and privado.pago_en_corte(a.pago_id, corte.dia)
      group by a.cargo_id
    )
    select coalesce(sum(c.importe_centavos), 0)::bigint,
      coalesce(sum(ap.aplicado), 0)::bigint,
      coalesce(sum(c.importe_centavos - coalesce(ap.aplicado, 0)), 0)::bigint,
      count(c.id)::bigint
    from c left join ap on ap.cargo_id = c.id;
end;
$$;

CREATE FUNCTION public.saldos_familias(p_corte date DEFAULT NULL::date, p_area uuid DEFAULT NULL::uuid) RETURNS TABLE(familia_id uuid, pagado bigint, aplicado bigint, a_favor bigint, pendiente_alumnos bigint, pagos bigint) LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_corte date := privado.validar_corte(p_corte);
begin
  return query
    with corte as (select v_corte as dia),
    p as (
      select p.id, p.familia_id, p.importe_centavos
      from public.pagos p, corte
      where p.estado = 'validado' and (p_area is null or p.area_id = p_area) and (corte.dia is null or p.fecha_pago <= corte.dia)
    ),
    ap_pago as (
      select a.pago_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.pago_id in (select id from p) and privado.cargo_en_corte(a.cargo_id, corte.dia)
      group by a.pago_id
    ),
    dv as (
      select d.pago_id, sum(d.importe_centavos) as devuelto from public.devoluciones d, corte
      where d.pago_id in (select id from p) and d.anulada_en is null and (corte.dia is null or d.fecha <= corte.dia)
      group by d.pago_id
    ),
    c as (
      select c.id, c.alumno_id, c.familia_id, c.importe_centavos
      from public.cargos c, corte
      where c.anulado_en is null and (p_area is null or c.area_id = p_area) and (corte.dia is null or c.periodo_desde <= corte.dia)
    ),
    ap_cargo as (
      select a.cargo_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.cargo_id in (select id from c) and privado.pago_en_corte(a.pago_id, corte.dia)
      group by a.cargo_id
    ),
    -- Cargos de academia por los alumnos vinculados; de tienda, por el pedido.
    deuda as (
      select x.familia_id, sum(c.importe_centavos - coalesce(ap.aplicado, 0)) as pendiente
      from c
      left join ap_cargo ap on ap.cargo_id = c.id
      cross join lateral (
        select fa.familia_id from public.familia_alumnos fa
        where fa.alumno_id = c.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
        union all
        select c.familia_id where c.familia_id is not null
      ) x
      group by x.familia_id
    ),
    pagos_familia as (
      select p.familia_id, sum(p.importe_centavos) as pagado, sum(coalesce(ap.aplicado, 0) + coalesce(dv.devuelto, 0)) as aplicado, count(*) as pagos
      from p left join ap_pago ap on ap.pago_id = p.id left join dv on dv.pago_id = p.id
      group by p.familia_id
    )
    select f.id,
      coalesce(pf.pagado, 0)::bigint,
      coalesce(pf.aplicado, 0)::bigint,
      coalesce(pf.pagado - pf.aplicado, 0)::bigint,
      coalesce(d.pendiente, 0)::bigint,
      coalesce(pf.pagos, 0)::bigint
    from public.familias f
    left join pagos_familia pf on pf.familia_id = f.id
    left join deuda d on d.familia_id = f.id;
end;
$$;

CREATE FUNCTION public.servicio_comprobantes_huerfanos(p_horas integer DEFAULT 24) RETURNS TABLE(ruta text, creado_en timestamp with time zone) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select o.name, o.created_at from storage.objects o
  where o.bucket_id = 'comprobantes-pagos'
    and o.created_at < now() - make_interval(hours => greatest(coalesce(p_horas, 24), 24))
    and not exists (select 1 from public.pagos p where p.ruta = o.name)
  order by o.created_at, o.name
$$;

CREATE FUNCTION privado.area_de_pago(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select area_id from public.pagos where id = p_id
$$;

CREATE FUNCTION privado.area_de_cargo(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select area_id from public.cargos where id = p_id
$$;

CREATE FUNCTION privado.area_de_cuenta(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select area_id from public.cuentas_financieras where id = p_id
$$;

CREATE FUNCTION privado.area_de_aplicacion(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select area_id from public.aplicaciones_pago where id = p_id
$$;

CREATE FUNCTION privado.destinos_de_area(p_familia uuid, p_area uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_familia is null or not exists (select 1 from privado.familias_vigentes_del_usuario() f where f = p_familia) then
    raise exception 'No puedes enviar pagos para esa familia.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'familia', (select jsonb_build_object('id', f.id, 'nombre', f.nombre) from public.familias f where f.id = p_familia),
    'area', (select jsonb_build_object('id', ar.id, 'clave', ar.clave, 'nombre', ar.nombre, 'responsable', ar.responsable, 'instrucciones_pago', ar.instrucciones_pago) from public.areas_financieras ar where ar.id = p_area),
    'credito_centavos', privado.saldo_libre(p_familia, p_area),
    'en_revision_centavos', (select coalesce(sum(p.importe_declarado_centavos), 0) from public.pagos p
      where p.familia_id = p_familia and p.area_id = p_area and p.estado = 'en_revision'),
    'cargos', (select coalesce(jsonb_agg(jsonb_build_object(
        'cargo_id', c.id, 'voucher_id', c.voucher_id, 'origen', c.origen, 'concepto', c.plan_nombre,
        'alumno_id', c.alumno_id, 'alumno', case when a.id is null then null else a.nombres || ' ' || a.apellidos end,
        'pedido_id', c.pedido_id, 'pedido_numero', pe.numero, 'reserva_vence_en', pe.reserva_vence_en,
        'periodo_desde', c.periodo_desde, 'periodo_hasta', c.periodo_hasta, 'vence_el', c.vence_el,
        'importe_centavos', e.importe_centavos, 'pendiente_centavos', e.pendiente_centavos,
        'en_revision_propio_centavos', coalesce(r.total, 0))
        order by a.nombres nulls last, a.apellidos, c.vence_el, c.emitido_en, c.id), '[]')
      from privado.estado_destinos(p_familia, p_area, null, null) e
      join public.cargos c on c.id = e.cargo_id
      left join public.alumnos a on a.id = c.alumno_id
      left join public.pedidos pe on pe.id = c.pedido_id
      left join lateral (select sum(l.importe_centavos)::integer as total
        from public.propuesta_lineas l join public.propuestas_pago pr on pr.id = l.propuesta_id
        join public.pagos p on p.id = pr.pago_id
        where l.cargo_id = c.id and p.familia_id = p_familia and p.estado = 'en_revision') r on true
      where e.estado = 'vigente' and a.archivado_en is null));
end;
$$;

create function privado.cargo_de_cuenta(p_area uuid, p_origen text, p_familia uuid, p_concepto text, p_importe integer, p_vence date, p_motivo text,
  p_voucher uuid, p_solicitud uuid, p_actor uuid, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_hoy date := privado.hoy();
begin
  if p_importe is null or p_importe <= 0 or p_importe > 50000000 then
    raise exception 'El importe debe ser mayor que cero y como máximo $500,000.' using errcode = 'P0001';
  end if;
  insert into public.cargos (area_id, origen, familia_id, voucher_id, solicitud_id, plan_nombre, periodo_desde, periodo_hasta, vence_el, modo, motivo_importe,
    importe_centavos, emitido_por, clave_operacion)
  values (p_area, p_origen, p_familia, p_voucher, p_solicitud, p_concepto, v_hoy, v_hoy, greatest(coalesce(p_vence, v_hoy), v_hoy), 'manual', p_motivo,
    p_importe, p_actor, p_clave) returning id into v_id;
  perform privado.registrar('cargo', v_id, null, 'emitir_cargo',
    jsonb_build_object('origen', p_origen, 'familia_id', p_familia, 'concepto', p_concepto, 'importe_centavos', p_importe), p_actor);
  perform privado.aplicar_saldo(v_id, p_actor, md5(p_clave::text || ':saldo')::uuid);
  return v_id;
end;
$$;

create function public.admin_cargo_manual(p_familia uuid, p_area uuid, p_concepto text, p_importe_centavos integer, p_vence date, p_motivo text, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_concepto text := privado.texto_requerido(p_concepto, 'el concepto', 120);
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_previo public.cargos;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = p_familia and archivado_en is null for no key update;
  if not found then
    raise exception 'Elige una cuenta activa.' using errcode = 'P0001';
  end if;
  select * into v_previo from public.cargos where clave_operacion = p_clave;
  if found then
    if (v_previo.familia_id, v_previo.area_id, v_previo.plan_nombre, v_previo.importe_centavos) is distinct from (p_familia, v_area, v_concepto, p_importe_centavos) then
      perform privado.clave_reutilizada();
    end if;
    return v_previo.id;
  end if;
  return privado.cargo_de_cuenta(v_area, 'manual', p_familia, v_concepto, p_importe_centavos, p_vence, v_motivo, null, null, (select auth.uid()), p_clave);
end;
$$;

create function public.admin_nota_credito(p_cargo uuid, p_importe_centavos integer, p_motivo text, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_area uuid := privado.area_de_cargo(p_cargo);
  v_actor uuid := privado.exigir_area(v_area);
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la nota de crédito', 80);
  v_responsable record;
  v_previo public.pagos;
  v_id uuid;
  v_recibo integer;
begin
  -- Reduce lo que se debe sin que entre dinero. Es un pago interno: conserva número, historial y anulación.
  perform privado.exigir_clave(p_clave);
  if v_area is null then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  select * into v_responsable from privado.familia_responsable_de_cargo(p_cargo);
  if v_responsable.familia_id is null then
    raise exception 'El cargo no tiene una única cuenta responsable.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_responsable.familia_id for update;
  select * into v_previo from public.pagos where clave_operacion = p_clave;
  if found then
    if (v_previo.medio, v_previo.importe_centavos, v_previo.referencia) is distinct from ('nota_credito', p_importe_centavos, v_motivo)
      or not exists (select 1 from public.aplicaciones_pago where pago_id = v_previo.id and cargo_id = p_cargo) then
      perform privado.clave_reutilizada();
    end if;
    return v_previo.id;
  end if;
  perform privado.importe_movimiento(p_importe_centavos);
  v_recibo := privado.siguiente_numero('recibo');
  insert into public.pagos (area_id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, referencia, estado,
    registrado_por, revisado_por, revisado_en, recibo_numero, clave_operacion)
  values (v_area, v_responsable.familia_id, 'administracion', 'nota_credito', p_importe_centavos, p_importe_centavos, privado.hoy(), v_motivo, 'validado',
    v_actor, v_actor, now(), v_recibo, p_clave) returning id into v_id;
  perform privado.registrar('pago', v_id, null, 'nota_credito', jsonb_build_object('cargo_id', p_cargo, 'importe_centavos', p_importe_centavos, 'motivo', v_motivo), v_actor);
  perform public.admin_aplicar_pago(v_id, p_cargo, p_importe_centavos, md5(p_clave::text || ':aplicar')::uuid);
  return v_id;
end;
$$;

create function privado.liberar_cargo(p_cargo uuid, p_motivo text, p_actor uuid, p_clave uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_pagos uuid[];
  v_ap record;
  v_total integer := 0;
begin
  -- Devuelve al saldo a favor todo lo aplicado, con una corrección por aplicación. Mismo orden de bloqueo que un pedido: pagos y cargo.
  loop
    begin
      select coalesce(array_agg(x.id), '{}') into v_pagos from (
        select p.id from public.pagos p where p.id in (select a.pago_id from public.aplicaciones_pago a where a.cargo_id = p_cargo) order by p.id for update) x;
      perform 1 from public.cargos where id = p_cargo for update;
      if exists (select 1 from public.aplicaciones_pago a where a.cargo_id = p_cargo and a.pago_id <> all (v_pagos)) then
        raise exception 'otro pago' using errcode = 'HTM03';
      end if;
      exit;
    exception when sqlstate 'HTM03' then null;
    end;
  end loop;
  for v_ap in
    select a.id, a.pago_id, a.importe_centavos from public.aplicaciones_pago a
    where a.cargo_id = p_cargo and a.corrige_id is null and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
    order by a.creado_en, a.id
  loop
    insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, origen, creado_por, clave_operacion)
    values (v_ap.pago_id, p_cargo, -v_ap.importe_centavos, v_ap.id, left(p_motivo, 300), 'cancelacion', p_actor, md5(p_clave::text || ':' || v_ap.id::text)::uuid);
    v_total := v_total + v_ap.importe_centavos;
  end loop;
  return v_total;
end;
$$;

create function public.cuentas_por_area(p_familia uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_familia_propia(p_familia);
  return (select jsonb_agg(jsonb_build_object('area_id', a.id, 'clave', a.clave, 'nombre', a.nombre, 'responsable', a.responsable, 'a_favor_centavos', privado.saldo_libre(p_familia, a.id),
    'pendiente_centavos', x.pendiente, 'vencido_centavos', x.vencido, 'cargos', x.cargos, 'proximo_vencimiento', x.proximo,
    'en_revision_centavos', (select coalesce(sum(p.importe_declarado_centavos), 0) from public.pagos p where p.familia_id = p_familia and p.area_id = a.id and p.estado = 'en_revision')) order by a.orden)
  from public.areas_financieras a cross join lateral (
    select coalesce(sum(e.pendiente_centavos), 0) as pendiente, coalesce(sum(e.pendiente_centavos) filter (where c.vence_el < privado.hoy()), 0) as vencido, count(*) as cargos, min(c.vence_el) as proximo
    from privado.estado_destinos(p_familia, a.id, null, null) e join public.cargos c on c.id = e.cargo_id where e.estado in ('vigente', 'reserva_vencida')) x);
end;
$$;
