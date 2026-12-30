-- HOPE TEAM V2 · operación real: contacto y clientes externos, enlaces de contraseña, altas solo por invitación y tarea diaria.

-- ─── Contacto de la cuenta y clientes externos ─────────────────────────────
alter table public.familias
  add column correo text check (correo is null or (correo = lower(correo) and length(correo) between 3 and 254)),
  add column telefono text check (telefono is null or length(telefono) between 7 and 30),
  add column externa boolean not null default false;

create function public.admin_guardar_contacto_cuenta(p_familia uuid, p_correo text, p_telefono text, p_externa boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_correo text := case when nullif(btrim(coalesce(p_correo, '')), '') is not null then privado.email_normalizado(p_correo) end;
  v_telefono text := nullif(btrim(coalesce(p_telefono, '')), '');
  v public.familias;
begin
  select * into v from public.familias where id = p_familia for update;
  if not found or v.archivado_en is not null then
    raise exception 'Elige una cuenta activa.' using errcode = 'P0001';
  end if;
  if v_telefono is not null and v_telefono !~ '^\+?[0-9 ()-]{7,30}$' then
    raise exception 'Escribe un teléfono de 10 dígitos.' using errcode = 'P0001';
  end if;
  if coalesce(p_externa, false) and exists (
    select 1 from public.familia_alumnos fa where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)) then
    raise exception 'Esta cuenta tiene alumnos del equipo: no puede ser cliente externo.' using errcode = 'P0001';
  end if;
  if (v.correo, v.telefono, v.externa) is not distinct from (v_correo, v_telefono, coalesce(p_externa, false)) then
    return;
  end if;
  update public.familias set correo = v_correo, telefono = v_telefono, externa = coalesce(p_externa, false) where id = p_familia;
  perform privado.registrar('familia', p_familia, null, 'actualizar_contacto',
    jsonb_build_object('correo', v_correo, 'telefono', v_telefono, 'externa', coalesce(p_externa, false)), v_actor);
end;
$$;

-- Un cliente externo que entra al equipo deja de ser externo al vincular a su alumno.
create function privado.cuenta_con_alumnos_no_es_externa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.familias set externa = false where id = new.familia_id and externa;
  return new;
end;
$$;
create trigger familia_alumnos_no_externa after insert on public.familia_alumnos
  for each row execute function privado.cuenta_con_alumnos_no_es_externa();

-- ─── Enlaces para elegir otra contraseña ───────────────────────────────────
-- La plataforma no envía correos: la administración crea el enlace y lo entrega.
create table public.enlaces_contrasena (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, token_hash text not null unique,
  creado_por uuid not null references auth.users (id), creado_en timestamptz not null default now(), caduca_en timestamptz not null,
  usado_en timestamptz, cancelado_en timestamptz, check (caduca_en > creado_en));
create index enlaces_contrasena_usuario_idx on public.enlaces_contrasena (user_id);
create index enlaces_contrasena_creado_por_idx on public.enlaces_contrasena (creado_por);
alter table public.enlaces_contrasena enable row level security;
revoke all on public.enlaces_contrasena from public, anon, authenticated;

