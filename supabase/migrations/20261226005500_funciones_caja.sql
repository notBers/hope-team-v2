-- HOPE TEAM V2 · Funciones · caja
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.comprobar_pago_en_caja() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_vigentes integer;
  v_neto integer;
  v_importe integer;
begin
  select count(*) filter (
      where m.revierte_id is null
        and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id)
    )::integer,
    coalesce(sum(m.importe_centavos), 0)::integer
  into v_vigentes, v_neto
  from public.movimientos_financieros m
  where m.pago_id = new.pago_id;
  select importe_centavos into v_importe from public.pagos where id = new.pago_id;
  if v_vigentes > 1 or v_neto not in (0, coalesce(v_importe, 0)) then
    raise exception 'Este pago ya está registrado en caja o banco.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

CREATE FUNCTION privado.cuenta_activa(p_cuenta uuid) RETURNS public.cuentas_financieras LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cuenta public.cuentas_financieras;
begin
  select * into v_cuenta from public.cuentas_financieras where id = p_cuenta for share;
  if not found or v_cuenta.archivado_en is not null then
    raise exception 'Elige una cuenta activa.' using errcode = 'P0001';
  end if;
  return v_cuenta;
end;
$$;

CREATE FUNCTION privado.exigir_pago_validado_caja() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.pago_id is not null and new.revierte_id is null and not exists (
    select 1 from public.pagos where id = new.pago_id and estado = 'validado'
  ) then
    raise exception 'Solo un pago validado entra en caja o banco.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

CREATE FUNCTION privado.impedir_cambio_caja() RETURNS trigger LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'Los movimientos de caja y banco no se modifican ni se borran. Registra una corrección.' using errcode = 'P0001';
end;
$$;

CREATE FUNCTION privado.impedir_cambio_movimiento() RETURNS trigger LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'Los movimientos de pago no se modifican ni se borran. Registra una corrección.' using errcode = 'P0001';
end;
$$;

CREATE FUNCTION privado.importe_movimiento(p_importe integer) RETURNS void LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  if p_importe is null or p_importe <= 0 or p_importe > 50000000 then
    raise exception 'El importe debe ser mayor que cero y como máximo $500,000.' using errcode = 'P0001';
  end if;
end;
$$;

CREATE FUNCTION privado.validar_fecha_movimiento(p_fecha date) RETURNS void LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if p_fecha is null then
    raise exception 'Indica la fecha del movimiento.' using errcode = 'P0001';
  end if;
  if p_fecha > privado.hoy() then
    raise exception 'La fecha del movimiento no puede ser futura.' using errcode = 'P0001';
  end if;
  if p_fecha < date '2020-01-01' then
    raise exception 'La fecha del movimiento es demasiado antigua.' using errcode = 'P0001';
  end if;
end;
$$;

CREATE FUNCTION public.admin_archivar_cuenta_financiera(p_cuenta uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_cuenta(p_cuenta));
  v_cuenta public.cuentas_financieras;
  v_saldo integer;
begin
  select * into v_cuenta from public.cuentas_financieras where id = p_cuenta for update;
  if not found then
    raise exception 'No existe esa cuenta.' using errcode = 'P0001';
  end if;
  if v_cuenta.archivado_en is not null then
    raise exception 'La cuenta ya está archivada.' using errcode = 'P0001';
  end if;
  select coalesce(sum(importe_centavos), 0)::integer into v_saldo from public.movimientos_financieros where cuenta_id = p_cuenta;
  if v_saldo <> 0 then
    raise exception 'La cuenta tiene un saldo de %. Solo se archiva con saldo cero.', privado.mxn(v_saldo) using errcode = 'P0001';
  end if;
  update public.cuentas_financieras set archivado_en = now() where id = p_cuenta;
  perform privado.registrar('cuenta_financiera', p_cuenta, null, 'archivar_cuenta', jsonb_build_object('nombre', v_cuenta.nombre), v_actor);
end;
$$;

