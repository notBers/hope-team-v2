-- HOPE TEAM V2 · Funciones · nucleo
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.bloquear_archivo(p_huella text) RETURNS void LANGUAGE sql
    SET search_path TO ''
    AS $$ select pg_advisory_xact_lock(hashtextextended(p_huella, 27)) where p_huella is not null $$;

CREATE FUNCTION privado.clave_reutilizada() RETURNS void LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'Esta clave de operación ya se usó para otra operación. Recarga la página.' using errcode = 'P0001';
end;
$$;

CREATE FUNCTION privado.coincide(p_texto text, p_palabras text[]) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO ''
    AS $$
  select not exists (select 1 from unnest(p_palabras) w where strpos(p_texto, w) = 0)
$$;

CREATE FUNCTION privado.destinatario_vigente(p_audiencia text, p_categoria uuid, p_familia uuid, p_alumnos uuid[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.familias f where f.id = p_familia and f.archivado_en is null)
    and (p_audiencia = 'familias' or exists (
      select 1
      from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      join public.matriculas m on m.alumno_id = a.id and m.fecha_baja is null
      where fa.familia_id = p_familia
        and fa.alumno_id = any (p_alumnos)
        and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
        and (p_audiencia = 'academia' or a.categoria_id = p_categoria)
    ))
$$;

CREATE FUNCTION privado.es_administrador() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.administradores a
    where a.user_id = (select auth.uid())
      and public.vinculo_vigente(a.vigente_desde, a.revocado_en)
  )
$$;

CREATE FUNCTION privado.exigir_administrador() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not privado.es_general() and not exists (select 1 from privado.areas_gestionadas()) then
    raise exception 'Esta cuenta no tiene permisos de administración.' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

CREATE FUNCTION privado.exigir_clave(p_clave uuid) RETURNS void LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  if p_clave is null then
    raise exception 'Falta la clave de operación. Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;
end;
$$;

CREATE FUNCTION privado.hora_local(p_fecha date, p_hora time without time zone) RETURNS timestamp with time zone LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select (p_fecha + p_hora) at time zone 'America/Mexico_City' $$;

CREATE FUNCTION privado.hoy() RETURNS date LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select (now() at time zone 'America/Mexico_City')::date $$;

CREATE FUNCTION privado.impedir_borrado() RETURNS trigger LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'El calendario conserva sus registros: cancela en lugar de borrar.' using errcode = 'P0001';
end;
$$;

CREATE FUNCTION privado.motivo_requerido(valor text) RETURNS text LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select privado.texto_requerido(valor, 'el motivo', 300) $$;