-- Nadie puede tomar una cuenta con más permisos que la suya: la de un administrador solo la
-- restablece la administración general; la de un entrenador o mecánico, quien lleva su módulo.
create function privado.exigir_gestion_acceso(p_usuario uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_conocido boolean := false;
begin
  if privado.es_general() then
    return v_actor;
  end if;
  if exists (select 1 from public.administradores where user_id = p_usuario) then
    raise exception 'Solo la administración general puede cambiar el acceso de otro administrador.' using errcode = '42501';
  end if;
  if exists (select 1 from public.entrenadores where user_id = p_usuario) then
    perform privado.exigir_modulo('academia');
    v_conocido := true;
  end if;
  if exists (select 1 from public.mecanicos where user_id = p_usuario) then
    perform privado.exigir_modulo('taller');
    v_conocido := true;
  end if;
  if not v_conocido and not exists (select 1 from public.familia_miembros where user_id = p_usuario) then
    raise exception 'No encontramos esa cuenta.' using errcode = 'P0001';
  end if;
  return v_actor;
end;
$$;

create function public.admin_crear_enlace_contrasena(p_usuario uuid) returns table (token text, email text, caduca_en timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_gestion_acceso(p_usuario);
  v_token text := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  v_email text;
  v_caduca timestamptz := now() + interval '48 hours';
  v_id uuid;
begin
  select u.email into v_email from auth.users u where u.id = p_usuario for update;
  if not found or v_email is null or v_email like '%@sistema.invalid' then
    raise exception 'No encontramos esa cuenta.' using errcode = 'P0001';
  end if;
  update public.enlaces_contrasena e set cancelado_en = now() where e.user_id = p_usuario and e.usado_en is null and e.cancelado_en is null;
  insert into public.enlaces_contrasena (user_id, token_hash, creado_por, caduca_en)
  values (p_usuario, privado.hash_token(v_token), v_actor, v_caduca) returning id into v_id;
  perform privado.registrar('invitacion', v_id, null, 'crear_enlace_contrasena', jsonb_build_object('email', v_email), v_actor);
  return query select v_token, v_email, v_caduca;
end;
$$;

create function public.consultar_enlace_contrasena(p_token text) returns table (estado text, email text)
language sql stable security definer set search_path = '' as $$
  select x.estado, case when x.estado = 'vigente' then x.email end from (
    select case when e.id is null then 'no_existe' when e.usado_en is not null then 'usado' when e.cancelado_en is not null then 'cancelado'
      when e.caduca_en <= now() then 'caducado' else 'vigente' end estado, u.email::text email
    from (select privado.hash_token(p_token) h) t
    left join public.enlaces_contrasena e on e.token_hash = t.h
    left join auth.users u on u.id = e.user_id) x
$$;

create function public.usar_enlace_contrasena(p_token text, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.enlaces_contrasena;
  v_email text;
begin
  if length(coalesce(p_password, '')) < 8 or btrim(p_password) = '' then
    raise exception 'Usa una contraseña de al menos 8 caracteres.' using errcode = 'P0001';
  end if;
  if octet_length(p_password) > 72 then
    raise exception 'Usa una contraseña de como máximo 72 caracteres.' using errcode = 'P0001';
  end if;
  select * into v from public.enlaces_contrasena where token_hash = privado.hash_token(p_token) for update;
  if not found or v.usado_en is not null or v.cancelado_en is not null or v.caduca_en <= now() then
    raise exception 'Este enlace ya no sirve. Pide otro a la administración.' using errcode = 'P0001';
  end if;
  update auth.users u set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
  where u.id = v.user_id returning u.email into v_email;
  -- Quien tuviera la contraseña anterior pierde la sesión.
  delete from auth.sessions where user_id = v.user_id;
  update public.enlaces_contrasena set usado_en = now() where id = v.id;
  perform privado.registrar('invitacion', v.id, null, 'cambiar_contrasena', jsonb_build_object('email', v_email), v.user_id);
  return v_email;
end;
$$;

-- Quita o devuelve el acceso de una persona a una cuenta.
create function public.admin_cambiar_acceso_contacto(p_familia uuid, p_usuario uuid, p_activo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  update public.familia_miembros set revocado_en = case when p_activo then null else now() end
  where familia_id = p_familia and user_id = p_usuario and (revocado_en is null) is distinct from p_activo;
  if not found then
    raise exception 'Ese contacto no existe o ya tiene ese estado.' using errcode = 'P0001';
  end if;
  perform privado.registrar('familia', p_familia, null, case when p_activo then 'devolver_acceso' else 'quitar_acceso' end,
    jsonb_build_object('email', (select email from auth.users where id = p_usuario)), v_actor);
end;
$$;

-- Una fila por cuenta activa con lo que falta para que entre.
create function public.admin_accesos() returns table (id uuid, nombre text, externa boolean, correo text, alumnos text[], contactos jsonb, invitacion_email text, invitacion_caduca timestamptz, estado text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_administrador();
  return query
  select f.id, f.nombre, f.externa, f.correo, a.nombres, m.contactos, i.email, i.caduca_en,
    case when m.contactos <> '[]' then 'con_acceso'
      when i.caduca_en > now() then 'invitada'
      when i.caduca_en is not null then 'caducada'
      when f.correo is null then 'sin_correo' else 'sin_invitar' end
  from public.familias f
  cross join lateral (select coalesce(array_agg(al.nombres || ' ' || al.apellidos order by al.nombres), '{}') nombres
    from public.familia_alumnos fa join public.alumnos al on al.id = fa.alumno_id
    where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en) and al.archivado_en is null) a
  cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'email', u.email, 'ultimo_ingreso', u.last_sign_in_at) order by u.email), '[]') contactos
    from public.familia_miembros fm join auth.users u on u.id = fm.user_id
    where fm.familia_id = f.id and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)) m
  left join lateral (select x.email, x.caduca_en from public.invitaciones x
    where x.familia_id = f.id and x.usada_en is null and x.cancelada_en is null order by x.caduca_en desc limit 1) i on true
  where f.archivado_en is null
  order by f.nombre, f.id;
