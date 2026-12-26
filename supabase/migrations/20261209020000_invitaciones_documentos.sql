-- T004: invitaciones de representantes y documentos privados de alumnos.
--
-- Invitaciones: la administración invita a un correo a una familia. La base
-- guarda solo el hash del enlace; el enlace se muestra una vez. Aceptarlo crea
-- la cuenta con su contraseña y la membresía en la familia, una sola vez y
-- antes de su caducidad. El registro abierto de Auth sigue desactivado.
--
-- Documentos: un documento por alumno y tipo, con versiones. La familia con
-- vínculo vigente sube y sustituye; la administración aprueba o pide una
-- corrección. Las versiones no se borran. Los archivos viven en un bucket
-- privado: la aplicación sirve los archivos después de comprobar la sesión y
-- la relación vigente representante → familia → alumno mediante RLS.

-- Alumnos que la sesión actual puede ver como familia: membresía vigente,
-- familia activa, vínculo familia-alumno vigente y alumno sin archivar.
create function privado.alumnos_vigentes_del_usuario(p_usuario uuid)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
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

revoke all on function privado.alumnos_vigentes_del_usuario(uuid) from public, anon, authenticated;

create function privado.alumnos_vigentes_del_usuario()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$ select privado.alumnos_vigentes_del_usuario(auth.uid()) $$;

revoke all on function privado.alumnos_vigentes_del_usuario() from public, anon;
grant execute on function privado.alumnos_vigentes_del_usuario() to authenticated;

-- La administración consulta las membresías para mostrar representantes.
create policy "administración lee membresías" on public.familia_miembros for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Invitaciones ──────────────────────────────────────────────────────────

create table public.invitaciones (
  id uuid primary key default gen_random_uuid(),
  familia_id uuid not null references public.familias (id),
  email text not null check (email = lower(email) and length(email) between 3 and 254),
  token_hash text not null unique,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  caduca_en timestamptz not null,
  usada_en timestamptz,
  usada_por uuid references auth.users (id),
  cancelada_en timestamptz,
  check (caduca_en > creado_en),
  check ((usada_en is null) = (usada_por is null)),
  check (usada_en is null or cancelada_en is null)
);

create index invitaciones_familia_idx on public.invitaciones (familia_id, creado_en desc);

alter table public.invitaciones enable row level security;
revoke all on public.invitaciones from anon, authenticated;
-- El hash del enlace no se expone ni a la administración.
grant select (id, familia_id, email, creado_por, creado_en, caduca_en, usada_en, usada_por, cancelada_en)
  on public.invitaciones to authenticated;

create policy "administración lee invitaciones" on public.invitaciones for select to authenticated
  using ((select privado.es_administrador()));

-- Plazo de una invitación nueva. Propuesta del piloto, pendiente de confirmar.
create function privado.dias_validez_invitacion()
returns integer
language sql immutable
set search_path = ''
as $$ select 7 $$;

create function privado.hash_token(p_token text)
returns text
language sql immutable
set search_path = ''
as $$ select encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex') $$;

create function privado.estado_invitacion(i public.invitaciones)
returns text
language sql stable
set search_path = ''
as $$
  select case
    when i.cancelada_en is not null then 'cancelada'
    when i.usada_en is not null then 'usada'
    when i.caduca_en <= now() then 'caducada'
    else 'vigente'
  end
$$;

create function privado.email_normalizado(p_email text)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  limpio text := lower(trim(coalesce(p_email, '')));
begin
  if limpio !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(limpio) > 254 then
    raise exception 'Escribe una dirección de correo completa.' using errcode = 'P0001';
  end if;
  return limpio;
end;
$$;

revoke all on function privado.dias_validez_invitacion(), privado.hash_token(text),
  privado.estado_invitacion(public.invitaciones), privado.email_normalizado(text)
  from public, anon, authenticated;