CREATE FUNCTION privado.nombre_actor(p_usuario uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(
    (select e.nombre from public.entrenadores e where e.user_id = p_usuario),
    (select 'Administración' from public.administradores a where a.user_id = p_usuario limit 1),
    'Otra cuenta')
$$;

CREATE FUNCTION privado.palabras_busqueda(p_texto text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO ''
    AS $$
  select coalesce(array_agg(distinct w), '{}')
  from (select w from unnest(string_to_array(privado.texto_busqueda(coalesce(p_texto, '')), ' ')) w
        where w <> '' limit 6) x
$$;

CREATE FUNCTION privado.registrar(p_entidad text, p_entidad_id uuid, p_alumno uuid, p_accion text, p_detalle jsonb, p_actor uuid) RETURNS void LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.registro_cambios (entidad, entidad_id, alumno_id, accion, detalle, actor)
  values (p_entidad, p_entidad_id, p_alumno, p_accion, coalesce(p_detalle, '{}'), p_actor)
$$;

CREATE FUNCTION privado.texto_opcional(valor text, campo text, maximo integer) RETURNS text LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  limpio text := regexp_replace(trim(coalesce(valor, '')), '\s+', ' ', 'g');
begin
  if limpio = '' then
    return null;
  end if;
  if length(limpio) > maximo then
    raise exception 'Usa como máximo % caracteres en %.', maximo, campo using errcode = 'P0001';
  end if;
  return limpio;
end;
$$;

CREATE FUNCTION privado.texto_requerido(valor text, campo text, maximo integer DEFAULT 80) RETURNS text LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  limpio text := regexp_replace(trim(coalesce(valor, '')), '\s+', ' ', 'g');
begin
  if limpio = '' then
    raise exception 'Escribe %.', campo using errcode = 'P0001';
  end if;
  if length(limpio) > maximo then
    raise exception 'Usa como máximo % caracteres en %.', maximo, campo using errcode = 'P0001';
  end if;
  return limpio;
end;
$$;

CREATE FUNCTION privado.mxn(p_centavos integer) RETURNS text LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select '$' || to_char(p_centavos / 100.0, 'FM999,999,999,990.00') $$;

CREATE FUNCTION privado.validar_cursor(p_fecha date, p_id uuid, p_extra integer, p_anio integer) RETURNS void LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  if (p_fecha is null) <> (p_id is null) then
    raise exception 'El punto de la lista no es válido.' using errcode = '22023';
  end if;
  if p_extra is null or p_extra < 1 or p_extra > 100 then
    raise exception 'La cantidad de filas no es válida.' using errcode = '22023';
  end if;
  if p_anio is not null and (p_anio < 2000 or p_anio > 2100) then
    raise exception 'Elige un año válido.' using errcode = '22023';
  end if;
end;
$$;

CREATE FUNCTION privado.validar_nuevo_final(p_desde date, p_hasta_actual date, p_hasta date) RETURNS void LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  if p_hasta is null then
    raise exception 'Indica la fecha de fin.' using errcode = 'P0001';
  end if;
  if p_hasta < p_desde then
    raise exception 'La fecha de fin no puede ser anterior al inicio.' using errcode = 'P0001';
  end if;
  if p_hasta_actual is not null and p_hasta >= p_hasta_actual then
    raise exception 'La vigencia ya termina en esa fecha o antes.' using errcode = 'P0001';
  end if;
end;
$$;

CREATE FUNCTION public.es_administrador() RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select privado.es_administrador() $$;

CREATE FUNCTION privado.es_general() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.administradores a where a.user_id = (select auth.uid()) and a.general
    and public.vinculo_vigente(a.vigente_desde, a.revocado_en))
$$;

CREATE FUNCTION public.es_general() RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select privado.es_general()
$$;

CREATE FUNCTION privado.exigir_general() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not privado.es_general() then
    raise exception 'Solo la administración general puede hacerlo.' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

CREATE FUNCTION privado.areas_visibles() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  -- Áreas financieras que el usuario puede consultar. Un cargo general no las abre por sí solo.
  select x.area_id from public.administrador_areas x
  join public.administradores a on a.user_id = x.user_id and public.vinculo_vigente(a.vigente_desde, a.revocado_en)
  where x.user_id = (select auth.uid())
$$;

CREATE FUNCTION privado.areas_gestionadas() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select x.area_id from public.administrador_areas x
  join public.administradores a on a.user_id = x.user_id and public.vinculo_vigente(a.vigente_desde, a.revocado_en)
  where x.user_id = (select auth.uid()) and x.nivel = 'gestion'
$$;

CREATE FUNCTION privado.exigir_area(p_area uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- Sin área no hay registro: la función que llama informa de que no existe.
  if p_area is null then
    return privado.exigir_administrador();
  end if;
  if not exists (select 1 from privado.areas_gestionadas() g where g = p_area) then
    raise exception 'Tu cuenta no administra esta área.' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

CREATE FUNCTION privado.area_para_operar(p_area uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := array(select privado.areas_gestionadas());
begin
  if cardinality(v_areas) = 0 then
    raise exception 'Esta cuenta no tiene permisos de administración.' using errcode = '42501';
  end if;
  if p_area is null then
    if cardinality(v_areas) > 1 then
      raise exception 'Elige el área: equipo o tienda y taller.' using errcode = 'P0001';
    end if;
    return v_areas[1];
  end if;
  if p_area <> all (v_areas) then
    raise exception 'Tu cuenta no administra esta área.' using errcode = '42501';
  end if;
  return p_area;
end;
$$;

CREATE FUNCTION privado.areas_para_leer(p_area uuid) RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_areas uuid[] := array(select privado.areas_visibles());
begin
  if cardinality(v_areas) = 0 then
    raise exception 'Esta cuenta no tiene permisos de administración.' using errcode = '42501';
  end if;
  if p_area is null then
    return v_areas;
  end if;
  if p_area <> all (v_areas) then
    raise exception 'Tu cuenta no consulta esta área.' using errcode = '42501';
  end if;
  return array[p_area];
end;
$$;

CREATE FUNCTION privado.area_de_modulo(p_modulo text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select area_id from public.modulos_area where modulo = p_modulo
$$;

CREATE FUNCTION privado.exigir_modulo(p_modulo text) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from privado.areas_gestionadas() g where g = privado.area_de_modulo(p_modulo)) then
    raise exception 'Tu cuenta no administra este módulo.' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

CREATE FUNCTION privado.administra_modulo(p_modulo text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from privado.areas_visibles() v where v = privado.area_de_modulo(p_modulo))
$$;

CREATE FUNCTION public.administra_modulo(p_modulo text) RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select privado.administra_modulo(p_modulo)
$$;

CREATE FUNCTION public.mis_areas() RETURNS TABLE(id uuid, clave text, nombre text, responsable text, nivel text, modulos text[]) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select a.id, a.clave, a.nombre, a.responsable, x.nivel,
    array(select m.modulo from public.modulos_area m where m.area_id = a.id order by m.modulo)
  from public.administrador_areas x join public.areas_financieras a on a.id = x.area_id
  where x.user_id = (select auth.uid()) and a.id in (select privado.areas_visibles())
  order by a.orden, a.nombre
$$;

CREATE FUNCTION privado.etiqueta_origen(p_origen text) RETURNS text LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case p_origen when 'tienda' then 'Tienda' when 'taller' then 'Taller' when 'servicio' then 'Servicio' else 'Cargo de la cuenta' end
$$;

CREATE FUNCTION privado.exigir_sin_vencidos(p_familia uuid, p_area uuid) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- Regla de la primera aplicación: con adeudos vencidos no se adquieren productos ni servicios.
  -- Se decide por área: deberle al taller no bloquea al equipo.
  if (select bloquea_vencidos from public.areas_financieras where id = p_area) and exists (
    select 1 from privado.estado_destinos(p_familia, p_area, null, null) e join public.cargos c on c.id = e.cargo_id
    where e.estado = 'vigente' and c.vence_el < privado.hoy()
      and not privado.reclamo_en_pausa(p_familia, c.id)) then
    raise exception 'Tienes un adeudo vencido con esta área. Ponte al corriente para continuar.' using errcode = 'P0001';
  end if;
end;
$$;

create function public.general_guardar_administrador(p_usuario uuid, p_nombre text, p_general boolean, p_areas jsonb, p_activo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_general();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre', 80);
begin
  perform 1 from public.administradores order by user_id for update;
  if not exists (select 1 from public.administradores where user_id = p_usuario) then
    raise exception 'No existe esa cuenta administrativa.' using errcode = 'P0001';
  end if;
  if p_usuario = v_actor and (not coalesce(p_general, false) or not coalesce(p_activo, false)) then
    raise exception 'No puedes quitarte tu propio acceso general. Pídeselo a otra persona con acceso general.' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_areas, '[]')) x where x ->> 'nivel' is null or x ->> 'nivel' not in ('consulta', 'gestion')) then
    raise exception 'Elige consulta o gestión para cada área.' using errcode = 'P0001';
  end if;
  update public.administradores set nombre = v_nombre, general = coalesce(p_general, false),
    revocado_en = case when coalesce(p_activo, false) then null else coalesce(revocado_en, now()) end
  where user_id = p_usuario;
  delete from public.administrador_areas where user_id = p_usuario;
  insert into public.administrador_areas (user_id, area_id, nivel)
  select p_usuario, (x ->> 'area_id')::uuid, x ->> 'nivel' from jsonb_array_elements(coalesce(p_areas, '[]')) x;
  perform privado.registrar('administrador', p_usuario, null, 'cambiar_permisos',
    jsonb_build_object('nombre', v_nombre, 'general', p_general, 'areas', p_areas, 'activo', p_activo), v_actor);
end;
$$;

create function public.general_guardar_area(p_area uuid, p_nombre text, p_responsable text, p_instrucciones text, p_bloquea boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_general();
begin
  update public.areas_financieras set nombre = privado.texto_requerido(p_nombre, 'el nombre del área', 60),
    responsable = privado.texto_requerido(p_responsable, 'el responsable', 60),
    instrucciones_pago = privado.texto_opcional(p_instrucciones, 'las instrucciones', 600), bloquea_vencidos = coalesce(p_bloquea, false)
  where id = p_area;
  if not found then
    raise exception 'No existe esa área.' using errcode = 'P0001';
  end if;
  perform privado.registrar('area', p_area, null, 'configurar_area', jsonb_build_object('nombre', p_nombre, 'responsable', p_responsable, 'bloquea_vencidos', p_bloquea), v_actor);
end;
$$;

create function privado.mover_refacciones(p_presupuesto uuid, p_consumir boolean, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  for v in
    select l.variante_id, sum(l.cantidad)::integer as cantidad, max(l.descripcion) as descripcion
    from public.voucher_presupuesto_lineas l where l.presupuesto_id = p_presupuesto and l.variante_id is not null group by l.variante_id order by l.variante_id
  loop
    perform 1 from public.variantes where id = v.variante_id for update;
    if p_consumir and (select existencias from public.variantes where id = v.variante_id) - privado.reservado(v.variante_id) < v.cantidad then
      raise exception 'No hay existencias suficientes de %. Ajusta el inventario o el presupuesto.', v.descripcion using errcode = 'P0001';
    end if;
    update public.variantes set existencias = existencias + case when p_consumir then -v.cantidad else v.cantidad end where id = v.variante_id;
    insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, motivo, creado_por, voucher_id)
    select v.variante_id, case when p_consumir then 'taller' else 'devolucion_taller' end, case when p_consumir then -v.cantidad else v.cantidad end, x.existencias,
      'Voucher ' || (select w.numero from public.voucher_presupuestos b join public.vouchers w on w.id = b.voucher_id where b.id = p_presupuesto), p_actor,
      (select voucher_id from public.voucher_presupuestos where id = p_presupuesto)
    from public.variantes x where x.id = v.variante_id;
  end loop;
end;
$$;

create function privado.finanzas_tablero(p_area uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (select c.id, c.importe_centavos, c.vence_el, c.periodo_desde, privado.aplicado_a_cargo(c.id) as aplicado from public.cargos c where c.area_id = p_area and c.anulado_en is null),
  meses as (select generate_series(date_trunc('month', privado.hoy()) - interval '5 months', date_trunc('month', privado.hoy()), interval '1 month')::date as mes)
  select jsonb_build_object(
    'por_cobrar_centavos', (select coalesce(sum(importe_centavos - aplicado), 0) from c where importe_centavos > aplicado),
    'vencido_centavos', (select coalesce(sum(importe_centavos - aplicado), 0) from c where importe_centavos > aplicado and vence_el < privado.hoy()),
    'vencidos', (select count(*) from c where importe_centavos > aplicado and vence_el < privado.hoy()),
    'por_revisar', (select count(*) from public.pagos where area_id = p_area and estado = 'en_revision'),
    'por_revisar_centavos', (select coalesce(sum(importe_declarado_centavos), 0) from public.pagos where area_id = p_area and estado = 'en_revision'),
    'cobrado_mes_centavos', (select coalesce(sum(importe_centavos), 0) from public.pagos where area_id = p_area and estado = 'validado' and medio <> 'nota_credito' and fecha_pago >= date_trunc('month', privado.hoy())),
    'a_favor_centavos', (select coalesce(sum(importe_centavos - privado.aplicado_de_pago(id)), 0) from public.pagos where area_id = p_area and estado = 'validado'),
    'saldo_cuentas_centavos', (select coalesce(sum(importe_centavos), 0) from public.movimientos_financieros where area_id = p_area),
    'meses', (select jsonb_agg(jsonb_build_object('mes', m.mes,
        'emitido', (select coalesce(sum(importe_centavos), 0) from c where date_trunc('month', periodo_desde) = m.mes),
        'cobrado', (select coalesce(sum(importe_centavos), 0) from public.pagos where area_id = p_area and estado = 'validado' and medio <> 'nota_credito' and date_trunc('month', fecha_pago) = m.mes),
        'gastado', (select coalesce(-sum(importe_centavos), 0) from public.movimientos_financieros where area_id = p_area and tipo = 'gasto' and date_trunc('month', fecha) = m.mes)) order by m.mes) from meses m),
    'comprobantes', (select coalesce(jsonb_agg(x order by x ->> 'registrado_en'), '[]') from (select jsonb_build_object('id', p.id, 'familia', f.nombre, 'importe_centavos', p.importe_declarado_centavos, 'registrado_en', p.registrado_en) x
      from public.pagos p join public.familias f on f.id = p.familia_id where p.area_id = p_area and p.estado = 'en_revision' order by p.registrado_en limit 6) t))
$$;

create function public.tablero_equipo() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_area uuid := privado.area_de_modulo('academia');
begin
  perform privado.areas_para_leer(v_area);
  return privado.finanzas_tablero(v_area) || jsonb_build_object(
    'alumnos_activos', (select count(*) from public.alumnos where archivado_en is null and estado = 'activo'),
    'alumnos_suspendidos', (select count(*) from public.alumnos where archivado_en is null and estado = 'suspendido'),
    'altas_mes', (select count(*) from public.alumnos where archivado_en is null and creado_en >= date_trunc('month', now())),
    'sin_plan', (select count(*) from public.alumnos a where a.archivado_en is null and a.estado = 'activo' and not exists (select 1 from public.matriculas m join public.matricula_planes mp on mp.matricula_id = m.id
      join public.planes p on p.id = mp.plan_id and p.tipo = 'mensualidad' where m.alumno_id = a.id and mp.anulado_en is null and (mp.vigente_hasta is null or mp.vigente_hasta >= privado.hoy()))),
    'documentos_pendientes', (select count(*) from public.documento_versiones where estado = 'pendiente'),
    'solicitudes', (select count(*) from public.solicitudes_servicio where area_id = v_area and estado = 'solicitada'),
    'categorias', (select coalesce(jsonb_agg(jsonb_build_object('nombre', c.nombre, 'alumnos', (select count(*) from public.alumnos a where a.categoria_id = c.id and a.archivado_en is null and a.estado <> 'baja')) order by c.orden, c.nombre), '[]') from public.categorias c where c.archivado_en is null));
end;
$$;

create function public.tablero_comercial() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_area uuid := privado.area_de_modulo('taller');
begin
  perform privado.areas_para_leer(v_area);
  return privado.finanzas_tablero(v_area) || jsonb_build_object(
    'vouchers', (select coalesce(jsonb_object_agg(estado, n), '{}') from (select estado, count(*) n from public.vouchers where area_id = v_area and estado not in ('entregado', 'cancelado') group by estado) x),
    'atrasados', (select count(*) from public.vouchers where area_id = v_area and estado not in ('entregado', 'cancelado', 'listo') and prometido_para < privado.hoy()),
    'sin_mecanico', (select count(*) from public.vouchers where area_id = v_area and estado not in ('entregado', 'cancelado') and mecanico_id is null),
    'carga', (select coalesce(jsonb_agg(jsonb_build_object('mecanico', m.nombre, 'abiertos', (select count(*) from public.vouchers v where v.mecanico_id = m.id and v.estado not in ('entregado', 'cancelado', 'listo'))) order by m.nombre), '[]') from public.mecanicos m where m.archivado_en is null),
    'proximas_entregas', (select coalesce(jsonb_agg(x), '[]') from (select privado.resumen_voucher(v) x from public.vouchers v where v.area_id = v_area and v.estado in ('aprobado', 'en_proceso', 'listo') order by v.prometido_para nulls last, v.numero limit 6) t),
    'pedidos_por_entregar', (select count(*) from public.pedidos where area_id = v_area and estado = 'confirmado'),
    'solicitudes', (select count(*) from public.solicitudes_servicio where area_id = v_area and estado = 'solicitada'),
    'inventario_bajo', (select coalesce(jsonb_agg(jsonb_build_object('producto_id', x.producto_id, 'producto', x.producto, 'variante', x.variante, 'disponible', x.disponible) order by x.disponible, x.producto), '[]') from (
      select p.id as producto_id, p.nombre as producto, v.nombre as variante, v.existencias - privado.reservado(v.id) as disponible from public.variantes v join public.productos p on p.id = v.producto_id
      where v.archivado_en is null and p.archivado_en is null and v.existencias - privado.reservado(v.id) <= v.minimo order by 4, 2 limit 8) x),
    'mas_vendidos', (select coalesce(jsonb_agg(jsonb_build_object('producto', producto_nombre, 'unidades', n) order by n desc), '[]') from (select l.producto_nombre, sum(l.cantidad) n from public.pedido_lineas l join public.pedidos p on p.id = l.pedido_id
      where p.area_id = v_area and p.estado <> 'cancelado' and p.confirmado_en > now() - interval '90 days' group by 1 order by 2 desc limit 5) y));
end;
$$;

CREATE FUNCTION privado.completar_area() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- El área se hereda del registro que manda; la clave compuesta comprueba el resto.
  if new.area_id is null then
    new.area_id := case tg_table_name
      when 'aplicaciones_pago' then (select area_id from public.pagos where id = (to_jsonb(new) ->> 'pago_id')::uuid)
      when 'movimientos_financieros' then (select area_id from public.cuentas_financieras where id = (to_jsonb(new) ->> 'cuenta_id')::uuid)
      when 'operaciones_saldo' then (select area_id from public.cargos where id = (to_jsonb(new) ->> 'cargo_id')::uuid)
      when 'operaciones_cobro' then (select area_id from public.pagos where id = (to_jsonb(new) ->> 'pago_id')::uuid)
    end;
  end if;
  return new;
end;
$$;

CREATE FUNCTION privado.area_del_registro() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  new.area_id := case new.entidad
    when 'pago' then (select area_id from public.pagos where id = new.entidad_id)
    when 'cargo' then (select area_id from public.cargos where id = new.entidad_id)
    when 'aplicacion_pago' then (select area_id from public.aplicaciones_pago where id = new.entidad_id)
    when 'operacion_cobro' then (select area_id from public.operaciones_cobro where id = new.entidad_id)
    when 'movimiento_financiero' then (select area_id from public.movimientos_financieros where id = new.entidad_id)
    when 'cuenta_financiera' then (select area_id from public.cuentas_financieras where id = new.entidad_id)
    when 'plan' then (select area_id from public.planes where id = new.entidad_id)
    when 'tarifa' then privado.area_de_tarifa(new.entidad_id)
    when 'matricula_plan' then privado.area_de_asignacion(new.entidad_id)
    when 'beneficio' then privado.area_de_beneficio(new.entidad_id)
    when 'emision' then privado.area_de_emision(new.entidad_id)
    when 'solicitud' then (select area_id from public.solicitudes_servicio where id = new.entidad_id)
    when 'pedido' then privado.area_de_modulo('tienda') when 'producto' then privado.area_de_modulo('tienda') when 'variante' then privado.area_de_modulo('tienda')
    when 'voucher' then privado.area_de_modulo('taller') when 'mecanico' then privado.area_de_modulo('taller')
    when 'administrador' then null when 'area' then null when 'invitacion' then null when 'familia' then null
    else privado.area_de_modulo('academia') end;
  return new;
end;
$$;
