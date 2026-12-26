-- HOPE TEAM V2 · Funciones · academia
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.alumno_activo_para_cambio(p_alumno uuid) RETURNS public.alumnos LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  fila public.alumnos;
begin
  select * into fila from public.alumnos where id = p_alumno for no key update;
  if not found then
    raise exception 'No existe ese alumno.' using errcode = 'P0001';
  end if;
  if fila.archivado_en is not null then
    raise exception 'El alumno está archivado. Restáuralo antes de modificarlo.' using errcode = 'P0001';
  end if;
  return fila;
end;
$$;

CREATE FUNCTION privado.alumno_de_ruta(p_nombre text) RETURNS uuid LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $_$
begin
  if p_nombre ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$' then
    return split_part(p_nombre, '/', 1)::uuid;
  end if;
  return null;
end;
$_$;

CREATE FUNCTION privado.alumno_de_ruta_foto(p_nombre text) RETURNS uuid LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $_$
begin
  if p_nombre ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then
    return split_part(p_nombre, '/', 1)::uuid;
  end if;
  return null;
end;
$_$;

CREATE FUNCTION privado.alumnos_vigentes_del_usuario() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select privado.alumnos_vigentes_del_usuario(auth.uid()) $$;

CREATE FUNCTION privado.alumnos_vigentes_del_usuario(p_usuario uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select fa.alumno_id
  from public.familia_alumnos fa
  join public.alumnos a on a.id = fa.alumno_id
  join public.familias f on f.id = fa.familia_id
  join public.familia_miembros fm on fm.familia_id = f.id
  where fm.user_id = p_usuario
    and f.archivado_en is null
    and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)
    and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    and a.archivado_en is null
$$;

CREATE FUNCTION privado.dias_validez_invitacion() RETURNS integer LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 7 $$;

CREATE FUNCTION privado.email_normalizado(p_email text) RETURNS text LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $_$
declare
  limpio text := lower(trim(coalesce(p_email, '')));
begin
  if limpio !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(limpio) > 254 then
    raise exception 'Escribe una dirección de correo completa.' using errcode = 'P0001';
  end if;
  return limpio;
end;
$_$;

CREATE FUNCTION privado.entrenador_del_usuario() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select id from public.entrenadores
  where user_id = (select auth.uid()) and archivado_en is null
$$;

CREATE FUNCTION privado.estado_invitacion(i public.invitaciones) RETURNS text LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case
    when i.cancelada_en is not null then 'cancelada'
    when i.usada_en is not null then 'usada'
    when i.caduca_en <= now() then 'caducada'
    else 'vigente'
  end
$$;