CREATE FUNCTION public.admin_corregir_movimiento(p_movimiento uuid, p_motivo text, p_reemplazar boolean, p_cuenta uuid, p_tipo text, p_fecha date, p_concepto text, p_referencia text, p_importe_centavos integer, p_clave uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_movimiento(p_movimiento));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_original public.movimientos_financieros;
  v_existente public.movimientos_financieros;
  v_reemplazo_previo public.movimientos_financieros;
  v_pago public.pagos;
  v_cuenta public.cuentas_financieras;
  v_tipo text;
  v_concepto text;
  v_referencia text;
  v_efecto integer;
  v_reversion uuid;
  v_reemplazo uuid;
  v_clave_reemplazo uuid := case when p_clave is not null
    then md5(p_clave::text || ':reemplazo')::uuid end;
begin
  perform privado.exigir_clave(p_clave);
  if p_reemplazar is null then
    raise exception 'Indica si la corrección registra un reemplazo.' using errcode = 'P0001';
  end if;
  select * into v_original from public.movimientos_financieros where id = p_movimiento;
  if not found then
    raise exception 'No existe ese movimiento.' using errcode = 'P0001';
  end if;
  -- Orden de bloqueo: pago, movimiento y cuentas.
  if v_original.pago_id is not null then
    select * into v_pago from public.pagos where id = v_original.pago_id for update;
  end if;
  perform 1 from public.movimientos_financieros where id = p_movimiento for update;

  -- Datos del reemplazo, normalizados para comparar un reintento.
  if p_reemplazar then
    if v_original.pago_id is not null then
      v_tipo := 'ingreso';
      v_concepto := v_original.concepto;
      v_referencia := v_original.referencia;
      v_efecto := v_pago.importe_centavos;
      if p_importe_centavos is not null and p_importe_centavos <> v_pago.importe_centavos then
        raise exception 'El importe de un pago es el validado (%). Para otro importe hace falta revisar el pago.', privado.mxn(v_pago.importe_centavos)
          using errcode = 'P0001';
      end if;
      if p_tipo is not null and p_tipo <> 'ingreso' then
        raise exception 'Un pago siempre es un ingreso.' using errcode = 'P0001';
      end if;
    else
      if p_tipo is null or p_tipo not in ('ingreso', 'gasto') then
        raise exception 'Elige si es un ingreso o un gasto.' using errcode = 'P0001';
      end if;
      v_tipo := p_tipo;
      v_concepto := privado.texto_requerido(p_concepto, 'el concepto', 120);
      v_referencia := privado.texto_opcional(p_referencia, 'la referencia', 80);
      perform privado.importe_movimiento(p_importe_centavos);
      v_efecto := case p_tipo when 'ingreso' then p_importe_centavos else -p_importe_centavos end;
    end if;
  end if;

  select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
  if found then
    select * into v_reemplazo_previo from public.movimientos_financieros where clave_operacion = v_clave_reemplazo;
    if (v_existente.revierte_id, v_existente.motivo) is distinct from (p_movimiento, v_motivo)
      or (v_reemplazo_previo.id is not null) <> p_reemplazar
      or (p_reemplazar and (v_reemplazo_previo.cuenta_id, v_reemplazo_previo.tipo, v_reemplazo_previo.fecha, v_reemplazo_previo.concepto,
          v_reemplazo_previo.referencia, v_reemplazo_previo.importe_centavos)
          is distinct from (p_cuenta, v_tipo, p_fecha, v_concepto, v_referencia, v_efecto)) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;

  if exists (select 1 from public.devoluciones where movimiento_id = p_movimiento) then
    raise exception 'Este movimiento es una devolución: anúlala desde el pago.' using errcode = 'P0001';
  end if;
  if v_original.revierte_id is not null then
    raise exception 'Una reversión no se corrige. Corrige el movimiento de reemplazo si hace falta.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.movimientos_financieros where revierte_id = p_movimiento) then
    raise exception 'Este movimiento ya fue corregido. Recarga la página.' using errcode = 'P0001';
  end if;

  if p_reemplazar then
    perform privado.validar_fecha_movimiento(p_fecha);
    if v_original.pago_id is not null and p_fecha < v_pago.fecha_pago then
      raise exception 'El dinero no puede entrar antes de la fecha del pago (%).', to_char(v_pago.fecha_pago, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end if;
  -- Bloquea las cuentas en orden de identificador. La reversión cambia
  -- el saldo de la cuenta original, que debe estar activa.
  perform 1 from public.cuentas_financieras
  where id in (v_original.cuenta_id, case when p_reemplazar then p_cuenta end)
  order by id for share;
  if exists (
    select 1 from public.cuentas_financieras where id = v_original.cuenta_id and archivado_en is not null
  ) then
    raise exception 'Restaura la cuenta original antes de corregir el movimiento.' using errcode = 'P0001';
  end if;
  if p_reemplazar then
    v_cuenta := privado.cuenta_activa(p_cuenta);
    if v_cuenta.area_id <> v_original.area_id then
      raise exception 'El reemplazo debe quedar en una cuenta de la misma área.' using errcode = 'P0001';
    end if;
    if v_original.pago_id is not null then
      perform privado.exigir_cuenta_para_pago(v_cuenta, v_pago);
    end if;
    if (p_cuenta, v_tipo, p_fecha, v_concepto, v_referencia, v_efecto)
        is not distinct from (v_original.cuenta_id, v_original.tipo, v_original.fecha, v_original.concepto, v_original.referencia, v_original.importe_centavos) then
      raise exception 'El reemplazo es igual al movimiento original. Cambia algún dato o revierte sin reemplazo.' using errcode = 'P0001';
    end if;
  end if;

  insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id,
    revierte_id, motivo, registrado_por, clave_operacion)
  values (v_original.cuenta_id, v_original.tipo, v_original.fecha, v_original.concepto, v_original.referencia,
    -v_original.importe_centavos, v_original.pago_id, p_movimiento, v_motivo, v_actor, p_clave)
  returning id into v_reversion;

  if p_reemplazar then
    insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id,
      reemplaza_id, motivo, registrado_por, clave_operacion)
    values (p_cuenta, v_tipo, p_fecha, v_concepto, v_referencia, v_efecto, v_original.pago_id,
      p_movimiento, v_motivo, v_actor, v_clave_reemplazo)
    returning id into v_reemplazo;
  end if;

  perform privado.registrar('movimiento_financiero', p_movimiento, null, 'corregir_movimiento',
    jsonb_build_object('reversion_id', v_reversion, 'reemplazo_id', v_reemplazo, 'motivo', v_motivo,
      'antes', jsonb_build_object('cuenta_id', v_original.cuenta_id, 'tipo', v_original.tipo, 'fecha', v_original.fecha,
        'concepto', v_original.concepto, 'importe_centavos', v_original.importe_centavos),
      'despues', case when p_reemplazar then jsonb_build_object('cuenta_id', p_cuenta, 'tipo', v_tipo, 'fecha', p_fecha,
        'concepto', v_concepto, 'importe_centavos', v_efecto) end,
      'pago_id', v_original.pago_id), v_actor);
  return v_reversion;