end;
$$;

-- ─── Altas solo por invitación ─────────────────────────────────────────────
-- Cierra el registro público aunque siga abierto en el panel de Auth: las cuentas nacen en aceptar_invitacion.
create function privado.rechazar_registro_publico() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'supabase_auth_admin' then
    raise exception 'Las cuentas se crean por invitación.' using errcode = '42501';
  end if;
  return new;
end;
$$;
grant usage on schema privado to supabase_auth_admin;
create trigger altas_solo_por_invitacion before insert on auth.users
  for each row execute function privado.rechazar_registro_publico();

-- ─── Tarea diaria ──────────────────────────────────────────────────────────
-- Corre dentro de la base: no depende del servidor web ni de secretos.
create function privado.tarea_diaria() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public.servicio_vencer_reservas();
  for i in 1..200 loop
    v := public.servicio_ejecutar_programador();
    exit when (v ->> 'pausado')::boolean or coalesce((v ->> 'pendientes')::integer, 0) = 0;
  end loop;
  return v;
end;
$$;

do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    -- 6:00 en la Ciudad de México (UTC-6 todo el año), con repaso a las 9:00: repetirla no duplica cargos.
    perform cron.schedule('hope-tarea-diaria', '0 12,15 * * *', 'select privado.tarea_diaria()');
    perform cron.schedule('hope-reservas', '20 * * * *', 'select public.servicio_vencer_reservas()');
    perform cron.schedule('hope-limpiar-historial', '40 8 * * 0', $c$delete from cron.job_run_details where end_time < now() - interval '30 days'$c$);
  end if;
end $$;

-- ─── Permisos ──────────────────────────────────────────────────────────────
revoke all on function public.admin_guardar_contacto_cuenta(uuid, text, text, boolean), public.admin_crear_enlace_contrasena(uuid), public.consultar_enlace_contrasena(text),
  public.usar_enlace_contrasena(text, text), public.admin_cambiar_acceso_contacto(uuid, uuid, boolean), public.admin_accesos(),
  privado.cuenta_con_alumnos_no_es_externa(), privado.exigir_gestion_acceso(uuid), privado.rechazar_registro_publico(), privado.tarea_diaria()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_guardar_contacto_cuenta(uuid, text, text, boolean), public.admin_crear_enlace_contrasena(uuid),
  public.admin_cambiar_acceso_contacto(uuid, uuid, boolean), public.admin_accesos() to authenticated;