CREATE FUNCTION privado.exigir_categoria_activa(p_categoria uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform 1 from public.categorias where id = p_categoria for share;
  if not exists (select 1 from public.categorias where id = p_categoria and archivado_en is null) then
    raise exception 'Elige una categoría activa.' using errcode = 'P0001';
  end if;
end;
$$;

CREATE FUNCTION privado.exigir_familia_propia(p_familia uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or p_familia is null or p_familia not in (select privado.familias_vigentes_del_usuario())
    or not exists (select 1 from public.familias where id = p_familia and archivado_en is null) then
    raise exception 'Esa cuenta familiar no es tuya.' using errcode = '42501';
  end if;
  return v_actor;
end;
$$;

CREATE FUNCTION privado.familias_vigentes_de(p_usuario uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select fm.familia_id
  from public.familia_miembros fm
  join public.familias f on f.id = fm.familia_id
  where fm.user_id = p_usuario
    and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)
    and f.archivado_en is null
$$;

CREATE FUNCTION privado.familias_vigentes_del_usuario() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select fm.familia_id
  from public.familia_miembros fm
  join public.familias f on f.id = fm.familia_id
  where fm.user_id = (select auth.uid())
    and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)
    and f.archivado_en is null
$$;

CREATE FUNCTION privado.hash_token(p_token text) RETURNS text LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex') $$;

CREATE FUNCTION privado.retirar_foto(p_alumno uuid, p_actor uuid, p_motivo text, p_por text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_foto public.fotos_perfil;
begin
  select * into v_foto from public.fotos_perfil f where f.alumno_id = p_alumno and f.estado = 'vigente';
  if not found then
    return null;
  end if;
  update public.fotos_perfil f
  set estado = 'retirada', cerrada_en = now(), cerrada_por = p_actor, motivo = p_motivo
  where f.id = v_foto.id;
  perform privado.registrar('foto', v_foto.id, p_alumno, 'retirar_foto',
    jsonb_build_object('foto_id', v_foto.id, 'por', p_por, 'motivo', p_motivo), p_actor);
  return v_foto.ruta;
end;
$$;

CREATE FUNCTION privado.vincular_familia(p_alumno uuid, p_familia uuid, p_actor uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_vinculo public.familia_alumnos;
begin
  if not exists (select 1 from public.familias where id = p_familia and archivado_en is null) then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  select * into v_vinculo from public.familia_alumnos
  where familia_id = p_familia and alumno_id = p_alumno for update;
  if found and public.vinculo_vigente(v_vinculo.vigente_desde, v_vinculo.revocado_en) then
    raise exception 'El alumno ya está vinculado a esa familia.' using errcode = 'P0001';
  end if;
  if found then
    -- La clave del vínculo es (familia, alumno): reabrirlo conserva el registro
    -- y el cambio anterior queda en registro_cambios.
    update public.familia_alumnos set vigente_desde = now(), revocado_en = null
    where familia_id = p_familia and alumno_id = p_alumno;
  else
    insert into public.familia_alumnos (familia_id, alumno_id) values (p_familia, p_alumno);
  end if;
  perform privado.registrar('familia_alumno', p_familia, p_alumno, 'vincular_familia',
    jsonb_build_object('familia_id', p_familia,
      'vinculo_anterior', case when v_vinculo.familia_id is null then null
        else jsonb_build_object('vigente_desde', v_vinculo.vigente_desde, 'revocado_en', v_vinculo.revocado_en) end),
    p_actor);
end;
$$;

CREATE FUNCTION public.aceptar_invitacion(p_token text, p_password text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_inv public.invitaciones;
  v_familia uuid;
  v_hash text := privado.hash_token(p_token);
  v_user uuid := gen_random_uuid();
begin
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'Usa una contraseña de al menos 8 caracteres.' using errcode = 'P0001';
  end if;
  if octet_length(p_password) > 72 then
    raise exception 'Usa una contraseña de como máximo 72 caracteres.' using errcode = 'P0001';
  end if;

  -- Mismo orden que el reenvío: primero familia y luego invitación.
  select familia_id into v_familia from public.invitaciones where token_hash = v_hash;
  if not found then
    raise exception 'Esta invitación ya no es válida. Pide a la administración que te envíe otra.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia and archivado_en is null for share;
  if v_familia is not null and not found then
    raise exception 'Esta invitación ya no es válida. Pide a la administración que te envíe otra.' using errcode = 'P0001';
  end if;
  select * into v_inv from public.invitaciones where token_hash = v_hash for update;
  if not found or privado.estado_invitacion(v_inv) <> 'vigente' then
    raise exception 'Esta invitación ya no es válida. Pide a la administración que te envíe otra.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_inv.email) then
    raise exception 'Ese correo ya tiene una cuenta. Entra con tu correo o pide ayuda a la administración.' using errcode = 'P0001';
  end if;

  -- Misma forma que una cuenta creada por Auth con correo y contraseña. El
  -- correo queda confirmado porque el enlace lo entregó el club.
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, reauthentication_token, phone_change, phone_change_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_inv.email,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(),
    '', '', '', '', '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_user, v_user::text, 'email',
    jsonb_build_object('sub', v_user::text, 'email', v_inv.email, 'email_verified', true), null, now(), now());

  if v_inv.familia_id is not null then
    insert into public.familia_miembros (familia_id, user_id) values (v_inv.familia_id, v_user);
  else
    perform privado.vincular_personal(v_user, v_inv.personal);
  end if;
  update public.invitaciones set usada_en = now(), usada_por = v_user where id = v_inv.id;
  perform privado.registrar('invitacion', v_inv.id, null, 'aceptar_invitacion',
    jsonb_build_object('familia_id', v_inv.familia_id, 'email', v_inv.email), v_user);
  return v_inv.email;
end;
$$;

CREATE FUNCTION public.admin_archivar_alumno(p_alumno uuid, p_archivar boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_alumno public.alumnos;
begin
  select * into v_alumno from public.alumnos where id = p_alumno for update;
  if not found then
    raise exception 'No existe ese alumno.' using errcode = 'P0001';
  end if;
  if p_archivar = (v_alumno.archivado_en is not null) then
    raise exception '%', case when p_archivar then 'El alumno ya está archivado.' else 'El alumno no está archivado.' end
      using errcode = 'P0001';
  end if;
  update public.alumnos set archivado_en = case when p_archivar then now() end where id = p_alumno;
  perform privado.registrar('alumno', p_alumno, p_alumno, case when p_archivar then 'archivar' else 'restaurar' end,
    '{}', v_actor);
end;
$$;

CREATE FUNCTION public.admin_archivar_categoria(p_id uuid, p_archivar boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
begin
  perform 1 from public.categorias where id = p_id for update;
  if p_archivar and exists (select 1 from public.alumnos where categoria_id = p_id and archivado_en is null) then
    raise exception 'Mueve primero a los alumnos activos de esta categoría.' using errcode = 'P0001';
  end if;
  update public.categorias set archivado_en = case when p_archivar then now() end
  where id = p_id and (archivado_en is null) = p_archivar;
  if not found then
    raise exception 'La categoría no existe o ya tiene ese estado.' using errcode = 'P0001';
  end if;
  perform privado.registrar('categoria', p_id, null, case when p_archivar then 'archivar' else 'restaurar' end, '{}', v_actor);
end;
$$;

CREATE FUNCTION public.admin_archivar_entrenador(p_entrenador uuid, p_archivar boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_fila public.entrenadores;
begin
  select * into v_fila from public.entrenadores where id = p_entrenador for update;
  if not found then
    raise exception 'No existe ese responsable.' using errcode = 'P0001';
  end if;
  if (v_fila.archivado_en is not null) = p_archivar then
    return;
  end if;
  update public.entrenadores set archivado_en = case when p_archivar then now() end where id = p_entrenador;
  perform privado.registrar('entrenador', p_entrenador, null,
    case when p_archivar then 'archivar_entrenador' else 'restaurar_entrenador' end, '{}', v_actor);
end;
$$;

CREATE FUNCTION public.admin_cancelar_invitacion(p_invitacion uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_inv public.invitaciones;
begin
  select * into v_inv from public.invitaciones where id = p_invitacion for update;
  if not found or privado.estado_invitacion(v_inv) <> 'vigente' then
    raise exception 'La invitación no existe o ya no está vigente.' using errcode = 'P0001';
  end if;
  -- Las invitaciones de personal solo las cancela quien podría haberlas creado.
  if v_inv.personal is not null then
    if v_inv.personal ->> 'rol' = 'administrador' then
      perform privado.exigir_general();
    else
      perform privado.exigir_modulo(case when v_inv.personal ->> 'rol' = 'mecanico' then 'taller' else 'academia' end);
    end if;
  end if;
  update public.invitaciones set cancelada_en = now() where id = p_invitacion;
  perform privado.registrar('invitacion', p_invitacion, null, 'cancelar_invitacion',
    jsonb_build_object('familia_id', v_inv.familia_id, 'email', v_inv.email), v_actor);
end;
$$;

CREATE FUNCTION public.admin_corregir_alumno(p_alumno uuid, p_nombres text, p_apellidos text, p_categoria uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_nombres text := privado.texto_requerido(p_nombres, 'los nombres');
  v_apellidos text := privado.texto_requerido(p_apellidos, 'los apellidos');
  v_antes public.alumnos := privado.alumno_activo_para_cambio(p_alumno);
begin
  if p_categoria is distinct from v_antes.categoria_id then
    perform privado.exigir_categoria_activa(p_categoria);
  end if;
  if (v_antes.nombres, v_antes.apellidos, v_antes.categoria_id) = (v_nombres, v_apellidos, p_categoria) then
    return;
  end if;
  update public.alumnos
  set nombres = v_nombres, apellidos = v_apellidos, categoria_id = p_categoria, actualizado_en = now()
  where id = p_alumno;
  perform privado.registrar('alumno', p_alumno, p_alumno, 'corregir',
    jsonb_build_object(
      'antes', jsonb_build_object('nombres', v_antes.nombres, 'apellidos', v_antes.apellidos, 'categoria_id', v_antes.categoria_id),
      'despues', jsonb_build_object('nombres', v_nombres, 'apellidos', v_apellidos, 'categoria_id', p_categoria)),
    v_actor);
end;
$$;

CREATE FUNCTION public.admin_corregir_familia(p_familia uuid, p_nombre text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la familia', 80);
  v_familia public.familias;
begin
  select * into v_familia from public.familias where id = p_familia for update;
  if not found or v_familia.archivado_en is not null then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  if v_familia.nombre = v_nombre then
    return;
  end if;
  update public.familias set nombre = v_nombre where id = p_familia;
  perform privado.registrar('familia', p_familia, null, 'corregir_familia',
    jsonb_build_object('nombre_anterior', v_familia.nombre, 'nombre', v_nombre), v_actor);
end;
$$;

CREATE FUNCTION public.admin_crear_alumno(p_nombres text, p_apellidos text, p_categoria uuid, p_familia uuid DEFAULT NULL::uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_nombres text := privado.texto_requerido(p_nombres, 'los nombres');
  v_apellidos text := privado.texto_requerido(p_apellidos, 'los apellidos');
  v_id uuid;
begin
  perform privado.exigir_categoria_activa(p_categoria);
  insert into public.alumnos (nombres, apellidos, categoria_id)
  values (v_nombres, v_apellidos, p_categoria)
  returning id into v_id;
  insert into public.matriculas (alumno_id, creado_por) values (v_id, v_actor);
  perform privado.registrar('alumno', v_id, v_id, 'crear',
    jsonb_build_object('nombres', v_nombres, 'apellidos', v_apellidos, 'categoria_id', p_categoria), v_actor);
  if p_familia is not null then
    perform privado.vincular_familia(v_id, p_familia, v_actor);
  end if;
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_crear_entrenador(p_id uuid, p_nombre text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre del responsable', 80);
begin
  perform privado.exigir_clave(p_id);
  if exists (select 1 from public.entrenadores where id = p_id) then
    if exists (select 1 from public.entrenadores where id = p_id and nombre = v_nombre) then
      return p_id;
    end if;
    perform privado.clave_reutilizada();
  end if;
  if exists (select 1 from public.entrenadores where lower(nombre) = lower(v_nombre)) then
    raise exception 'Ya existe un responsable con ese nombre.' using errcode = 'P0001';
  end if;
  insert into public.entrenadores (id, nombre) values (p_id, v_nombre);
  perform privado.registrar('entrenador', p_id, null, 'crear_entrenador', jsonb_build_object('nombre', v_nombre), v_actor);
  return p_id;
end;
$$;

CREATE FUNCTION public.admin_crear_familia(p_id uuid, p_nombre text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la familia', 80);
begin
  perform privado.exigir_clave(p_id);
  insert into public.familias (id, nombre) values (p_id, v_nombre)
  on conflict (id) do nothing;
  if found then
    perform privado.registrar('familia', p_id, null, 'crear_familia', jsonb_build_object('nombre', v_nombre), v_actor);
  elsif not exists (
    select 1 from public.registro_cambios
    where entidad = 'familia' and entidad_id = p_id and accion = 'crear_familia'
      and actor = v_actor and detalle ->> 'nombre' = v_nombre
  ) then
    perform privado.clave_reutilizada();
  end if;
  return p_id;
end;
$$;

CREATE FUNCTION public.admin_desvincular_familia(p_alumno uuid, p_familia uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
begin
  perform privado.alumno_activo_para_cambio(p_alumno);
  update public.familia_alumnos set revocado_en = now()
  where familia_id = p_familia and alumno_id = p_alumno
    and public.vinculo_vigente(vigente_desde, revocado_en);
  if not found then
    raise exception 'El alumno no tiene un vínculo vigente con esa familia.' using errcode = 'P0001';
  end if;
  perform privado.registrar('familia_alumno', p_familia, p_alumno, 'desvincular_familia',
    jsonb_build_object('familia_id', p_familia), v_actor);
end;
$$;

CREATE FUNCTION public.admin_guardar_categoria(p_id uuid, p_nombre text, p_orden integer, p_descripcion text DEFAULT NULL::text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la categoría');
  v_antes public.categorias;
  v_id uuid;
begin
  if exists (select 1 from public.categorias where lower(nombre) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe una categoría con ese nombre.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.categorias (nombre, orden, descripcion) values (v_nombre, coalesce(p_orden, 0), nullif(btrim(p_descripcion), '')) returning id into v_id;
    perform privado.registrar('categoria', v_id, null, 'crear',
      jsonb_build_object('nombre', v_nombre, 'orden', coalesce(p_orden, 0)), v_actor);
  else
    select * into v_antes from public.categorias where id = p_id for update;
    if not found then
      raise exception 'No existe esa categoría.' using errcode = 'P0001';
    end if;
    update public.categorias set nombre = v_nombre, orden = coalesce(p_orden, orden),
      descripcion = nullif(btrim(p_descripcion), '') where id = p_id;
    v_id := p_id;
    perform privado.registrar('categoria', v_id, null, 'corregir',
      jsonb_build_object(
        'antes', jsonb_build_object('nombre', v_antes.nombre, 'orden', v_antes.orden),
        'despues', jsonb_build_object('nombre', v_nombre, 'orden', coalesce(p_orden, v_antes.orden))),
      v_actor);
  end if;
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_invitar_representante(p_familia uuid, p_email text) RETURNS TABLE(invitacion_id uuid, token text, caduca_en timestamp with time zone) LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_email text := privado.email_normalizado(p_email);
  v_token text := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  v_id uuid;
  v_caduca timestamptz := now() + make_interval(days => privado.dias_validez_invitacion());
  v_canceladas uuid[];
begin
  -- Bloqueo de la familia: dos invitaciones simultáneas al mismo correo se ordenan.
  perform 1 from public.familias where id = p_familia and archivado_en is null for update;
  if not found then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Ese correo ya tiene una cuenta en la plataforma. Esta versión solo invita a correos nuevos.' using errcode = 'P0001';
  end if;

  with canceladas as (
    update public.invitaciones i set cancelada_en = now()
    where i.familia_id = p_familia and i.email = v_email and privado.estado_invitacion(i) = 'vigente'
    returning i.id
  )
  select coalesce(array_agg(id), '{}') into v_canceladas from canceladas;

  insert into public.invitaciones (familia_id, email, token_hash, creado_por, caduca_en)
  values (p_familia, v_email, privado.hash_token(v_token), v_actor, v_caduca)
  returning id into v_id;

  perform privado.registrar('invitacion', v_id, null, 'invitar',
    jsonb_build_object('familia_id', p_familia, 'email', v_email, 'caduca_en', v_caduca, 'reemplaza', to_jsonb(v_canceladas)), v_actor);
  return query select v_id, v_token, v_caduca;
end;
$$;

CREATE FUNCTION public.admin_representantes_familia(p_familia uuid) RETURNS TABLE(user_id uuid, email text, vigente_desde timestamp with time zone, revocado_en timestamp with time zone) LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform privado.exigir_administrador();
  return query
    select fm.user_id, u.email::text, fm.vigente_desde, fm.revocado_en
    from public.familia_miembros fm
    join auth.users u on u.id = fm.user_id
    where fm.familia_id = p_familia
    order by fm.vigente_desde;
end;
$$;

CREATE FUNCTION public.admin_retirar_foto(p_alumno uuid, p_motivo text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo del retiro', 300);
begin
  perform 1 from public.alumnos a where a.id = p_alumno for update;
  if not found then
    raise exception 'No existe ese alumno.' using errcode = 'P0001';
  end if;
  return privado.retirar_foto(p_alumno, v_actor, v_motivo, 'administración');
end;
$$;

CREATE FUNCTION public.admin_revisar_documento(p_version uuid, p_aprobar boolean, p_observacion text DEFAULT NULL::text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_version public.documento_versiones;
  v_documento public.documentos;
  v_observacion text;
begin
  if not coalesce(p_aprobar, false) then
    v_observacion := privado.texto_requerido(p_observacion, 'qué debe corregir la familia', 500);
  end if;
  select d.* into v_documento from public.documentos d
  join public.documento_versiones v on v.documento_id = d.id
  where v.id = p_version
  for update of d;
  if not found then
    raise exception 'No existe ese documento.' using errcode = 'P0001';
  end if;
  select * into v_version from public.documento_versiones where id = p_version;
  if v_version.estado <> 'pendiente' then
    raise exception 'Este documento ya fue revisado o sustituido. Recarga la página.' using errcode = 'P0001';
  end if;
  update public.documento_versiones
  set estado = case when p_aprobar then 'aprobada' else 'observada' end,
      observacion = v_observacion, revisado_por = v_actor, revisado_en = now()
  where id = p_version;
  perform privado.registrar('documento', v_documento.id, v_documento.alumno_id,
    case when p_aprobar then 'aprobar_documento' else 'observar_documento' end,
    jsonb_build_object('tipo_id', v_documento.tipo_id, 'version', v_version.numero, 'version_id', p_version, 'observacion', v_observacion),
    v_actor);
end;
$$;

CREATE FUNCTION public.admin_vincular_familia(p_alumno uuid, p_familia uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
begin
  perform privado.alumno_activo_para_cambio(p_alumno);
  perform privado.vincular_familia(p_alumno, p_familia, v_actor);
end;
$$;

CREATE FUNCTION public.consultar_invitacion(p_token text) RETURNS TABLE(estado text, familia text, email text, caduca_en timestamp with time zone) LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_inv public.invitaciones;
  v_familia public.familias;
begin
  select * into v_inv from public.invitaciones where token_hash = privado.hash_token(p_token);
  if not found then
    return query select 'no_existe'::text, null::text, null::text, null::timestamptz;
    return;
  end if;
  select * into v_familia from public.familias where id = v_inv.familia_id;
  if v_familia.archivado_en is not null then
    return query select 'cancelada'::text, null::text, null::text, null::timestamptz;
    return;
  end if;
  if privado.estado_invitacion(v_inv) <> 'vigente' then
    return query select privado.estado_invitacion(v_inv), null::text, null::text, null::timestamptz;
    return;
  end if;
  return query select 'vigente'::text, coalesce(v_familia.nombre, v_inv.personal ->> 'nombre'), v_inv.email, v_inv.caduca_en;
end;
$$;

CREATE FUNCTION public.es_entrenador() RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select privado.entrenador_del_usuario() is not null $$;

CREATE FUNCTION public.familia_ficha_alumno(p_alumno uuid) RETURNS TABLE(categoria text, matricula text, estado text, planes text[]) LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select
    (select c.nombre from public.categorias c where c.id = a.categoria_id), a.matricula, a.estado,
    coalesce((select array_agg(p.nombre order by p.tipo, p.nombre, mp.vigente_desde)
      from public.matriculas m
      join public.matricula_planes mp on mp.matricula_id = m.id
      join public.planes p on p.id = mp.plan_id
      where m.alumno_id = a.id and m.fecha_baja is null
        and mp.anulado_en is null
        and (mp.vigente_hasta is null or mp.vigente_hasta >= privado.hoy())), '{}')
  from public.alumnos a
  where a.id = p_alumno
    and a.id in (select privado.alumnos_vigentes_del_usuario((select auth.uid())))
$$;

CREATE FUNCTION public.familia_puede_cambiar_foto(p_alumno uuid) RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists (select 1 from privado.alumnos_vigentes_del_usuario() a where a = p_alumno)
$$;

CREATE FUNCTION public.familia_puede_subir_documento(p_alumno uuid) RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists (select 1 from privado.alumnos_vigentes_del_usuario() a where a = p_alumno)
$$;

CREATE FUNCTION public.familia_registrar_documento(p_usuario uuid, p_alumno uuid, p_tipo uuid, p_ruta text, p_nombre text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_nombre text;
  v_objeto record;
  v_documento uuid;
  v_actual public.documento_versiones;
  v_numero integer;
  v_id uuid;
begin
  if p_usuario is null or p_alumno is null or p_alumno not in (select privado.alumnos_vigentes_del_usuario(p_usuario)) then
    raise exception 'No puedes subir documentos para ese alumno.' using errcode = '42501';
  end if;
  v_nombre := privado.texto_requerido(p_nombre, 'el nombre del archivo', 120);
  if not exists (select 1 from public.tipos_documento where id = p_tipo and archivado_en is null) then
    raise exception 'Elige un tipo de documento.' using errcode = 'P0001';
  end if;
  if privado.alumno_de_ruta(p_ruta) is distinct from p_alumno then
    raise exception 'El archivo no corresponde a ese alumno.' using errcode = 'P0001';
  end if;
  select o.metadata ->> 'mimetype' as mime, (o.metadata ->> 'size')::bigint as tamano into v_objeto
  from storage.objects o
  where o.bucket_id = 'documentos-familias' and o.name = p_ruta;
  if not found then
    raise exception 'No encontramos el archivo subido. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.documento_versiones where ruta = p_ruta) then
    raise exception 'Ese archivo ya está registrado.' using errcode = 'P0001';
  end if;

  insert into public.documentos (alumno_id, tipo_id) values (p_alumno, p_tipo) on conflict do nothing;
  -- Bloqueo del documento: coordina sustituciones y revisiones simultáneas.
  select id into v_documento from public.documentos where alumno_id = p_alumno and tipo_id = p_tipo for update;

  select * into v_actual from public.documento_versiones where documento_id = v_documento and estado <> 'sustituida';
  if found then
    if v_actual.estado = 'aprobada' then
      raise exception 'Este documento ya está aprobado. Si necesitas cambiarlo, avisa a la administración.' using errcode = 'P0001';
    end if;
    update public.documento_versiones set estado = 'sustituida', sustituida_en = now() where id = v_actual.id;
  end if;
  select coalesce(max(numero), 0) + 1 into v_numero from public.documento_versiones where documento_id = v_documento;

  insert into public.documento_versiones (documento_id, numero, ruta, nombre_original, tipo_mime, tamano_bytes, subido_por)
  values (v_documento, v_numero, p_ruta, v_nombre, v_objeto.mime, v_objeto.tamano, p_usuario)
  returning id into v_id;
  perform privado.registrar('documento', v_documento, p_alumno, case when v_actual.id is null then 'subir_documento' else 'sustituir_documento' end,
    jsonb_build_object('tipo_id', p_tipo, 'version', v_numero, 'version_id', v_id, 'sustituye', v_actual.id), p_usuario);
  return v_id;
end;
$$;

CREATE FUNCTION public.familia_registrar_foto(p_usuario uuid, p_alumno uuid, p_ruta text, p_ancho integer, p_alto integer) RETURNS TABLE(id uuid, ruta_anterior text) LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_tamano bigint;
  v_mime text;
  v_anterior public.fotos_perfil;
  v_id uuid;
begin
  if p_usuario is null or p_alumno is null then
    raise exception 'No puedes cambiar la foto de ese alumno.' using errcode = '42501';
  end if;
  perform 1 from public.alumnos a where a.id = p_alumno for update;
  if p_alumno not in (select privado.alumnos_vigentes_del_usuario(p_usuario)) then
    raise exception 'No puedes cambiar la foto de ese alumno.' using errcode = '42501';
  end if;
  if privado.alumno_de_ruta_foto(p_ruta) is distinct from p_alumno then
    raise exception 'La foto no corresponde a ese alumno.' using errcode = 'P0001';
  end if;
  select (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype' into v_tamano, v_mime
  from storage.objects o
  where o.bucket_id = 'fotos-perfil' and o.name = p_ruta;
  if not found then
    raise exception 'No encontramos la foto subida. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  if v_mime is distinct from 'image/jpeg' then
    raise exception 'La foto no tiene el formato esperado.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.fotos_perfil f where f.ruta = p_ruta) then
    raise exception 'Esa foto ya está registrada.' using errcode = 'P0001';
  end if;

  select * into v_anterior from public.fotos_perfil f where f.alumno_id = p_alumno and f.estado = 'vigente';
  if found then
    update public.fotos_perfil f set estado = 'sustituida', cerrada_en = now(), cerrada_por = p_usuario where f.id = v_anterior.id;
  end if;
  insert into public.fotos_perfil (alumno_id, ruta, ancho, alto, tamano_bytes, subida_por)
  values (p_alumno, p_ruta, p_ancho, p_alto, v_tamano, p_usuario)
  returning fotos_perfil.id into v_id;
  perform privado.registrar('foto', v_id, p_alumno, case when v_anterior.id is null then 'subir_foto' else 'sustituir_foto' end,
    jsonb_build_object('foto_id', v_id, 'sustituye', v_anterior.id), p_usuario);
  return query select v_id, v_anterior.ruta;
end;
$$;

CREATE FUNCTION public.familia_retirar_foto(p_alumno uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_usuario uuid := auth.uid();
begin
  if v_usuario is null or p_alumno is null then
    raise exception 'No puedes cambiar la foto de ese alumno.' using errcode = '42501';
  end if;
  perform 1 from public.alumnos a where a.id = p_alumno for update;
  if p_alumno not in (select privado.alumnos_vigentes_del_usuario(v_usuario)) then
    raise exception 'No puedes cambiar la foto de ese alumno.' using errcode = '42501';
  end if;
  return privado.retirar_foto(p_alumno, v_usuario, null, 'familia');
end;
$$;

CREATE FUNCTION privado.categorias_familiares_del_usuario() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select distinct a.categoria_id
  from public.alumnos a
  join public.matriculas m on m.alumno_id = a.id and m.fecha_baja is null
  where a.id in (select privado.alumnos_vigentes_del_usuario()) and a.archivado_en is null and a.categoria_id is not null
$$;

CREATE FUNCTION privado.categorias_del_entrenador() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select categoria_id from public.entrenador_categorias where entrenador_id = (select privado.entrenador_del_usuario())
$$;

create function privado.vincular_personal(p_usuario uuid, p_personal jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := p_personal ->> 'rol';
begin
  if v_rol = 'administrador' then
    insert into public.administradores (user_id, nombre, general)
    values (p_usuario, p_personal ->> 'nombre', coalesce((p_personal ->> 'general')::boolean, false));
    insert into public.administrador_areas (user_id, area_id, nivel)
    select p_usuario, (x ->> 'area_id')::uuid, x ->> 'nivel' from jsonb_array_elements(coalesce(p_personal -> 'areas', '[]')) x;
  elsif v_rol = 'entrenador' then
    update public.entrenadores set user_id = p_usuario where id = (p_personal ->> 'ficha_id')::uuid and user_id is null and archivado_en is null;
    if not found then
      raise exception 'Esta invitación ya no es válida. Pide otra a la administración.' using errcode = 'P0001';
    end if;
  elsif v_rol = 'mecanico' then
    update public.mecanicos set user_id = p_usuario where id = (p_personal ->> 'ficha_id')::uuid and user_id is null and archivado_en is null;
    if not found then
      raise exception 'Esta invitación ya no es válida. Pide otra a la administración.' using errcode = 'P0001';
    end if;
  else
    raise exception 'Esta invitación no indica un rol válido.' using errcode = 'P0001';
  end if;
end;
$$;

create function public.invitar_personal(p_email text, p_personal jsonb) returns table (invitacion_id uuid, token text, caduca_en timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := p_personal ->> 'rol';
  v_actor uuid;
  v_email text := privado.email_normalizado(p_email);
  v_token text := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  v_id uuid;
  v_caduca timestamptz := now() + make_interval(days => privado.dias_validez_invitacion());
begin
  -- Un administrador solo lo da de alta la administración general; las fichas, quien lleva el módulo.
  v_actor := case v_rol when 'administrador' then privado.exigir_general()
    when 'entrenador' then privado.exigir_modulo('academia') when 'mecanico' then privado.exigir_modulo('taller') end;
  if v_actor is null then
    raise exception 'Elige el rol de la cuenta.' using errcode = 'P0001';
  end if;
  perform privado.texto_requerido(p_personal ->> 'nombre', 'el nombre', 80);
  if v_rol = 'administrador' and exists (select 1 from jsonb_array_elements(coalesce(p_personal -> 'areas', '[]')) x
    where x ->> 'nivel' not in ('consulta', 'gestion') or not exists (select 1 from public.areas_financieras a where a.id::text = x ->> 'area_id')) then
    raise exception 'Revisa las áreas y sus permisos.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Ese correo ya tiene una cuenta.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invitar:' || v_email, 0));
  update public.invitaciones i set cancelada_en = now() where i.email = v_email and privado.estado_invitacion(i) = 'vigente';
  insert into public.invitaciones (personal, email, token_hash, creado_por, caduca_en)
  values (p_personal, v_email, privado.hash_token(v_token), v_actor, v_caduca) returning id into v_id;
  perform privado.registrar('invitacion', v_id, null, 'invitar_personal', jsonb_build_object('email', v_email, 'rol', v_rol), v_actor);
  return query select v_id, v_token, v_caduca;
end;
$$;

create function public.general_personal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_general();
  return jsonb_build_object(
    'administradores', (select coalesce(jsonb_agg(jsonb_build_object('user_id', a.user_id, 'nombre', a.nombre, 'email', u.email, 'general', a.general,
        'activo', public.vinculo_vigente(a.vigente_desde, a.revocado_en),
        'areas', (select coalesce(jsonb_agg(jsonb_build_object('area_id', x.area_id, 'nivel', x.nivel)), '[]') from public.administrador_areas x where x.user_id = a.user_id))
        order by a.general desc, a.nombre), '[]') from public.administradores a join auth.users u on u.id = a.user_id),
    'entrenadores', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'email', u.email, 'activo', e.archivado_en is null) order by e.nombre), '[]')
      from public.entrenadores e left join auth.users u on u.id = e.user_id),
    'mecanicos', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'email', u.email, 'puede_cotizar', e.puede_cotizar, 'activo', e.archivado_en is null) order by e.nombre), '[]')
      from public.mecanicos e left join auth.users u on u.id = e.user_id));
end;
$$;

create function public.admin_categorias_entrenador(p_entrenador uuid, p_categorias uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
begin
  perform 1 from public.entrenadores where id = p_entrenador for update;
  if not found then
    raise exception 'No existe ese entrenador.' using errcode = 'P0001';
  end if;
  delete from public.entrenador_categorias where entrenador_id = p_entrenador;
  insert into public.entrenador_categorias (entrenador_id, categoria_id) select distinct p_entrenador, x from unnest(p_categorias) x where x is not null;
  perform privado.registrar('entrenador', p_entrenador, null, 'asignar_categorias', jsonb_build_object('categorias', to_jsonb(p_categorias)), v_actor);
end;
$$;

create function public.entrenador_alumnos() returns table (id uuid, nombre text, matricula text, categoria text, estado text, tiene_foto boolean,
  emergencia_nombre text, emergencia_telefono text, emergencia_parentesco text, tiene_alertas boolean)
language sql stable security definer set search_path = '' as $$
  -- Lo que un entrenador necesita en la montaña: a quién llamar y si hay indicaciones médicas, sin el expediente.
  select a.id, a.nombres || ' ' || a.apellidos, a.matricula, c.nombre, a.estado,
    exists (select 1 from public.fotos_perfil f where f.alumno_id = a.id and f.estado = 'vigente'),
    d.emergencia_nombre, d.emergencia_telefono, d.emergencia_parentesco,
    exists (select 1 from public.alumno_medico m where m.alumno_id = a.id and coalesce(m.alergias, m.condiciones, m.medicamentos) is not null)
  from public.alumnos a join public.categorias c on c.id = a.categoria_id
  left join public.alumno_datos d on d.alumno_id = a.id
  where a.archivado_en is null and a.estado <> 'baja' and a.categoria_id in (select privado.categorias_del_entrenador())
  order by c.orden, a.nombres, a.apellidos
$$;

create function public.admin_guardar_datos_alumno(p_alumno uuid, p_datos jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
begin
  perform privado.alumno_activo_para_cambio(p_alumno);
  perform privado.guardar_datos_alumno(p_alumno, p_datos, v_actor);
end;
$$;

create function public.familia_guardar_datos_alumno(p_alumno uuid, p_datos jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_alumno not in (select privado.alumnos_vigentes_del_usuario()) then
    raise exception 'Ese alumno no está en tu cuenta.' using errcode = '42501';
  end if;
  perform privado.guardar_datos_alumno(p_alumno, p_datos, (select auth.uid()));
end;
$$;

create function privado.guardar_datos_alumno(p_alumno uuid, p_datos jsonb, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_nacimiento date;
begin
  begin
    v_nacimiento := nullif(p_datos ->> 'fecha_nacimiento', '')::date;
  exception when others then
    raise exception 'Revisa la fecha de nacimiento.' using errcode = 'P0001';
  end;
  if v_nacimiento is not null and (v_nacimiento > privado.hoy() - 730 or v_nacimiento < privado.hoy() - 36500) then
    raise exception 'Revisa la fecha de nacimiento.' using errcode = 'P0001';
  end if;
  insert into public.alumno_datos (alumno_id, fecha_nacimiento, telefono, emergencia_nombre, emergencia_telefono, emergencia_parentesco, actualizado_por)
  values (p_alumno, v_nacimiento, privado.texto_opcional(p_datos ->> 'telefono', 'el teléfono', 20),
    privado.texto_opcional(p_datos ->> 'emergencia_nombre', 'el contacto', 120), privado.texto_opcional(p_datos ->> 'emergencia_telefono', 'el teléfono', 20),
    privado.texto_opcional(p_datos ->> 'emergencia_parentesco', 'el parentesco', 40), p_actor)
  on conflict (alumno_id) do update set fecha_nacimiento = excluded.fecha_nacimiento, telefono = excluded.telefono, emergencia_nombre = excluded.emergencia_nombre,
    emergencia_telefono = excluded.emergencia_telefono, emergencia_parentesco = excluded.emergencia_parentesco, actualizado_por = p_actor, actualizado_en = now();
  insert into public.alumno_medico (alumno_id, tipo_sangre, alergias, condiciones, medicamentos, seguro, actualizado_por)
  values (p_alumno, privado.texto_opcional(p_datos ->> 'tipo_sangre', 'el tipo de sangre', 5), privado.texto_opcional(p_datos ->> 'alergias', 'las alergias', 500),
    privado.texto_opcional(p_datos ->> 'condiciones', 'las condiciones', 500), privado.texto_opcional(p_datos ->> 'medicamentos', 'los medicamentos', 500),
    privado.texto_opcional(p_datos ->> 'seguro', 'el seguro', 200), p_actor)
  on conflict (alumno_id) do update set tipo_sangre = excluded.tipo_sangre, alergias = excluded.alergias, condiciones = excluded.condiciones,
    medicamentos = excluded.medicamentos, seguro = excluded.seguro, actualizado_por = p_actor, actualizado_en = now();
  -- El registro dice que cambió, nunca el contenido médico.
  perform privado.registrar('alumno', p_alumno, p_alumno, 'actualizar_datos', '{}', p_actor);
end;
$$;

create function public.admin_cambiar_estado_alumno(p_alumno uuid, p_estado text, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('academia');
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_alumno public.alumnos;
begin
  v_alumno := privado.alumno_activo_para_cambio(p_alumno);
  if p_estado is null or p_estado not in ('activo', 'suspendido', 'baja') then
    raise exception 'Elige activo, suspendido o baja.' using errcode = 'P0001';
  end if;
  if v_alumno.estado = p_estado then
    raise exception 'El alumno ya está en ese estado.' using errcode = 'P0001';
  end if;
  update public.alumnos set estado = p_estado, actualizado_en = now() where id = p_alumno;
  if p_estado = 'baja' then
    update public.matriculas set fecha_baja = now() where alumno_id = p_alumno and fecha_baja is null;
  elsif v_alumno.estado = 'baja' then
    -- La misma matrícula HOPE se reabre: planes e historial siguen siendo los suyos.
    update public.matriculas set fecha_baja = null where id = (select id from public.matriculas where alumno_id = p_alumno order by fecha_alta desc limit 1);
  end if;
  perform privado.registrar('alumno', p_alumno, p_alumno, 'cambiar_estado', jsonb_build_object('antes', v_alumno.estado, 'despues', p_estado, 'motivo', v_motivo), v_actor);
end;
$$;