end;
$$;

CREATE FUNCTION public.admin_crear_cuenta_financiera(p_nombre text, p_tipo text, p_area uuid DEFAULT NULL::uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_actor uuid := (select auth.uid());
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la cuenta', 80);
  v_id uuid;
begin
  if p_tipo is null or p_tipo not in ('caja', 'banco') then
    raise exception 'Elige si es una caja o una cuenta bancaria.' using errcode = 'P0001';
  end if;
  begin
    insert into public.cuentas_financieras (area_id, nombre, tipo, creado_por) values (v_area, v_nombre, p_tipo, v_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Ya existe una cuenta con ese nombre.' using errcode = 'P0001';
  end;
  perform privado.registrar('cuenta_financiera', v_id, null, 'crear_cuenta',
    jsonb_build_object('nombre', v_nombre, 'tipo', p_tipo), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_historial_movimientos(p_cuenta uuid DEFAULT NULL::uuid, p_tipo text DEFAULT NULL::text, p_estado text DEFAULT NULL::text, p_texto text DEFAULT NULL::text, p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date, p_limite integer DEFAULT 25, p_desplazamiento integer DEFAULT 0, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := privado.areas_para_leer(p_area);
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  if p_tipo is not null and p_tipo not in ('ingreso', 'gasto') then
    raise exception 'Elige ingreso o gasto.' using errcode = 'P0001';
  end if;
  if p_estado is not null and p_estado not in ('vigente', 'revertido', 'reversion', 'reemplazo') then
    raise exception 'Elige un estado válido.' using errcode = 'P0001';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha final es anterior a la inicial.' using errcode = 'P0001';
  end if;

  with base as (
    select m.*, c.nombre as cuenta, p.recibo_numero, f.nombre as familia,
      case
        when m.revierte_id is not null then 'reversion'
        when exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id) then 'revertido'
        when m.reemplaza_id is not null then 'reemplazo'
        else 'vigente'
      end as estado
    from public.movimientos_financieros m
    join public.cuentas_financieras c on c.id = m.cuenta_id
    left join public.pagos p on p.id = m.pago_id
    left join public.familias f on f.id = p.familia_id
    where m.area_id = any (v_areas) and (p_cuenta is null or m.cuenta_id = p_cuenta)
      and (p_tipo is null or m.tipo = p_tipo)
      and (p_desde is null or m.fecha >= p_desde)
      and (p_hasta is null or m.fecha <= p_hasta)
      and (cardinality(v_palabras) = 0 or privado.coincide(
        privado.texto_busqueda(concat_ws(' ', m.concepto, m.referencia, m.motivo, privado.busqueda_pago(f.nombre, null, p.recibo_numero))),
        v_palabras))
  ),
  filtrados as (
    select * from base where p_estado is null or estado = p_estado
  ),
  pagina as (
    select *, row_number() over (order by fecha desc, registrado_en desc, id desc) as n from filtrados
    order by n limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    -- Efecto neto en las cuentas de lo filtrado: reversiones incluidas, con signo.
    'entradas_centavos', (select coalesce(sum(importe_centavos) filter (where importe_centavos > 0), 0) from filtrados),
    'salidas_centavos', (select coalesce(-sum(importe_centavos) filter (where importe_centavos < 0), 0) from filtrados),
    'neto_centavos', (select coalesce(sum(importe_centavos), 0) from filtrados),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'cuenta_id', g.cuenta_id, 'cuenta', g.cuenta, 'tipo', g.tipo, 'fecha', g.fecha, 'concepto', g.concepto,
          'referencia', g.referencia, 'importe_centavos', g.importe_centavos, 'pago_id', g.pago_id, 'revierte_id', g.revierte_id,
          'reemplaza_id', g.reemplaza_id, 'motivo', g.motivo, 'registrado_en', g.registrado_en, 'estado', g.estado,
          'recibo_numero', g.recibo_numero, 'familia', g.familia)
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

CREATE FUNCTION public.admin_registrar_movimiento(p_cuenta uuid, p_tipo text, p_fecha date, p_concepto text, p_referencia text, p_importe_centavos integer, p_clave uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_cuenta(p_cuenta));
  v_concepto text := privado.texto_requerido(p_concepto, 'el concepto', 120);
  v_referencia text := privado.texto_opcional(p_referencia, 'la referencia', 80);
  v_existente public.movimientos_financieros;
  v_efecto integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  if p_tipo is null or p_tipo not in ('ingreso', 'gasto') then
    raise exception 'Elige si es un ingreso o un gasto.' using errcode = 'P0001';
  end if;
  perform privado.importe_movimiento(p_importe_centavos);
  v_efecto := case p_tipo when 'ingreso' then p_importe_centavos else -p_importe_centavos end;

  select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
  if found then
    if (v_existente.cuenta_id, v_existente.tipo, v_existente.fecha, v_existente.concepto, v_existente.referencia,
        v_existente.importe_centavos, v_existente.pago_id, v_existente.revierte_id, v_existente.reemplaza_id)
        is distinct from (p_cuenta, p_tipo, p_fecha, v_concepto, v_referencia, v_efecto, null::uuid, null::uuid, null::uuid) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;

  perform privado.validar_fecha_movimiento(p_fecha);
  perform privado.cuenta_activa(p_cuenta);
  begin
    insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, registrado_por, clave_operacion)
    values (p_cuenta, p_tipo, p_fecha, v_concepto, v_referencia, v_efecto, v_actor, p_clave)
    returning id into v_id;
  exception when unique_violation then
    -- Otro envío con la misma clave confirmó primero.
    select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
    if not found then
      raise;
    end if;
    if (v_existente.cuenta_id, v_existente.tipo, v_existente.fecha, v_existente.concepto, v_existente.referencia,
        v_existente.importe_centavos, v_existente.pago_id)
        is distinct from (p_cuenta, p_tipo, p_fecha, v_concepto, v_referencia, v_efecto, null::uuid) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end;
  perform privado.registrar('movimiento_financiero', v_id, null, 'registrar_movimiento',
    jsonb_build_object('cuenta_id', p_cuenta, 'tipo', p_tipo, 'fecha', p_fecha, 'concepto', v_concepto,
      'importe_centavos', v_efecto), v_actor);
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_reporte_financiero(p_corte date, p_area uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := privado.areas_para_leer(p_area);
  v_resultado jsonb;
begin
  if p_corte is null then
    raise exception 'Indica la fecha de corte.' using errcode = 'P0001';
  end if;
  if p_corte > privado.hoy() then
    raise exception 'La fecha de corte no puede ser futura.' using errcode = 'P0001';
  end if;
  with
  movs as (
    select m.*, c.nombre as cuenta, c.tipo as cuenta_tipo,
      p.recibo_numero, f.nombre as familia, u.email as registrado_por_correo,
      case
        when m.revierte_id is not null then 'reversion'
        when exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id) then 'revertido'
        when m.reemplaza_id is not null then 'reemplazo'
        else 'vigente'
      end as estado
    from public.movimientos_financieros m
    join public.cuentas_financieras c on c.id = m.cuenta_id
    left join public.pagos p on p.id = m.pago_id
    left join public.familias f on f.id = p.familia_id
    left join auth.users u on u.id = m.registrado_por
    where m.fecha <= p_corte and m.area_id = any (v_areas)
  ),
  cuentas as (
    select c.id, c.nombre, c.tipo, c.archivado_en is not null as archivada,
      coalesce(sum(m.importe_centavos) filter (where m.tipo = 'ingreso' and m.pago_id is not null), 0)::bigint as ingresos_pagos,
      coalesce(sum(m.importe_centavos) filter (where m.tipo = 'ingreso' and m.pago_id is null), 0)::bigint as otros_ingresos,
      coalesce(-sum(m.importe_centavos) filter (where m.tipo = 'gasto'), 0)::bigint as gastos,
      coalesce(sum(m.importe_centavos), 0)::bigint as saldo,
      count(m.id)::bigint as movimientos
    from public.cuentas_financieras c
    left join public.movimientos_financieros m on m.cuenta_id = c.id and m.fecha <= p_corte
    where c.area_id = any (v_areas)
    group by c.id
  ),
  pagos_corte as (
    select p.*, f.nombre as familia
    from public.pagos p join public.familias f on f.id = p.familia_id
    where p.estado = 'validado' and p.fecha_pago <= p_corte and p.area_id = any (v_areas)
  ),
  cargos_corte as (
    select c.*, coalesce(a.nombres || ' ' || a.apellidos, privado.etiqueta_origen(c.origen)) as alumno
    from public.cargos c left join public.alumnos a on a.id = c.alumno_id
    where c.periodo_desde <= p_corte and c.anulado_en is null and c.area_id = any (v_areas)
  ),
  aplic as (
    select ap.*
    from public.aplicaciones_pago ap
    where ap.pago_id in (select id from pagos_corte)
      and ap.cargo_id in (select id from cargos_corte)
  ),
  cargos_saldo as (
    select c.*, coalesce((select sum(ap.importe_centavos) from aplic ap where ap.cargo_id = c.id), 0)::bigint as aplicado,
      coalesce((select f.nombre from public.familias f where f.id = c.familia_id),
        (select string_agg(f.nombre, ', ' order by f.nombre)
          from public.familia_alumnos fa join public.familias f on f.id = fa.familia_id
          where fa.alumno_id = c.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))) as familias
    from cargos_corte c
  ),
  pago_caja as (
    select p.id, coalesce(sum(m.importe_centavos), 0)::bigint as en_caja
    from pagos_corte p
    left join public.movimientos_financieros m on m.pago_id = p.id and m.fecha <= p_corte
    group by p.id
  ),
  pagos_saldo as (
    select p.*, coalesce((select sum(ap.importe_centavos) from aplic ap where ap.pago_id = p.id), 0)::bigint as aplicado,
      coalesce((select sum(d.importe_centavos) from public.devoluciones d where d.pago_id = p.id and d.anulada_en is null and d.fecha <= p_corte), 0)::bigint as devuelto,
      pc.en_caja
    from pagos_corte p join pago_caja pc on pc.id = p.id
  ),
  familias_saldo as (
    select f.id, f.nombre,
      coalesce((select sum(p.importe_centavos) from pagos_saldo p where p.familia_id = f.id), 0)::bigint as pagado,
      coalesce((select sum(p.aplicado + p.devuelto) from pagos_saldo p where p.familia_id = f.id), 0)::bigint as aplicado,
      coalesce((select sum(c.importe_centavos - c.aplicado) from cargos_saldo c
        where c.familia_id = f.id or c.alumno_id in (select fa.alumno_id from public.familia_alumnos fa
          where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))), 0)::bigint as pendiente_alumnos
    from public.familias f
    where exists (select 1 from pagos_saldo p where p.familia_id = f.id)
      or exists (select 1 from cargos_saldo c join public.familia_alumnos fa on fa.alumno_id = c.alumno_id
        where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))
      or exists (select 1 from cargos_saldo c where c.familia_id = f.id)
  )
  select jsonb_build_object(
    'corte', p_corte,
    'areas', (select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by orden) from public.areas_financieras where id = any (v_areas)),
    'generado_en', now(),
    'cuentas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'nombre', nombre, 'tipo', tipo, 'archivada', archivada, 'ingresos_pagos', ingresos_pagos,
        'otros_ingresos', otros_ingresos, 'gastos', gastos, 'saldo', saldo, 'movimientos', movimientos)
        order by archivada, tipo, nombre) from cuentas), '[]'),
    'movimientos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'cuenta_id', cuenta_id, 'cuenta', cuenta, 'tipo', tipo, 'fecha', fecha, 'concepto', concepto,
        'referencia', referencia, 'importe_centavos', importe_centavos, 'pago_id', pago_id, 'recibo_numero', recibo_numero,
        'familia', familia, 'estado', estado, 'motivo', motivo, 'revierte_id', revierte_id, 'reemplaza_id', reemplaza_id,
        'registrado_en', registrado_en, 'registrado_por', registrado_por_correo)
        order by fecha, registrado_en, id) from movs), '[]'),
    'cargos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'origen', origen, 'alumno', alumno, 'familias', familias, 'plan', plan_nombre, 'periodo_desde', periodo_desde,
        'periodo_hasta', periodo_hasta, 'vence_el', vence_el, 'importe_centavos', importe_centavos, 'aplicado', aplicado,
        'pendiente', importe_centavos - aplicado)
        order by alumno, periodo_desde, plan_nombre) from cargos_saldo), '[]'),
    'familias', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'nombre', nombre, 'pagado', pagado, 'aplicado', aplicado, 'a_favor', pagado - aplicado,
        'pendiente_alumnos', pendiente_alumnos)
        order by nombre) from familias_saldo), '[]'),
    -- Pagos con fecha hasta el corte que se anularon por error de validación.
    -- No suman en ningún total; se listan para explicar el cambio de un corte
    -- ya exportado.
    'pagos_anulados', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'familia', f.nombre, 'recibo_numero', p.recibo_numero, 'medio', p.medio, 'fecha_pago', p.fecha_pago,
        'importe_centavos', p.importe_centavos, 'anulado_en', p.anulado_en, 'motivo', p.motivo_anulacion,
        'anulado_por', u.email)
        order by p.fecha_pago, p.recibo_numero)
      from public.pagos p
      join public.familias f on f.id = p.familia_id
      left join auth.users u on u.id = p.anulado_por
      where p.estado = 'anulado' and p.fecha_pago <= p_corte and p.area_id = any (v_areas)), '[]'),
    'pagos_sin_registrar', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'familia', familia, 'recibo_numero', recibo_numero, 'medio', medio, 'fecha_pago', fecha_pago,
        'importe_centavos', importe_centavos)
        order by fecha_pago, recibo_numero) from pagos_saldo where en_caja = 0 and medio <> 'nota_credito'), '[]'),
    'totales', jsonb_build_object(
      'devoluciones', (select coalesce(sum(devuelto), 0) from pagos_saldo),
      'notas_credito', (select coalesce(sum(importe_centavos), 0) from pagos_saldo where medio = 'nota_credito'),
      'saldo_cuentas', (select coalesce(sum(saldo), 0) from cuentas),
      'ingresos_pagos', (select coalesce(sum(ingresos_pagos), 0) from cuentas),
      'otros_ingresos', (select coalesce(sum(otros_ingresos), 0) from cuentas),
      'gastos', (select coalesce(sum(gastos), 0) from cuentas),
      'cargos', (select coalesce(sum(importe_centavos), 0) from cargos_saldo),
      'cargos_aplicado', (select coalesce(sum(aplicado), 0) from cargos_saldo),
      'cargos_pendiente', (select coalesce(sum(importe_centavos - aplicado), 0) from cargos_saldo),
      'pagos_validados', (select coalesce(sum(importe_centavos), 0) from pagos_saldo),
      'pagos_validados_cantidad', (select count(*) from pagos_saldo),
      'pagos_aplicado', (select coalesce(sum(aplicado), 0) from pagos_saldo),
      'saldo_a_favor', (select coalesce(sum(importe_centavos - aplicado - devuelto), 0) from pagos_saldo),
      'pagos_en_caja', (select coalesce(sum(en_caja), 0) from pagos_saldo),
      'pagos_en_caja_cantidad', (select count(*) from pagos_saldo where en_caja = importe_centavos),
      'pagos_sin_registrar', (select coalesce(sum(importe_centavos), 0) from pagos_saldo where en_caja = 0 and medio <> 'nota_credito'),
      'pagos_sin_registrar_cantidad', (select count(*) from pagos_saldo where en_caja = 0 and medio <> 'nota_credito'),
      -- Debe ser 0: un pago contado más de una vez o por otro importe.
      'pagos_descuadrados', (select count(*) from pagos_saldo where en_caja not in (0, importe_centavos)),
      'pagos_anulados', (select coalesce(sum(importe_centavos), 0) from public.pagos where estado = 'anulado' and fecha_pago <= p_corte and area_id = any (v_areas)),
      'pagos_anulados_cantidad', (select count(*) from public.pagos where estado = 'anulado' and fecha_pago <= p_corte and area_id = any (v_areas))
    )
  ) into v_resultado;

  return v_resultado;
