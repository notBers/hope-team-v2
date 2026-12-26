-- HOPE TEAM V2 · Funciones · calendario
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.es_reintento_sesion(p_sesion uuid, p_accion text, p_alcance text, p_motivo text, p_actor uuid) RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce((
    select h.accion = p_accion and h.alcance = p_alcance
      and h.motivo is not distinct from p_motivo and h.actor = p_actor
    from public.sesion_historial h
    where h.sesion_id = p_sesion
    order by h.id desc limit 1
  ), false)
$$;

CREATE FUNCTION privado.futuras_de_serie(p_elegida public.sesiones, p_incluir_excepciones boolean) RETURNS SETOF public.sesiones LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select * from public.sesiones s
  where s.serie_id = p_elegida.serie_id
    and s.inicio >= p_elegida.inicio
    and s.inicio > now()
    and (s.id = p_elegida.id or p_incluir_excepciones or not s.excepcion)
  order by s.inicio, s.id
  for update
$$;

CREATE FUNCTION privado.gestiona_sesion(p_sesion uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select privado.administra_modulo('academia') or exists (
    select 1 from public.sesiones s
    where s.id = p_sesion and (s.entrenador_id = privado.entrenador_del_usuario()
      or (s.entrenador_id is null and s.categoria_ids && array(select privado.categorias_del_entrenador())))
  )
$$;

CREATE FUNCTION privado.instantanea_sesion(s public.sesiones) RETURNS jsonb LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'inicio', s.inicio, 'fin', s.fin, 'ubicacion_id', s.ubicacion_id, 'punto_encuentro', s.punto_encuentro, 'descripcion', s.descripcion,
    'categoria_ids', to_jsonb(s.categoria_ids), 'entrenador_id', s.entrenador_id,
    'titulo', s.titulo, 'estado', s.estado, 'motivo_cancelacion', s.motivo_cancelacion)
$$;

CREATE FUNCTION privado.sesion_gestionada(p_sesion uuid) RETURNS public.sesiones LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v public.sesiones;
begin
  if (select auth.uid()) is null then
    raise exception 'Inicia sesión para continuar.' using errcode = '42501';
  end if;
  if not privado.gestiona_sesion(p_sesion) then
    raise exception 'Solo el responsable de la sesión o la administración pueden hacerlo.' using errcode = '42501';
  end if;
  -- Quien solo consulta el área lee el plan, pero no lo escribe.
  if privado.administra_modulo('academia')
    and not exists (select 1 from privado.areas_gestionadas() g where g = privado.area_de_modulo('academia'))
    and privado.entrenador_del_usuario() is null then
    raise exception 'Tu cuenta solo consulta esta área.' using errcode = '42501';
  end if;
  select * into v from public.sesiones where id = p_sesion for no key update;
  if not found or not privado.gestiona_sesion(p_sesion) then
    raise exception 'Solo el responsable de la sesión o la administración pueden hacerlo.' using errcode = '42501';
  end if;
  return v;
end;
$$;

CREATE FUNCTION privado.sesion_para_cambio(p_sesion uuid, p_version integer) RETURNS public.sesiones LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v public.sesiones;
  v_serie uuid;
begin
  if p_version is null or p_version < 1 then
    raise exception 'Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  -- Todos los cambios de una serie toman su bloqueo antes del de una sesión.
  select serie_id into v_serie from public.sesiones where id = p_sesion;
  if v_serie is not null then
    perform 1 from public.series_actividad where id = v_serie for no key update;
  end if;
  select * into v from public.sesiones where id = p_sesion for update;
  if not found then
    raise exception 'No existe esa sesión.' using errcode = 'P0001';
  end if;
  if v.inicio <= now() then
    raise exception 'Esta sesión ya empezó: se conserva tal como ocurrió.' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