-- Crea una invitación y devuelve el enlace secreto, que no se vuelve a mostrar.
-- Reenviar cancela la invitación pendiente del mismo correo en la familia.
create function public.admin_invitar_representante(p_familia uuid, p_email text)
returns table (invitacion_id uuid, token text, caduca_en timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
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

create function public.admin_cancelar_invitacion(p_invitacion uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_inv public.invitaciones;
begin
  select * into v_inv from public.invitaciones where id = p_invitacion for update;
  if not found or privado.estado_invitacion(v_inv) <> 'vigente' then
    raise exception 'La invitación no existe o ya no está vigente.' using errcode = 'P0001';
  end if;
  update public.invitaciones set cancelada_en = now() where id = p_invitacion;
  perform privado.registrar('invitacion', p_invitacion, null, 'cancelar_invitacion',
    jsonb_build_object('familia_id', v_inv.familia_id, 'email', v_inv.email), v_actor);
end;
$$;

-- Representantes de una familia con su correo, que vive en Auth.
create function public.admin_representantes_familia(p_familia uuid)
returns table (user_id uuid, email text, vigente_desde timestamptz, revocado_en timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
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

-- Lectura pública de una invitación por su enlace. Solo describe la familia y
-- el correo si sigue vigente; si no, devuelve el motivo para pedir otra.
create function public.consultar_invitacion(p_token text)
returns table (estado text, familia text, email text, caduca_en timestamptz)
language plpgsql stable
security definer
set search_path = ''
as $$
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
  return query select 'vigente'::text, v_familia.nombre, v_inv.email, v_inv.caduca_en;
end;
$$;

-- Acepta la invitación: crea la cuenta de Auth con la contraseña elegida y la
-- membresía vigente en la familia. El bloqueo de la fila garantiza un solo uso.
-- Devuelve el correo para que el servidor abra la sesión.
create function public.aceptar_invitacion(p_token text, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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
    raise exception 'Esta invitación ya no es válida. Pide a la administración del club que te envíe otra.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia and archivado_en is null for share;
  if not found then
    raise exception 'Esta invitación ya no es válida. Pide a la administración del club que te envíe otra.' using errcode = 'P0001';
  end if;
  select * into v_inv from public.invitaciones where token_hash = v_hash for update;
  if not found or privado.estado_invitacion(v_inv) <> 'vigente' then
    raise exception 'Esta invitación ya no es válida. Pide a la administración del club que te envíe otra.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_inv.email) then
    raise exception 'Ese correo ya tiene una cuenta. Entra desde el acceso de familias o pide ayuda a la administración.' using errcode = 'P0001';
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

  insert into public.familia_miembros (familia_id, user_id) values (v_inv.familia_id, v_user);
  update public.invitaciones set usada_en = now(), usada_por = v_user where id = v_inv.id;
  perform privado.registrar('invitacion', v_inv.id, null, 'aceptar_invitacion',
    jsonb_build_object('familia_id', v_inv.familia_id, 'email', v_inv.email), v_user);
  return v_inv.email;
end;
$$;

revoke all on function
  public.admin_invitar_representante(uuid, text),
  public.admin_cancelar_invitacion(uuid),
  public.admin_representantes_familia(uuid),
  public.consultar_invitacion(text),
  public.aceptar_invitacion(text, text)
from public, anon, authenticated;

grant execute on function
  public.admin_invitar_representante(uuid, text),
  public.admin_cancelar_invitacion(uuid),
  public.admin_representantes_familia(uuid)
to authenticated;

-- Quien recibe el enlace todavía no tiene sesión.
grant execute on function public.consultar_invitacion(text), public.aceptar_invitacion(text, text) to anon, authenticated;

-- ─── Documentos ────────────────────────────────────────────────────────────

-- Tipos de documento. Valores iniciales de ejemplo, editables; el club no ha
-- confirmado la lista definitiva.
create table public.tipos_documento (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  orden integer not null default 0,
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create unique index tipos_documento_nombre_idx on public.tipos_documento (lower(nombre));

insert into public.tipos_documento (nombre, orden) values
  ('Documento de identidad', 10),
  ('Certificado médico', 20),
  ('Autorización de uso de imagen', 30);

-- Un documento por alumno y tipo. Sus versiones forman el historial.
create table public.documentos (
  id uuid primary key default gen_random_uuid(),
  alumno_id uuid not null references public.alumnos (id),
  tipo_id uuid not null references public.tipos_documento (id),
  creado_en timestamptz not null default now(),
  unique (alumno_id, tipo_id)
);

create table public.documento_versiones (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.documentos (id),
  numero integer not null check (numero > 0),
  ruta text not null unique,
  nombre_original text not null check (length(nombre_original) between 1 and 120),
  tipo_mime text not null check (tipo_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  tamano_bytes bigint not null check (tamano_bytes between 1 and 4194304),
  subido_por uuid not null references auth.users (id),
  subido_en timestamptz not null default now(),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'observada', 'sustituida')),
  observacion text check (observacion is null or length(observacion) between 1 and 500),
  revisado_por uuid references auth.users (id),
  revisado_en timestamptz,
  sustituida_en timestamptz,
  unique (documento_id, numero),
  check ((estado = 'observada') = (observacion is not null) or estado = 'sustituida'),
  check ((revisado_en is null) = (revisado_por is null))
);

-- Solo una versión vigente (no sustituida) por documento.
create unique index documento_versiones_vigente_idx on public.documento_versiones (documento_id) where estado <> 'sustituida';
create index documento_versiones_estado_idx on public.documento_versiones (estado, subido_en) where estado <> 'sustituida';

alter table public.tipos_documento enable row level security;
alter table public.documentos enable row level security;
alter table public.documento_versiones enable row level security;

revoke all on public.tipos_documento, public.documentos, public.documento_versiones from anon, authenticated;
grant select on public.tipos_documento, public.documentos, public.documento_versiones to authenticated;

create policy "cuentas leen tipos de documento" on public.tipos_documento for select to authenticated
  using (true);

create policy "familia ve documentos de sus alumnos" on public.documentos for select to authenticated
  using (alumno_id in (select privado.alumnos_vigentes_del_usuario()));
create policy "administración lee documentos" on public.documentos for select to authenticated
  using ((select privado.es_administrador()));

create policy "familia ve versiones de sus documentos" on public.documento_versiones for select to authenticated
  using (documento_id in (
    select d.id from public.documentos d where d.alumno_id in (select privado.alumnos_vigentes_del_usuario())
  ));
create policy "administración lee versiones" on public.documento_versiones for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Storage privado ───────────────────────────────────────────────────────

-- Límite de 4 MiB: cabe en una petición de la aplicación alojada.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos-familias', 'documentos-familias', false, 4194304,
  array['application/pdf', 'image/jpeg', 'image/png']);

-- Ruta de un archivo: <alumno>/<identificador>.<extensión>. Devuelve el alumno
-- o null si la ruta no tiene esa forma exacta.
create function privado.alumno_de_ruta(p_nombre text)
returns uuid
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_nombre ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$' then
    return split_part(p_nombre, '/', 1)::uuid;
  end if;
  return null;
end;
$$;

revoke all on function privado.alumno_de_ruta(text) from public, anon, authenticated;

-- Sin acceso directo al bucket: una lectura por Storage permitiría firmar
-- enlaces utilizables sin sesión. La aplicación accede solo tras aplicar RLS.
-- La restricción también protege este bucket si existen otras políticas de Storage.
create policy "documentos solo a través del servidor"
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'documentos-familias')
  with check (bucket_id <> 'documentos-familias');
create function public.familia_puede_subir_documento(p_alumno uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (select 1 from privado.alumnos_vigentes_del_usuario() a where a = p_alumno)
$$;

revoke all on function public.familia_puede_subir_documento(uuid) from public, anon;
grant execute on function public.familia_puede_subir_documento(uuid) to authenticated;

-- ─── Funciones de documentos ───────────────────────────────────────────────

-- Registra un archivo ya subido como nueva versión. Si el documento existía,
-- la versión vigente debe estar pendiente u observada y pasa a sustituida.
create function public.familia_registrar_documento(p_usuario uuid, p_alumno uuid, p_tipo uuid, p_ruta text, p_nombre text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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

-- Aprueba o pide corrección de la versión vigente pendiente.
create function public.admin_revisar_documento(p_version uuid, p_aprobar boolean, p_observacion text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

revoke all on function public.familia_registrar_documento(uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.familia_registrar_documento(uuid, uuid, uuid, text, text) to service_role;

revoke all on function public.admin_revisar_documento(uuid, boolean, text) from public, anon;
grant execute on function public.admin_revisar_documento(uuid, boolean, text) to authenticated;