end;
$$;

CREATE FUNCTION public.admin_restaurar_cuenta_financiera(p_cuenta uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_cuenta(p_cuenta));
  v_cuenta public.cuentas_financieras;
begin
  select * into v_cuenta from public.cuentas_financieras where id = p_cuenta for update;
  if not found then
    raise exception 'No existe esa cuenta.' using errcode = 'P0001';
  end if;
  if v_cuenta.archivado_en is null then
    raise exception 'La cuenta ya está activa.' using errcode = 'P0001';
  end if;
  update public.cuentas_financieras set archivado_en = null where id = p_cuenta;
  perform privado.registrar('cuenta_financiera', p_cuenta, null, 'restaurar_cuenta', jsonb_build_object('nombre', v_cuenta.nombre), v_actor);
end;
$$;

CREATE FUNCTION public.saldos_cuentas(p_corte date DEFAULT NULL::date, p_area uuid DEFAULT NULL::uuid) RETURNS TABLE(cuenta_id uuid, saldo bigint, movimientos bigint) LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_corte date := privado.validar_corte(p_corte);
begin
  return query
    with corte as (select v_corte as dia)
    select c.id, coalesce(sum(m.importe_centavos), 0)::bigint, count(m.id)::bigint
    from public.cuentas_financieras c
    cross join corte
    left join public.movimientos_financieros m on m.cuenta_id = c.id and (corte.dia is null or m.fecha <= corte.dia)
    where p_area is null or c.area_id = p_area
    group by c.id;
