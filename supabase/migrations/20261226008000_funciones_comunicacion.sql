-- HOPE TEAM V2 · Funciones · comunicacion
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.conservar_avisos() RETURNS trigger LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'Los avisos y envíos conservan su historial: archiva o reintenta en lugar de borrar.' using errcode = 'P0001';
end;
$$;

CREATE FUNCTION privado.cuerpo_aviso(p_cuerpo text) RETURNS text LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $_$
declare
  v text := btrim(regexp_replace(replace(coalesce(p_cuerpo, ''), E'\r\n', E'\n'), '[ \t]+(\n|$)', '\1', 'g'), E' \t\n');
begin
  if v = '' then
    raise exception 'Escribe el texto del aviso.' using errcode = 'P0001';
  end if;
  if length(v) > 4000 then
    raise exception 'Usa como máximo 4000 caracteres en el texto del aviso.' using errcode = 'P0001';
  end if;
  return v;
end;
$_$;

CREATE FUNCTION privado.familias_de_audiencia(p_audiencia text, p_audiencia_id uuid) RETURNS TABLE(familia_id uuid, alumnos uuid[]) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with alumnos_vigentes as (
    select fa.familia_id, a.id as alumno_id, a.categoria_id, a.nombres, a.apellidos
    from public.familia_alumnos fa
    join public.familias f on f.id = fa.familia_id and f.archivado_en is null
    join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
    where public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
  ),
  motivos as (
    select v.familia_id, v.alumno_id, v.nombres, v.apellidos
    from alumnos_vigentes v
    where p_audiencia in ('academia', 'categoria')
      and exists (
        select 1 from public.matriculas m
        where m.alumno_id = v.alumno_id and m.fecha_baja is null
      )
      and (p_audiencia <> 'categoria' or v.categoria_id = p_audiencia_id)
  )
  select m.familia_id, array_agg(m.alumno_id order by m.nombres, m.apellidos, m.alumno_id)
  from motivos m
  group by m.familia_id
  union all
  select f.id, coalesce(
    (select array_agg(v.alumno_id order by v.nombres, v.apellidos, v.alumno_id) from alumnos_vigentes v where v.familia_id = f.id),
    '{}')
  from public.familias f
  where p_audiencia = 'familia' and f.id = p_audiencia_id and f.archivado_en is null
$$;

CREATE FUNCTION privado.fijar_aviso_publicado() RETURNS trigger LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if old.estado = 'publicado' and (new.titulo, new.cuerpo, new.audiencia, new.audiencia_id, new.estado)
    is distinct from (old.titulo, old.cuerpo, old.audiencia, old.audiencia_id, old.estado) then
    raise exception 'Un aviso publicado no se modifica.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