CREATE FUNCTION privado.validar_horario(p_tipo text, p_titulo text, p_duracion integer) RETURNS text LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  v_titulo text := privado.texto_opcional(p_titulo, 'el título', 120);
begin
  if p_tipo is null or p_tipo not in ('entrenamiento', 'rodada', 'carrera', 'competencia', 'campamento', 'evento') then
    raise exception 'Elige el tipo de actividad.' using errcode = 'P0001';
  end if;
  if p_tipo <> 'entrenamiento' and v_titulo is null then
    raise exception 'Escribe el nombre de la actividad.' using errcode = 'P0001';
  end if;
  if p_duracion is null or p_duracion not between 15 and 20160 then
    raise exception 'La duración debe estar entre 15 minutos y 14 días.' using errcode = 'P0001';
  end if;
  return v_titulo;
end;
$$;

CREATE FUNCTION public.admin_archivar_ubicacion(p_ubicacion uuid, p_archivar boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_fila public.ubicaciones;
begin
  select * into v_fila from public.ubicaciones where id = p_ubicacion for update;
  if not found then
    raise exception 'No existe esa ubicación.' using errcode = 'P0001';
  end if;
  if (v_fila.archivado_en is not null) = p_archivar then
    return;
  end if;
  update public.ubicaciones set archivado_en = case when p_archivar then now() end where id = p_ubicacion;
  perform privado.registrar('ubicacion', p_ubicacion, null, case when p_archivar then 'archivar_ubicacion' else 'restaurar_ubicacion' end, '{}', v_actor);
end;
$$;

CREATE FUNCTION public.admin_cancelar_sesion(p_sesion uuid, p_version integer, p_alcance text, p_motivo text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la cancelación', 200);
  v_elegida public.sesiones;
  v_fila public.sesiones;
  v_total integer := 0;
begin
  if p_alcance is null or p_alcance not in ('una', 'futuras') then
    raise exception 'Elige si cancelas esta fecha o también las futuras.' using errcode = 'P0001';
  end if;
  v_elegida := privado.sesion_para_cambio(p_sesion, p_version);
  if v_elegida.version <> p_version then
    if v_elegida.version - 1 = p_version
      and privado.es_reintento_sesion(p_sesion, 'cancelar', p_alcance, v_motivo, v_actor) then
      return 0;
    end if;
    raise exception 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.' using errcode = 'P0001';
  end if;
  if v_elegida.estado = 'cancelada' then
    raise exception 'La sesión ya está cancelada.' using errcode = 'P0001';
  end if;
  if p_alcance = 'futuras' and v_elegida.serie_id is null then
    raise exception 'Esta sesión no pertenece a una serie.' using errcode = 'P0001';
  end if;

  for v_fila in
    select * from privado.futuras_de_serie(v_elegida, true) where p_alcance = 'futuras' and estado = 'programada'
    union all
    select (v_elegida).* where p_alcance = 'una'
  loop
    update public.sesiones set estado = 'cancelada', motivo_cancelacion = v_motivo,
      version = version + 1, actualizado_en = now()
    where id = v_fila.id;
    insert into public.sesion_historial (sesion_id, accion, alcance, anterior, nuevo, motivo, actor)
    values (v_fila.id, 'cancelar', p_alcance, privado.instantanea_sesion(v_fila),
      privado.instantanea_sesion(v_fila) || jsonb_build_object('estado', 'cancelada', 'motivo_cancelacion', v_motivo), v_motivo, v_actor);
    v_total := v_total + 1;
  end loop;
  return v_total;
end;
$$;

CREATE FUNCTION public.admin_crear_ubicacion(p_id uuid, p_nombre text, p_enlace text DEFAULT NULL::text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la ubicación', 80);
begin
  perform privado.exigir_clave(p_id);
  if exists (select 1 from public.ubicaciones where id = p_id) then
    if exists (select 1 from public.ubicaciones where id = p_id and nombre = v_nombre) then
      return p_id;
    end if;
    perform privado.clave_reutilizada();
  end if;
  if exists (select 1 from public.ubicaciones where lower(nombre) = lower(v_nombre)) then
    raise exception 'Ya existe una ubicación con ese nombre.' using errcode = 'P0001';
  end if;
  insert into public.ubicaciones (id, nombre, enlace) values (p_id, v_nombre, nullif(btrim(p_enlace), ''));
  perform privado.registrar('ubicacion', p_id, null, 'crear_ubicacion', jsonb_build_object('nombre', v_nombre), v_actor);
  return p_id;
end;
$$;

CREATE FUNCTION public.admin_modificar_sesion(p_sesion uuid, p_version integer, p_alcance text, p_fecha date, p_hora time without time zone, p_duracion integer, p_ubicacion uuid, p_entrenador uuid, p_titulo text, p_motivo text, p_punto text DEFAULT NULL::text, p_descripcion text DEFAULT NULL::text, p_categorias uuid[] DEFAULT NULL::uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_elegida public.sesiones;
  v_fila public.sesiones;
  v_nueva public.sesiones;
  v_titulo text;
  v_punto text := privado.texto_opcional(p_punto, 'el punto de encuentro', 200);
  v_descripcion text := privado.texto_opcional(p_descripcion, 'la descripción', 1000);
  v_categorias uuid[];
  v_motivo text := privado.texto_opcional(p_motivo, 'el motivo', 200);
  v_inicio timestamptz;
  v_total integer := 0;
  v_elegida_cambio boolean := false;
begin
  if p_alcance is null or p_alcance not in ('una', 'futuras') then
    raise exception 'Elige si el cambio es para esta fecha o para las futuras.' using errcode = 'P0001';
  end if;
  if p_fecha is null or p_hora is null or p_hora >= time '24:00' then
    raise exception 'Indica la fecha y la hora.' using errcode = 'P0001';
  end if;
  v_elegida := privado.sesion_para_cambio(p_sesion, p_version);
  select coalesce(array_agg(distinct x order by x), '{}') into v_categorias from unnest(coalesce(p_categorias, v_elegida.categoria_ids)) x where x is not null;
  v_titulo := privado.validar_horario(v_elegida.tipo, p_titulo, p_duracion);
  v_inicio := privado.hora_local(p_fecha, p_hora);

  if v_elegida.version <> p_version then
    if v_elegida.version - 1 = p_version
      and privado.es_reintento_sesion(p_sesion, 'modificar', p_alcance, v_motivo, v_actor)
      and v_elegida.inicio = v_inicio and v_elegida.fin = v_inicio + make_interval(mins => p_duracion)
      and v_elegida.ubicacion_id is not distinct from p_ubicacion and v_elegida.entrenador_id is not distinct from p_entrenador
      and v_elegida.punto_encuentro is not distinct from v_punto and v_elegida.descripcion is not distinct from v_descripcion
      and v_elegida.categoria_ids = v_categorias
      and v_elegida.titulo is not distinct from v_titulo then
      return 0;
    end if;
    raise exception 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.' using errcode = 'P0001';
  end if;
  if v_elegida.estado <> 'programada' then
    raise exception 'La sesión está cancelada. Restáurala antes de cambiarla.' using errcode = 'P0001';
  end if;
  if v_inicio <= now() then
    raise exception 'La nueva fecha y hora deben ser posteriores a este momento.' using errcode = 'P0001';
  end if;
  if p_alcance = 'futuras' then
    if v_elegida.serie_id is null then
      raise exception 'Esta sesión no pertenece a una serie.' using errcode = 'P0001';
    end if;
    if p_fecha <> (v_elegida.inicio at time zone 'America/Mexico_City')::date then
      raise exception 'Para cambiar el día, modifica solo esta fecha.' using errcode = 'P0001';
    end if;
  end if;
  perform privado.exigir_destino_sesion(v_categorias, p_ubicacion, p_entrenador);

  for v_fila in
    select * from privado.futuras_de_serie(v_elegida, false) where p_alcance = 'futuras' and estado = 'programada'
    union all
    select (v_elegida).* where p_alcance = 'una'
  loop
    v_nueva := v_fila;
    v_nueva.inicio := privado.hora_local((v_fila.inicio at time zone 'America/Mexico_City')::date, p_hora);
    if p_alcance = 'una' then
      v_nueva.inicio := v_inicio;
    end if;
    v_nueva.fin := v_nueva.inicio + make_interval(mins => p_duracion);
    v_nueva.ubicacion_id := p_ubicacion;
    v_nueva.entrenador_id := p_entrenador;
    v_nueva.titulo := v_titulo;
    v_nueva.punto_encuentro := v_punto;
    v_nueva.descripcion := v_descripcion;
    v_nueva.categoria_ids := v_categorias;
    if privado.instantanea_sesion(v_nueva) = privado.instantanea_sesion(v_fila) then
      continue;
    end if;
    update public.sesiones set
      inicio = v_nueva.inicio, fin = v_nueva.fin, ubicacion_id = p_ubicacion, entrenador_id = p_entrenador, titulo = v_titulo,
      punto_encuentro = v_punto, descripcion = v_descripcion, categoria_ids = v_categorias,
      excepcion = (serie_id is not null and (p_alcance = 'una' or excepcion)),
      version = version + 1, actualizado_en = now()
    where id = v_fila.id;
    insert into public.sesion_historial (sesion_id, accion, alcance, anterior, nuevo, motivo, actor)
    values (v_fila.id, 'modificar', p_alcance, privado.instantanea_sesion(v_fila), privado.instantanea_sesion(v_nueva), v_motivo, v_actor);
    v_elegida_cambio := v_elegida_cambio or v_fila.id = p_sesion;
    v_total := v_total + 1;
  end loop;

  if v_total = 0 then
    raise exception 'No hay cambios que guardar.' using errcode = 'P0001';
  end if;
  if not v_elegida_cambio then
    -- La sesión elegida también identifica el cambio de las siguientes.
    update public.sesiones set version = version + 1 where id = p_sesion;
    insert into public.sesion_historial (sesion_id, accion, alcance, anterior, nuevo, motivo, actor)
    values (p_sesion, 'modificar', p_alcance, privado.instantanea_sesion(v_elegida),
      privado.instantanea_sesion(v_elegida), v_motivo, v_actor);
  end if;
  return v_total;
end;
$$;

CREATE FUNCTION public.admin_programar_actividad(p_id uuid, p_tipo text, p_categorias uuid[], p_titulo text, p_fecha date, p_hora time without time zone, p_duracion integer, p_ubicacion uuid, p_entrenador uuid, p_hasta date DEFAULT NULL::date, p_dias smallint[] DEFAULT NULL::smallint[], p_punto text DEFAULT NULL::text, p_descripcion text DEFAULT NULL::text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_titulo text;
  v_punto text := privado.texto_opcional(p_punto, 'el punto de encuentro', 200);
  v_descripcion text := privado.texto_opcional(p_descripcion, 'la descripción', 1000);
  v_categorias uuid[];
  v_dias smallint[];
  v_inicio timestamptz;
  v_dia date;
  v_sesion public.sesiones;
  v_total integer := 0;
begin
  perform privado.exigir_clave(p_id);
  select coalesce(array_agg(distinct x order by x), '{}') into v_categorias from unnest(p_categorias) x where x is not null;
  v_titulo := privado.validar_horario(p_tipo, p_titulo, p_duracion);
  if p_fecha is null or p_hora is null or p_hora >= time '24:00' then
    raise exception 'Indica la fecha y la hora.' using errcode = 'P0001';
  end if;
  if p_hasta is not null then
    select coalesce(array_agg(distinct d order by d), '{}') into v_dias from unnest(p_dias) d where d is not null;
    if cardinality(v_dias) = 0 then
      raise exception 'Elige al menos un día de la semana para repetir.' using errcode = 'P0001';
    end if;
    if not v_dias <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[] then
      raise exception 'Los días de la semana van del 1 (lunes) al 7 (domingo).' using errcode = 'P0001';
    end if;
  end if;

  -- Un reintento simultáneo lee el resultado de la primera programación.
  perform pg_advisory_xact_lock(hashtextextended('calendario:' || p_id::text, 0));
  -- Reintento con la misma clave.
  if exists (select 1 from public.series_actividad where id = p_id) then
    if exists (
      select 1 from public.series_actividad
      where id = p_id and tipo = p_tipo and categoria_ids = v_categorias and titulo is not distinct from v_titulo
        and dias = v_dias and desde = p_fecha and hasta = p_hasta and hora = p_hora and duracion_min = p_duracion
        and ubicacion_id is not distinct from p_ubicacion and entrenador_id is not distinct from p_entrenador
        and punto_encuentro is not distinct from v_punto and descripcion is not distinct from v_descripcion and creado_por = v_actor
    ) then
      return (select count(*) from public.sesiones where serie_id = p_id);
    end if;
    perform privado.clave_reutilizada();
  end if;
  select * into v_sesion from public.sesiones where id = p_id;
  if found then
    if p_hasta is null and v_sesion.serie_id is null and v_sesion.creado_por = v_actor and exists (
      select 1 from public.sesion_historial h
      where h.sesion_id = p_id and h.accion = 'programar'
        and h.nuevo = jsonb_build_object('inicio', privado.hora_local(p_fecha, p_hora), 'fin', privado.hora_local(p_fecha, p_hora) + make_interval(mins => p_duracion),
          'ubicacion_id', p_ubicacion, 'punto_encuentro', v_punto, 'descripcion', v_descripcion, 'categoria_ids', to_jsonb(v_categorias),
          'entrenador_id', p_entrenador, 'titulo', v_titulo, 'estado', 'programada', 'motivo_cancelacion', null)
    ) and v_sesion.tipo = p_tipo then
      return 1;
    end if;
    perform privado.clave_reutilizada();
  end if;

  perform privado.exigir_destino_sesion(v_categorias, p_ubicacion, p_entrenador);

  v_inicio := privado.hora_local(p_fecha, p_hora);
  if v_inicio <= now() then
    raise exception 'La primera sesión debe empezar más tarde que ahora.' using errcode = 'P0001';
  end if;

  if p_hasta is null then
    insert into public.sesiones (id, tipo, categoria_ids, punto_encuentro, descripcion, titulo, inicio, fin, ubicacion_id, entrenador_id, creado_por)
    values (p_id, p_tipo, v_categorias, v_punto, v_descripcion, v_titulo, v_inicio, v_inicio + make_interval(mins => p_duracion), p_ubicacion, p_entrenador, v_actor)
    returning * into v_sesion;
    insert into public.sesion_historial (sesion_id, accion, nuevo, actor)
    values (p_id, 'programar', privado.instantanea_sesion(v_sesion), v_actor);
    return 1;
  end if;

  if p_hasta < p_fecha then
    raise exception 'La fecha final de la serie no puede ser anterior a la primera.' using errcode = 'P0001';
  end if;
  if p_hasta > p_fecha + 366 then
    raise exception 'Una serie puede durar como máximo un año.' using errcode = 'P0001';
  end if;

  insert into public.series_actividad (id, tipo, categoria_ids, punto_encuentro, descripcion, titulo, dias, desde, hasta, hora, duracion_min, ubicacion_id, entrenador_id, creado_por)
  values (p_id, p_tipo, v_categorias, v_punto, v_descripcion, v_titulo, v_dias, p_fecha, p_hasta, p_hora, p_duracion, p_ubicacion, p_entrenador, v_actor);

  for v_dia in
    select d::date from generate_series(p_fecha, p_hasta, interval '1 day') d
    where extract(isodow from d)::smallint = any (v_dias)
    order by d
  loop
    v_inicio := privado.hora_local(v_dia, p_hora);
    insert into public.sesiones (serie_id, tipo, categoria_ids, punto_encuentro, descripcion, titulo, inicio, fin, ubicacion_id, entrenador_id, creado_por)
    values (p_id, p_tipo, v_categorias, v_punto, v_descripcion, v_titulo, v_inicio, v_inicio + make_interval(mins => p_duracion), p_ubicacion, p_entrenador, v_actor)
    returning * into v_sesion;
    insert into public.sesion_historial (sesion_id, accion, nuevo, actor)
    values (v_sesion.id, 'programar', privado.instantanea_sesion(v_sesion), v_actor);
    v_total := v_total + 1;
  end loop;

  if v_total = 0 then
    raise exception 'Ninguno de los días elegidos cae entre esas fechas.' using errcode = 'P0001';
  end if;
  perform privado.registrar('serie_actividad', p_id, null, 'programar_serie',
    jsonb_build_object('categorias', to_jsonb(v_categorias), 'sesiones', v_total), v_actor);
  return v_total;
end;
$$;

CREATE FUNCTION public.admin_restaurar_sesion(p_sesion uuid, p_version integer, p_motivo text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_motivo text := privado.texto_opcional(p_motivo, 'el motivo', 200);
  v_elegida public.sesiones;
begin
  v_elegida := privado.sesion_para_cambio(p_sesion, p_version);
  if v_elegida.version <> p_version then
    if v_elegida.version - 1 = p_version
      and privado.es_reintento_sesion(p_sesion, 'restaurar', 'una', v_motivo, v_actor) then
      return 0;
    end if;
    raise exception 'La sesión cambió mientras la editabas. Recarga la página y revisa los datos.' using errcode = 'P0001';
  end if;
  if v_elegida.estado <> 'cancelada' then
    raise exception 'La sesión no está cancelada.' using errcode = 'P0001';
  end if;
  update public.sesiones set estado = 'programada', motivo_cancelacion = null,
    version = version + 1, actualizado_en = now()
  where id = p_sesion;
  insert into public.sesion_historial (sesion_id, accion, alcance, anterior, nuevo, motivo, actor)
  values (p_sesion, 'restaurar', 'una', privado.instantanea_sesion(v_elegida),
    privado.instantanea_sesion(v_elegida) || jsonb_build_object('estado', 'programada', 'motivo_cancelacion', null), v_motivo, v_actor);
  return 1;
end;
$$;

CREATE FUNCTION public.calendario_visible(p_desde date, p_hasta date) RETURNS TABLE(id uuid, serie_id uuid, tipo text, titulo text, inicio timestamp with time zone, fin timestamp with time zone, estado text, motivo_cancelacion text, excepcion boolean, version integer, cambiada boolean, categoria_ids uuid[], categorias text[], ubicacion_id uuid, ubicacion text, enlace text, punto_encuentro text, descripcion text, entrenador_id uuid, entrenador text, alumnos text[]) LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta > p_desde + 62 then
    raise exception 'Elige un rango de hasta 62 días.' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.serie_id, s.tipo, s.titulo, s.inicio, s.fin, s.estado, s.motivo_cancelacion, s.excepcion, s.version,
    exists (select 1 from public.sesion_historial h where h.sesion_id = s.id and h.nuevo is distinct from h.anterior and h.accion <> 'programar'),
    s.categoria_ids, array(select c.nombre from public.categorias c where c.id = any (s.categoria_ids) order by c.orden, c.nombre),
    u.id, u.nombre, u.enlace, s.punto_encuentro, s.descripcion, e.id, e.nombre,
    array(select a.nombres || ' ' || a.apellidos from public.alumnos a
      where a.id in (select privado.alumnos_vigentes_del_usuario()) and a.archivado_en is null
        and (s.categoria_ids = '{}' or a.categoria_id = any (s.categoria_ids)) order by a.nombres)
  from public.sesiones s
  left join public.ubicaciones u on u.id = s.ubicacion_id
  left join public.entrenadores e on e.id = s.entrenador_id
  where s.fin > privado.hora_local(p_desde, '00:00')
    and s.inicio < privado.hora_local(p_hasta + 1, '00:00')
    and privado.sesion_visible(s.categoria_ids, s.entrenador_id)
  order by s.inicio, s.id;
end;
$$;

CREATE FUNCTION public.gestiona_sesion(p_sesion uuid) RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select privado.gestiona_sesion(p_sesion) $$;

CREATE FUNCTION public.guardar_cronograma(p_sesion uuid, p_version integer, p_contenido text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := (select auth.uid());
  v_sesion public.sesiones;
  v_contenido text := nullif(trim(coalesce(p_contenido, '')), '');
  v_actual public.cronogramas;
  v_ultimo public.cronograma_historial;
begin
  v_sesion := privado.sesion_gestionada(p_sesion);
  if v_contenido is null then
    raise exception 'Escribe el plan de la sesión.' using errcode = 'P0001';
  end if;
  if length(v_contenido) > 2000 then
    raise exception 'Usa como máximo 2000 caracteres en el plan.' using errcode = 'P0001';
  end if;
  if p_version is null or p_version < 0 then
    raise exception 'Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  select * into v_actual from public.cronogramas where sesion_id = p_sesion for update;
  if v_actual.sesion_id is not null and v_actual.version <> p_version then
    select * into v_ultimo from public.cronograma_historial where sesion_id = p_sesion order by id desc limit 1;
    if v_actual.version - 1 = p_version and v_ultimo.actor = v_actor and v_ultimo.nuevo = v_contenido then
      return v_actual.version;
    end if;
    raise exception 'El plan cambió mientras lo editabas. Recarga la página y revisa el texto.' using errcode = 'P0001';
  end if;
  if v_actual.sesion_id is null and p_version <> 0 then
    raise exception 'El plan cambió mientras lo editabas. Recarga la página y revisa el texto.' using errcode = 'P0001';
  end if;
  if v_sesion.estado = 'cancelada' then
    raise exception 'La sesión está cancelada.' using errcode = 'P0001';
  end if;
  if v_actual.sesion_id is null then
    insert into public.cronogramas (sesion_id, contenido, actualizado_por) values (p_sesion, v_contenido, v_actor);
    insert into public.cronograma_historial (sesion_id, nuevo, actor) values (p_sesion, v_contenido, v_actor);
    return 1;
  end if;
  if v_actual.contenido = v_contenido then
    raise exception 'No hay cambios que guardar.' using errcode = 'P0001';
  end if;
  update public.cronogramas set contenido = v_contenido, version = version + 1, actualizado_por = v_actor, actualizado_en = now()
  where sesion_id = p_sesion;
  insert into public.cronograma_historial (sesion_id, anterior, nuevo, actor) values (p_sesion, v_actual.contenido, v_contenido, v_actor);
  return v_actual.version + 1;
end;
$$;

CREATE FUNCTION privado.exigir_destino_sesion(p_categorias uuid[], p_ubicacion uuid, p_entrenador uuid) RETURNS uuid[] LANGUAGE plpgsql VOLATILE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_categorias uuid[];
begin
  -- Sin categorías, la actividad es para todo el equipo.
  select coalesce(array_agg(distinct x order by x), '{}') into v_categorias from unnest(p_categorias) x where x is not null;
  perform 1 from public.categorias where id = any (v_categorias) for share;
  if exists (select 1 from unnest(v_categorias) x (id) where not exists (select 1 from public.categorias c where c.id = x.id and c.archivado_en is null)) then
    raise exception 'Elige categorías activas.' using errcode = 'P0001';
  end if;
  if p_ubicacion is not null then
    perform 1 from public.ubicaciones where id = p_ubicacion and archivado_en is null for share;
    if not found then
      raise exception 'Elige una ubicación activa.' using errcode = 'P0001';
    end if;
  end if;
  if p_entrenador is not null then
    perform 1 from public.entrenadores where id = p_entrenador and archivado_en is null for share;
    if not found then
      raise exception 'Elige un responsable activo.' using errcode = 'P0001';
    end if;
  end if;
  return v_categorias;
end;
$$;

CREATE FUNCTION privado.sesion_visible(p_categorias uuid[], p_entrenador uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select privado.administra_modulo('academia')
    or ((select privado.entrenador_del_usuario()) is not null and (p_entrenador = (select privado.entrenador_del_usuario())
      or p_categorias = '{}' or p_categorias && array(select privado.categorias_del_entrenador())))
    or (exists (select 1 from privado.categorias_familiares_del_usuario())
      and (p_categorias = '{}' or p_categorias && array(select privado.categorias_familiares_del_usuario())))
$$;