end;
$$;

CREATE FUNCTION privado.area_de_movimiento(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select area_id from public.movimientos_financieros where id = p_id
$$;

create function public.admin_devolver_saldo(p_pago uuid, p_importe_centavos integer, p_cuenta uuid, p_fecha date, p_motivo text, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_area(privado.area_de_pago(p_pago));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la devolución', 300);
  v_pago public.pagos;
  v_cuenta public.cuentas_financieras;
  v_previa public.devoluciones;
  v_libre integer;
  v_movimiento uuid;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = (select familia_id from public.pagos where id = p_pago) for no key update;
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_previa from public.devoluciones where clave_operacion = p_clave;
  if found then
    if (v_previa.pago_id, v_previa.importe_centavos, v_previa.motivo, v_previa.fecha) is distinct from (p_pago, p_importe_centavos, v_motivo, p_fecha)
      or (select cuenta_id from public.movimientos_financieros where id = v_previa.movimiento_id) is distinct from p_cuenta then
      perform privado.clave_reutilizada();
    end if;
    return v_previa.id;
  end if;
  if v_pago.estado <> 'validado' or v_pago.medio = 'nota_credito' then
    raise exception 'Solo se devuelve dinero de un pago validado.' using errcode = 'P0001';
  end if;
  perform privado.importe_movimiento(p_importe_centavos);
  perform privado.validar_fecha_movimiento(p_fecha);
  if p_fecha < v_pago.fecha_pago then
    raise exception 'La devolución no puede ser anterior al pago.' using errcode = 'P0001';
  end if;
  v_libre := v_pago.importe_centavos - privado.aplicado_de_pago(p_pago);
  if p_importe_centavos > v_libre then
    raise exception 'De este pago solo quedan % sin aplicar. Corrige antes la aplicación si hace falta.', privado.mxn(v_libre) using errcode = 'P0001';
  end if;
  v_cuenta := privado.cuenta_activa(p_cuenta);
  if v_cuenta.area_id <> v_pago.area_id then
    raise exception 'El dinero debe salir de una cuenta de la misma área.' using errcode = 'P0001';
  end if;
  insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, registrado_por, clave_operacion)
  values (p_cuenta, 'gasto', p_fecha, left('Devolución · ' || privado.concepto_pago(v_pago), 120), -p_importe_centavos, v_actor, md5(p_clave::text || ':caja')::uuid)
  returning id into v_movimiento;
  insert into public.devoluciones (area_id, pago_id, movimiento_id, importe_centavos, fecha, motivo, creado_por, clave_operacion)
  values (v_pago.area_id, p_pago, v_movimiento, p_importe_centavos, p_fecha, v_motivo, v_actor, p_clave) returning id into v_id;
  perform privado.registrar('pago', p_pago, null, 'devolver_saldo', jsonb_build_object('devolucion_id', v_id, 'importe_centavos', p_importe_centavos, 'motivo', v_motivo), v_actor);
  return v_id;
end;
$$;

create function public.admin_anular_devolucion(p_devolucion uuid, p_motivo text, p_clave uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_devolucion public.devoluciones;
  v_mov public.movimientos_financieros;
  v_actor uuid := privado.exigir_area((select area_id from public.devoluciones where id = p_devolucion));
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.pagos where id = (select pago_id from public.devoluciones where id = p_devolucion) for update;
  select * into v_devolucion from public.devoluciones where id = p_devolucion for update;
  if not found then
    raise exception 'No existe esa devolución.' using errcode = 'P0001';
  end if;
  if v_devolucion.anulada_en is not null then
    if v_devolucion.clave_anulacion = p_clave then
      return;
    end if;
    raise exception 'La devolución ya está anulada.' using errcode = 'P0001';
  end if;
  select * into v_mov from public.movimientos_financieros where id = v_devolucion.movimiento_id;
  perform privado.cuenta_activa(v_mov.cuenta_id);
  insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, importe_centavos, revierte_id, motivo, registrado_por, clave_operacion)
  values (v_mov.cuenta_id, v_mov.tipo, v_mov.fecha, v_mov.concepto, -v_mov.importe_centavos, v_mov.id, v_motivo, v_actor, md5(p_clave::text || ':caja')::uuid);
  update public.devoluciones set anulada_en = now(), anulada_por = v_actor, motivo_anulacion = v_motivo, clave_anulacion = p_clave where id = p_devolucion;
  perform privado.registrar('pago', v_devolucion.pago_id, null, 'anular_devolucion', jsonb_build_object('devolucion_id', p_devolucion, 'motivo', v_motivo), v_actor);
end;
$$;