CREATE FUNCTION privado.nombre_audiencia(p_audiencia text, p_audiencia_id uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_nombre text;
begin
  if p_audiencia = 'academia' then
    if p_audiencia_id is not null then
      raise exception 'Elige a quién va dirigido el aviso.' using errcode = 'P0001';
    end if;
    return 'Toda la academia';
  elsif p_audiencia = 'categoria' then
    select nombre into v_nombre from public.categorias where id = p_audiencia_id and archivado_en is null;
    if v_nombre is null then
      raise exception 'Elige una categoría activa.' using errcode = 'P0001';
    end if;
    return 'Categoría ' || v_nombre;
  elsif p_audiencia = 'familia' then
    select nombre into v_nombre from public.familias where id = p_audiencia_id and archivado_en is null;
    if v_nombre is null then
      raise exception 'Elige una familia activa.' using errcode = 'P0001';
    end if;
    return v_nombre;
  end if;
  raise exception 'Elige a quién va dirigido el aviso.' using errcode = 'P0001';
end;
$$;

CREATE FUNCTION privado.texto_envio(e public.envios, OUT asunto text, OUT contenido text) RETURNS record LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  select p.pendiente into v_pendiente from privado.pendiente_reclamable(e.familia_id, e.area_id) p;
  if coalesce(v_pendiente, 0) <= 0 then
    return;
  end if;
  -- Texto provisional: el definitivo necesita la aprobación de la administración.
  asunto := 'Recordatorio de pago · ' || (select nombre from public.areas_financieras where id = e.area_id);
  contenido := format('%s: saldo pendiente de %s. Mensaje de prueba del canal simulado.', v_familia, privado.mxn(v_pendiente));
end;
$$;

CREATE FUNCTION public.admin_archivar_aviso(p_aviso uuid, p_version integer, p_archivar boolean) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_actual public.avisos;
  v_destino text := case when p_archivar then 'archivado' else 'borrador' end;
begin
  select * into v_actual from public.avisos where id = p_aviso for update;
  if v_actual.id is null then
    raise exception 'No existe ese aviso.' using errcode = 'P0001';
  end if;
  if v_actual.estado = v_destino then
    return v_actual.version;
  end if;
  if v_actual.estado = 'publicado' then
    raise exception 'Un aviso publicado no se archiva.' using errcode = 'P0001';
  end if;
  if v_actual.version <> p_version then
    raise exception 'El aviso cambió mientras lo editabas. Recarga la página.' using errcode = 'P0001';
  end if;
  update public.avisos set estado = v_destino, archivado_en = case when p_archivar then now() end,
    version = version + 1, actualizado_por = v_actor, actualizado_en = now()
  where id = p_aviso;
  return v_actual.version + 1;
end;
$$;

CREATE FUNCTION public.admin_completar_envio(p_envio uuid, p_intento integer, p_enviado boolean, p_detalle text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_envio public.envios;
  v_intento public.envio_intentos;
  v_resultado text := case when p_enviado then 'enviado' else 'fallido' end;
  v_detalle text := privado.texto_opcional(p_detalle, 'el detalle', 300);
begin
  if p_enviado is null then
    raise exception 'Falta el resultado del envío.' using errcode = 'P0001';
  end if;
  select * into v_envio from public.envios where id = p_envio for update;
  select * into v_intento from public.envio_intentos where envio_id = p_envio and numero = p_intento;
  if v_envio.id is null or v_intento.id is null then
    raise exception 'No existe ese intento.' using errcode = 'P0001';
  end if;
  if v_intento.terminado_en is not null then
    if v_intento.resultado = v_resultado then
      return v_envio.estado;
    end if;
    raise exception 'Ese intento ya terminó como %.', v_intento.resultado using errcode = 'P0001';
  end if;
  if v_envio.estado <> 'en_curso' or v_envio.intentos <> p_intento then
    raise exception 'Ese intento ya no está en curso.' using errcode = 'P0001';
  end if;

  if v_envio.bloqueado_hasta <= clock_timestamp() then
    raise exception 'Ese intento ya venció.' using errcode = 'P0001';
  end if;

  update public.envio_intentos set terminado_en = now(), resultado = v_resultado, detalle = v_detalle
  where id = v_intento.id;
  if p_enviado then
    update public.envios set estado = 'enviado', bloqueado_hasta = null, ultimo_error = null, actualizado_en = now()
    where id = p_envio;
    return 'enviado';
  end if;
  update public.envios set
    estado = case when intentos >= max_intentos then 'fallido' else 'pendiente' end,
    bloqueado_hasta = null,
    ultimo_error = coalesce(v_detalle, 'Fallo del canal.'),
    proximo_intento = now() + interval '1 minute' * power(2, intentos - 1),
    actualizado_en = now()
  where id = p_envio
  returning estado into v_resultado;
  return v_resultado;
end;
$$;

CREATE FUNCTION public.admin_destinatarios_aviso(p_aviso uuid) RETURNS TABLE(familia_id uuid, familia text, alumnos text, representantes integer, visto_en timestamp with time zone) LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_aviso public.avisos;
begin
  perform privado.exigir_modulo('academia');
  select * into v_aviso from public.avisos where id = p_aviso;
  if v_aviso.id is null then
    raise exception 'No existe ese aviso.' using errcode = 'P0001';
  end if;
  return query
  with lista as (
    select d.familia_id, d.alumnos, d.visto_en from public.aviso_destinatarios d
    where v_aviso.estado = 'publicado' and d.aviso_id = p_aviso
    union all
    select x.familia_id, x.alumnos, null::timestamptz
    from privado.familias_de_audiencia(v_aviso.audiencia, v_aviso.audiencia_id) x
    where v_aviso.estado <> 'publicado'
  )
  select l.familia_id, f.nombre,
    coalesce((select string_agg(a.nombres || ' ' || a.apellidos, ', ' order by u.n)
      from unnest(l.alumnos) with ordinality u (id, n) join public.alumnos a on a.id = u.id), ''),
    (select count(*)::integer from public.familia_miembros fm
      where fm.familia_id = l.familia_id and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)),
    l.visto_en
  from lista l join public.familias f on f.id = l.familia_id
  order by f.nombre, l.familia_id;
end;
$$;

CREATE FUNCTION public.admin_guardar_aviso(p_aviso uuid, p_version integer, p_titulo text, p_cuerpo text, p_audiencia text, p_audiencia_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_titulo text := privado.texto_requerido(p_titulo, 'el título', 120);
  v_cuerpo text := privado.cuerpo_aviso(p_cuerpo);
  v_audiencia_id uuid := case when p_audiencia = 'academia' then null else p_audiencia_id end;
  v_actual public.avisos;
begin
  perform privado.exigir_clave(p_aviso);
  perform privado.nombre_audiencia(p_audiencia, v_audiencia_id);
  if p_version is null or p_version < 0 then
    raise exception 'Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;

  select * into v_actual from public.avisos where id = p_aviso for update;
  if v_actual.id is not null
    and (v_actual.titulo, v_actual.cuerpo, v_actual.audiencia, v_actual.audiencia_id)
      is not distinct from (v_titulo, v_cuerpo, p_audiencia, v_audiencia_id)
    and v_actual.version in (p_version, p_version + 1) then
    -- Reintento del mismo guardado.
    return v_actual.version;
  end if;
  if v_actual.id is null then
    if p_version <> 0 then
      raise exception 'No existe ese aviso.' using errcode = 'P0001';
    end if;
    insert into public.avisos (id, titulo, cuerpo, audiencia, audiencia_id, creado_por)
    values (p_aviso, v_titulo, v_cuerpo, p_audiencia, v_audiencia_id, v_actor);
    return 1;
  end if;
  if v_actual.estado <> 'borrador' then
    raise exception 'Solo se puede editar un borrador.' using errcode = 'P0001';
  end if;
  if v_actual.version <> p_version then
    raise exception 'El aviso cambió mientras lo editabas. Recarga la página y revisa el texto.' using errcode = 'P0001';
  end if;
  update public.avisos set titulo = v_titulo, cuerpo = v_cuerpo, audiencia = p_audiencia, audiencia_id = v_audiencia_id,
    version = version + 1, actualizado_por = v_actor, actualizado_en = now()
  where id = p_aviso;
  return v_actual.version + 1;
end;
$$;

CREATE FUNCTION public.admin_historial_envios(p_estado text DEFAULT NULL::text, p_tipo text DEFAULT NULL::text, p_texto text DEFAULT NULL::text, p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date, p_limite integer DEFAULT 25, p_desplazamiento integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  perform privado.exigir_modulo('academia');
  if p_estado is not null and p_estado not in ('pendiente', 'en_curso', 'enviado', 'fallido', 'omitido') then
    raise exception 'Elige un estado de envío válido.' using errcode = 'P0001';
  end if;
  if p_tipo is not null and p_tipo not in ('aviso', 'recordatorio') then
    raise exception 'Elige un tipo de envío válido.' using errcode = 'P0001';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha final es anterior a la inicial.' using errcode = 'P0001';
  end if;

  with base as (
    select e.*, f.nombre as familia, a.titulo as aviso
    from public.envios e
    join public.familias f on f.id = e.familia_id
    left join public.avisos a on a.id = e.aviso_id
    where (p_tipo is null or e.tipo = p_tipo)
      and (p_desde is null or e.creado_en >= (p_desde::timestamp at time zone 'America/Mexico_City'))
      and (p_hasta is null or e.creado_en < ((p_hasta + 1)::timestamp at time zone 'America/Mexico_City'))
      and (cardinality(v_palabras) = 0 or privado.coincide(privado.texto_busqueda(concat_ws(' ', f.nombre, a.titulo)), v_palabras))
  ),
  filtrados as (
    select * from base where p_estado is null or estado = p_estado
  ),
  pagina as (
    select *, row_number() over (order by creado_en desc, id desc) as n
    from filtrados
    order by creado_en desc, id desc
    limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'por_estado', (select coalesce(jsonb_object_agg(estado, n), '{}') from (select estado, count(*) as n from base group by estado) x),
    'cola', (select coalesce(jsonb_object_agg(estado, n), '{}') from (select estado, count(*) as n from public.envios group by estado) y),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'tipo', g.tipo, 'estado', g.estado, 'intentos', g.intentos, 'max_intentos', g.max_intentos,
          'proximo_intento', g.proximo_intento, 'ultimo_error', g.ultimo_error, 'creado_en', g.creado_en,
          'periodo', g.periodo, 'aviso_id', g.aviso_id, 'familia', g.familia, 'aviso', g.aviso,
          'historial', coalesce((
            select jsonb_agg(jsonb_build_object('numero', i.numero, 'iniciado_en', i.iniciado_en, 'terminado_en', i.terminado_en,
                'resultado', i.resultado, 'detalle', i.detalle) order by i.numero)
            from public.envio_intentos i where i.envio_id = g.id), '[]'))
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

CREATE FUNCTION public.admin_pausar_cola(p_pausar boolean, p_motivo text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_motivo text := privado.texto_opcional(p_motivo, 'el motivo', 200);
  v_cola public.cola_envios;
begin
  if p_pausar is null then
    raise exception 'Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  -- Espera a que termine cualquier toma de envíos en curso.
  select * into v_cola from public.cola_envios where id for update;
  if v_cola.pausada = p_pausar then
    return v_cola.pausada;
  end if;
  if p_pausar and v_motivo is null then
    raise exception 'Escribe el motivo de la pausa.' using errcode = 'P0001';
  end if;
  update public.cola_envios set pausada = p_pausar, motivo = case when p_pausar then v_motivo end,
    cambiado_por = v_actor, cambiado_en = now()
  where id;
  insert into public.cola_eventos (accion, motivo, actor)
  values (case when p_pausar then 'pausar' else 'reanudar' end, v_motivo, v_actor);
  return p_pausar;
end;
$$;

CREATE FUNCTION public.admin_preparar_recordatorios(p_familias uuid[], p_area uuid DEFAULT NULL::uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_actor uuid := (select auth.uid());
  v_mes date := date_trunc('month', privado.hoy())::date;
  v_familias uuid[];
  v_confirmadas uuid[] := array(select unnest(p_familias) order by 1);
  v_nuevos integer;
begin
  select array_agg(f.id order by f.id) into v_familias from public.familias f
  cross join lateral privado.pendiente_reclamable(f.id, v_area) p
  where f.archivado_en is null and p.pendiente > 0;
  if v_familias is null then
    raise exception 'Ninguna familia tiene saldo pendiente.' using errcode = 'P0001';
  end if;
  if v_confirmadas <> v_familias then
    raise exception 'Las familias con saldo cambiaron. Revisa la vista previa.' using errcode = 'P0001';
  end if;
  insert into public.envios (clave, tipo, familia_id, area_id, periodo, creado_por)
  select 'recordatorio:' || v_area || ':' || f.id || ':' || to_char(v_mes, 'YYYY-MM'), 'recordatorio', f.id, v_area, v_mes, v_actor
  from unnest(v_familias) as f(id)
  on conflict (clave) do nothing;
  get diagnostics v_nuevos = row_count;
  return v_nuevos;
end;
$$;

CREATE FUNCTION public.admin_publicar_aviso(p_aviso uuid, p_version integer, p_destinatarios uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_aviso public.avisos;
  v_total integer;
  v_familias uuid[];
  v_confirmadas uuid[] := array(select unnest(p_destinatarios) order by 1);
begin
  select * into v_aviso from public.avisos where id = p_aviso for update;
  if v_aviso.id is null then
    raise exception 'No existe ese aviso.' using errcode = 'P0001';
  end if;
  if v_aviso.estado = 'publicado' then
    select array_agg(d.familia_id order by d.familia_id) into v_familias
    from public.aviso_destinatarios d where d.aviso_id = p_aviso;
    if v_aviso.version - 1 = p_version and v_confirmadas = v_familias then
      return cardinality(v_familias);
    end if;
    raise exception 'Este aviso ya está publicado.' using errcode = 'P0001';
  end if;
  if v_aviso.estado <> 'borrador' then
    raise exception 'Restaura el borrador antes de publicarlo.' using errcode = 'P0001';
  end if;
  if v_aviso.version is distinct from p_version then
    raise exception 'El aviso cambió después de la vista previa. Revísalo antes de publicar.' using errcode = 'P0001';
  end if;

  insert into public.aviso_destinatarios (aviso_id, familia_id, alumnos)
  select p_aviso, x.familia_id, x.alumnos
  from privado.familias_de_audiencia(v_aviso.audiencia, v_aviso.audiencia_id) x;
  get diagnostics v_total = row_count;

  if v_total = 0 then
    raise exception 'Este aviso no llega a ninguna familia. Elige otra audiencia.' using errcode = 'P0001';
  end if;
  if cardinality(v_confirmadas) <> v_total then
    raise exception 'Los destinatarios cambiaron después de la vista previa (ahora son %). Revísalos antes de publicar.', v_total
      using errcode = 'P0001';
  end if;
  select array_agg(d.familia_id order by d.familia_id) into v_familias
  from public.aviso_destinatarios d where d.aviso_id = p_aviso;
  if v_confirmadas <> v_familias then
    raise exception 'Los destinatarios cambiaron después de la vista previa. Revísalos antes de publicar.' using errcode = 'P0001';
  end if;

  update public.avisos set estado = 'publicado', publicado_por = v_actor, publicado_en = now(),
    audiencia_nombre = privado.nombre_audiencia(v_aviso.audiencia, v_aviso.audiencia_id), version = version + 1
  where id = p_aviso;

  insert into public.envios (clave, tipo, aviso_id, familia_id, creado_por)
  select 'aviso:' || p_aviso || ':' || d.familia_id, 'aviso', p_aviso, d.familia_id, v_actor
  from public.aviso_destinatarios d where d.aviso_id = p_aviso
  on conflict (clave) do nothing;

  return v_total;
end;
$$;

CREATE FUNCTION public.admin_reintentar_envio(p_envio uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_envio public.envios;
begin
  select * into v_envio from public.envios where id = p_envio for update;
  if v_envio.id is null then
    raise exception 'No existe ese envío.' using errcode = 'P0001';
  end if;
  if v_envio.estado = 'pendiente' and v_envio.proximo_intento <= now() then
    return;
  end if;
  if not (v_envio.estado = 'fallido' or (v_envio.estado = 'pendiente' and v_envio.intentos > 0)) then
    raise exception 'Solo se reintenta un envío que falló.' using errcode = 'P0001';
  end if;
  if v_envio.estado = 'fallido' and v_envio.max_intentos >= 10 then
    raise exception 'Este envío ya agotó los reintentos permitidos.' using errcode = 'P0001';
  end if;
  update public.envios set estado = 'pendiente', proximo_intento = now(),
    max_intentos = case when estado = 'fallido' then intentos + 1 else max_intentos end, actualizado_en = now()
  where id = p_envio;
  insert into public.cola_eventos (accion, envio_id, actor) values ('reintentar', p_envio, v_actor);
end;
$$;

CREATE FUNCTION public.admin_tomar_envios(p_limite integer) RETURNS TABLE(envio_id uuid, intento integer, tipo text, familia text, asunto text, contenido text) LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_pausada boolean;
  v_envio public.envios;
  v_texto record;
begin
  if p_limite is null or p_limite not between 1 and 50 then
    raise exception 'Procesa entre 1 y 50 envíos a la vez.' using errcode = 'P0001';
  end if;
  -- Bloqueo compartido: una pausa espera a que esta toma termine, y una toma
  -- que empieza después de la pausa la ve.
  select c.pausada into v_pausada from public.cola_envios c where c.id for share;
  if v_pausada then
    return;
  end if;

  -- Intentos vencidos: vuelven a la cola si les quedan intentos.
  for v_envio in
    select * from public.envios e where e.estado = 'en_curso' and e.bloqueado_hasta <= clock_timestamp()
    order by e.bloqueado_hasta for update skip locked
  loop
    update public.envio_intentos set terminado_en = now(), resultado = 'vencido', detalle = 'Sin respuesta del proceso.'
    where envio_intentos.envio_id = v_envio.id and numero = v_envio.intentos and terminado_en is null;
    update public.envios set estado = case when v_envio.intentos >= v_envio.max_intentos then 'fallido' else 'pendiente' end,
      bloqueado_hasta = null, ultimo_error = 'Sin respuesta del proceso.', proximo_intento = now(), actualizado_en = now()
    where id = v_envio.id;
  end loop;

  for v_envio in
    select * from public.envios e
    where e.estado = 'pendiente' and e.proximo_intento <= now()
    order by e.proximo_intento, e.creado_en, e.id
    limit p_limite
    for update skip locked
  loop
    select * into v_texto from privado.texto_envio(v_envio);
    insert into public.envio_intentos (envio_id, numero, iniciado_por, asunto, contenido)
    values (v_envio.id, v_envio.intentos + 1, v_actor, v_texto.asunto, v_texto.contenido);
    if v_texto.contenido is null then
      update public.envio_intentos set terminado_en = now(), resultado = 'omitido', detalle = 'La familia ya no reúne las condiciones del recordatorio.'
      where envio_intentos.envio_id = v_envio.id and numero = v_envio.intentos + 1;
      update public.envios set estado = 'omitido', intentos = intentos + 1, ultimo_error = null, actualizado_en = now()
      where id = v_envio.id;
      continue;
    end if;
    update public.envios set estado = 'en_curso', intentos = intentos + 1,
      bloqueado_hasta = clock_timestamp() + interval '2 minutes', actualizado_en = now()
    where id = v_envio.id;
    envio_id := v_envio.id;
    intento := v_envio.intentos + 1;
    tipo := v_envio.tipo;
    familia := (select nombre from public.familias where id = v_envio.familia_id);
    asunto := v_texto.asunto;
    contenido := v_texto.contenido;
    return next;
  end loop;
end;
$$;

CREATE FUNCTION public.admin_vista_previa_recordatorios(p_area uuid DEFAULT NULL::uuid) RETURNS TABLE(familia_id uuid, familia text, pendiente_centavos integer, cargos integer, en_cola boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_area uuid := privado.area_para_operar(p_area);
  v_mes date := date_trunc('month', privado.hoy())::date;
begin
  return query
  select f.id, f.nombre, p.pendiente, p.cargos,
    exists (select 1 from public.envios e where e.clave = 'recordatorio:' || v_area || ':' || f.id || ':' || to_char(v_mes, 'YYYY-MM'))
  from public.familias f
  cross join lateral privado.pendiente_reclamable(f.id, v_area) p
  where f.archivado_en is null and p.pendiente > 0
  order by f.nombre, f.id;
end;
$$;

CREATE FUNCTION public.avisos_familiares(p_hasta timestamp with time zone DEFAULT NULL::timestamp with time zone, p_hasta_id uuid DEFAULT NULL::uuid, p_extra integer DEFAULT 20) RETURNS jsonb LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_previas integer := 0;
  v_limite integer;
  v_total integer;
  v_sin_leer integer;
  v_filas jsonb;
begin
  if (p_hasta is null) <> (p_hasta_id is null) then
    raise exception 'El punto de la lista no es válido.' using errcode = '22023';
  end if;
  if p_extra is null or p_extra < 1 or p_extra > 100 then
    raise exception 'La cantidad de filas no es válida.' using errcode = '22023';
  end if;

  select count(*), count(*) filter (where not exists (
      select 1 from public.aviso_destinatarios d where d.aviso_id = a.id and d.visto_en is not null))
  into v_total, v_sin_leer
  from public.avisos a where a.estado = 'publicado';

  if p_hasta is not null then
    select count(*) into v_previas from public.avisos a
    where a.estado = 'publicado' and (a.publicado_en, a.id) >= (p_hasta, p_hasta_id);
  end if;
  v_limite := least(v_previas + p_extra, 300);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'titulo', x.titulo, 'cuerpo', x.cuerpo, 'publicado_en', x.publicado_en,
      'clave', to_char(x.publicado_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'visto', exists (select 1 from public.aviso_destinatarios d where d.aviso_id = x.id and d.visto_en is not null))
    order by x.publicado_en desc, x.id desc), '[]')
  into v_filas
  from (select a.id, a.titulo, a.cuerpo, a.publicado_en from public.avisos a
        where a.estado = 'publicado' order by a.publicado_en desc, a.id desc limit v_limite) x;

  return jsonb_build_object('total', v_total, 'sin_leer', v_sin_leer, 'filas', v_filas,
    'mas', v_total > jsonb_array_length(v_filas), 'tope', v_limite = 300 and v_total > 300);
end;
$$;

CREATE FUNCTION public.familia_marcar_aviso_visto(p_aviso uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'Inicia sesión para continuar.' using errcode = '42501';
  end if;
  update public.aviso_destinatarios d set visto_en = now(), visto_por = v_actor
  from public.avisos a
  where a.id = d.aviso_id and a.estado = 'publicado' and d.aviso_id = p_aviso and d.visto_en is null
    and d.familia_id in (select privado.familias_vigentes_de(v_actor));
end;
$$;