grant execute on function public.consultar_enlace_contrasena(text), public.usar_enlace_contrasena(text, text) to anon, authenticated;
grant execute on function privado.rechazar_registro_publico() to supabase_auth_admin;

-- El personal también lleva su usuario, para poder crearle un enlace de contraseña.
create or replace function public.general_personal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_general();
  return jsonb_build_object(
    'administradores', (select coalesce(jsonb_agg(jsonb_build_object('user_id', a.user_id, 'nombre', a.nombre, 'email', u.email, 'general', a.general,
        'activo', public.vinculo_vigente(a.vigente_desde, a.revocado_en),
        'areas', (select coalesce(jsonb_agg(jsonb_build_object('area_id', x.area_id, 'nivel', x.nivel)), '[]') from public.administrador_areas x where x.user_id = a.user_id))
        order by a.general desc, a.nombre), '[]') from public.administradores a join auth.users u on u.id = a.user_id),
    'entrenadores', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'user_id', e.user_id, 'nombre', e.nombre, 'email', u.email, 'activo', e.archivado_en is null) order by e.nombre), '[]')
      from public.entrenadores e left join auth.users u on u.id = e.user_id),
    'mecanicos', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'user_id', e.user_id, 'nombre', e.nombre, 'email', u.email, 'puede_cotizar', e.puede_cotizar, 'activo', e.archivado_en is null) order by e.nombre), '[]')
      from public.mecanicos e left join auth.users u on u.id = e.user_id));
end;
$$;

-- ─── Ficha del alumno: lo que trae el expediente en papel ──────────────────
alter table public.alumno_datos
  add column apodo text, add column fecha_ingreso date, add column padre text, add column madre text;
alter table public.alumno_medico add column poliza text, add column hospital text;

create or replace function privado.guardar_datos_alumno(p_alumno uuid, p_datos jsonb, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_nacimiento date;
  v_ingreso date;
begin
  begin
    v_nacimiento := nullif(p_datos ->> 'fecha_nacimiento', '')::date;
  exception when others then
    raise exception 'Revisa la fecha de nacimiento.' using errcode = 'P0001';
  end;
  if v_nacimiento is not null and (v_nacimiento > privado.hoy() - 730 or v_nacimiento < privado.hoy() - 36500) then
    raise exception 'Revisa la fecha de nacimiento.' using errcode = 'P0001';
  end if;
  begin
    v_ingreso := nullif(p_datos ->> 'fecha_ingreso', '')::date;
  exception when others then
    raise exception 'Revisa la fecha de ingreso.' using errcode = 'P0001';
  end;
  if v_ingreso is not null and (v_ingreso > privado.hoy() + 366 or v_ingreso < privado.hoy() - 36500 or v_ingreso <= v_nacimiento) then
    raise exception 'Revisa la fecha de ingreso.' using errcode = 'P0001';
  end if;
  insert into public.alumno_datos (alumno_id, fecha_nacimiento, telefono, emergencia_nombre, emergencia_telefono, emergencia_parentesco, apodo, fecha_ingreso, padre, madre, actualizado_por)
  values (p_alumno, v_nacimiento, privado.texto_opcional(p_datos ->> 'telefono', 'el teléfono', 20),
    privado.texto_opcional(p_datos ->> 'emergencia_nombre', 'el contacto', 120), privado.texto_opcional(p_datos ->> 'emergencia_telefono', 'el teléfono', 60),
    privado.texto_opcional(p_datos ->> 'emergencia_parentesco', 'el parentesco', 40), privado.texto_opcional(p_datos ->> 'apodo', 'el apodo', 60), v_ingreso,
    privado.texto_opcional(p_datos ->> 'padre', 'el nombre del padre', 120), privado.texto_opcional(p_datos ->> 'madre', 'el nombre de la madre', 120), p_actor)
  on conflict (alumno_id) do update set fecha_nacimiento = excluded.fecha_nacimiento, telefono = excluded.telefono, emergencia_nombre = excluded.emergencia_nombre,
    emergencia_telefono = excluded.emergencia_telefono, emergencia_parentesco = excluded.emergencia_parentesco, apodo = excluded.apodo, fecha_ingreso = excluded.fecha_ingreso,
    padre = excluded.padre, madre = excluded.madre, actualizado_por = p_actor, actualizado_en = now();
  insert into public.alumno_medico (alumno_id, tipo_sangre, alergias, condiciones, medicamentos, seguro, poliza, hospital, actualizado_por)
  values (p_alumno, privado.texto_opcional(p_datos ->> 'tipo_sangre', 'el tipo de sangre', 5), privado.texto_opcional(p_datos ->> 'alergias', 'las alergias', 500),
    privado.texto_opcional(p_datos ->> 'condiciones', 'las condiciones', 500), privado.texto_opcional(p_datos ->> 'medicamentos', 'los medicamentos', 500),
    privado.texto_opcional(p_datos ->> 'seguro', 'el seguro', 200), privado.texto_opcional(p_datos ->> 'poliza', 'la póliza', 80),
    privado.texto_opcional(p_datos ->> 'hospital', 'el hospital', 160), p_actor)
  on conflict (alumno_id) do update set tipo_sangre = excluded.tipo_sangre, alergias = excluded.alergias, condiciones = excluded.condiciones,
    medicamentos = excluded.medicamentos, seguro = excluded.seguro, poliza = excluded.poliza, hospital = excluded.hospital, actualizado_por = p_actor, actualizado_en = now();
  -- El registro dice que cambió, nunca el contenido médico.
  perform privado.registrar('alumno', p_alumno, p_alumno, 'actualizar_datos', '{}', p_actor);
end;
$$;

-- La fecha de ingreso la lleva la administración: la cuenta no la cambia.
create or replace function public.familia_guardar_datos_alumno(p_alumno uuid, p_datos jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_alumno not in (select privado.alumnos_vigentes_del_usuario()) then
    raise exception 'Ese alumno no está en tu cuenta.' using errcode = '42501';
  end if;
  perform privado.guardar_datos_alumno(p_alumno,
    p_datos || jsonb_build_object('fecha_ingreso', (select d.fecha_ingreso from public.alumno_datos d where d.alumno_id = p_alumno)), (select auth.uid()));
end;
$$;

-- «Ninguna» es una respuesta, no una alerta.
create function privado.hay_indicacion(p_texto text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(lower(trim(both ' .' from p_texto)) not in ('', 'no', 'ninguna', 'ninguno', 'nada', 'n/a', 'na'), false)
$$;
revoke all on function privado.hay_indicacion(text) from public, anon, authenticated, service_role;

create or replace function public.entrenador_alumnos()
returns table (id uuid, nombre text, matricula text, categoria text, estado text, tiene_foto boolean, emergencia_nombre text, emergencia_telefono text, emergencia_parentesco text, tiene_alertas boolean)
language sql stable security definer set search_path = '' as $$
  -- Lo que un entrenador necesita en la montaña: a quién llamar y si hay indicaciones médicas, sin el expediente.
  select a.id, a.nombres || ' ' || a.apellidos, a.matricula, c.nombre, a.estado,
    exists (select 1 from public.fotos_perfil f where f.alumno_id = a.id and f.estado = 'vigente'),
    d.emergencia_nombre, d.emergencia_telefono, d.emergencia_parentesco,
    exists (select 1 from public.alumno_medico m where m.alumno_id = a.id
      and (privado.hay_indicacion(m.alergias) or privado.hay_indicacion(m.condiciones) or privado.hay_indicacion(m.medicamentos)))
  from public.alumnos a join public.categorias c on c.id = a.categoria_id
  left join public.alumno_datos d on d.alumno_id = a.id
  where a.archivado_en is null and a.estado <> 'baja' and a.categoria_id in (select privado.categorias_del_entrenador())
  order by c.orden, a.nombres, a.apellidos
$$;
