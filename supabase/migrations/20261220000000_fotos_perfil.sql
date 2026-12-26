-- T019: foto privada de perfil del alumno.
--
-- La familia con vínculo vigente carga, sustituye y retira la foto desde
-- Documentos. La administración la ve en su ficha y puede retirarla con motivo.
-- Cada carga es una versión con su propio identificador: la URL de la imagen
-- lleva ese identificador y deja de servir en cuanto la versión se sustituye o
-- se retira. Las versiones no se borran; el objeto de Storage sí, desde el
-- servidor, después de confirmar el cambio en la base.
--
-- La imagen llega ya normalizada por el servidor: JPEG de hasta 480 × 640 px,
-- recortada en 3:4 y sin metadatos.

create table public.fotos_perfil (
  id uuid primary key default gen_random_uuid(),
  alumno_id uuid not null references public.alumnos (id),
  ruta text not null unique,
  ancho integer not null check (ancho between 1 and 480),
  alto integer not null check (alto between 1 and 640),
  tamano_bytes bigint not null check (tamano_bytes between 1 and 1048576),
  subida_por uuid not null references auth.users (id),
  subida_en timestamptz not null default now(),
  estado text not null default 'vigente' check (estado in ('vigente', 'sustituida', 'retirada')),
  cerrada_en timestamptz,
  cerrada_por uuid references auth.users (id),
  motivo text check (motivo is null or length(motivo) between 1 and 300),
  check ((estado = 'vigente') = (cerrada_en is null)),
  check ((cerrada_en is null) = (cerrada_por is null)),
  check (motivo is null or estado = 'retirada')
);

-- Una sola foto vigente por alumno.
create unique index fotos_perfil_vigente_idx on public.fotos_perfil (alumno_id) where estado = 'vigente';
create index fotos_perfil_alumno_idx on public.fotos_perfil (alumno_id, subida_en desc);

alter table public.fotos_perfil enable row level security;
revoke all on public.fotos_perfil from anon, authenticated;
grant select on public.fotos_perfil to authenticated;

-- La familia solo ve la versión vigente de sus alumnos con vínculo vigente.
-- Una versión sustituida o retirada no existe para ella.
create policy "familia ve la foto vigente de sus alumnos" on public.fotos_perfil for select to authenticated
  using (estado = 'vigente' and alumno_id in (select privado.alumnos_vigentes_del_usuario()));
create policy "administración lee fotos" on public.fotos_perfil for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Storage privado ───────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-perfil', 'fotos-perfil', false, 1048576, array['image/jpeg']);

-- Igual que los documentos: sin acceso directo al bucket con la API.
create policy "fotos solo a través del servidor"
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'fotos-perfil')
  with check (bucket_id <> 'fotos-perfil');

-- Ruta de una foto: <alumno>/<identificador>.jpg. Devuelve el alumno o null.
create function privado.alumno_de_ruta_foto(p_nombre text)
returns uuid
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_nombre ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then
    return split_part(p_nombre, '/', 1)::uuid;
  end if;
  return null;
end;
$$;

revoke all on function privado.alumno_de_ruta_foto(text) from public, anon, authenticated;

-- ─── Funciones ─────────────────────────────────────────────────────────────

create function public.familia_puede_cambiar_foto(p_alumno uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (select 1 from privado.alumnos_vigentes_del_usuario() a where a = p_alumno)
$$;

revoke all on function public.familia_puede_cambiar_foto(uuid) from public, anon;
grant execute on function public.familia_puede_cambiar_foto(uuid) to authenticated;

-- Registra un objeto ya subido como foto vigente. La anterior, si existe, pasa
-- a sustituida en la misma transacción. El bloqueo del alumno ordena dos cargas
-- simultáneas: gana la última y la otra queda sustituida. Devuelve la versión
-- nueva y la ruta del objeto que el servidor debe eliminar.
create function public.familia_registrar_foto(p_usuario uuid, p_alumno uuid, p_ruta text, p_ancho integer, p_alto integer)
returns table (id uuid, ruta_anterior text)
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function public.familia_registrar_foto(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.familia_registrar_foto(uuid, uuid, text, integer, integer) to service_role;

-- Retiro común: cierra la versión vigente y devuelve su ruta para eliminar el
-- objeto. Sin foto vigente no hace nada y devuelve null.
create function privado.retirar_foto(p_alumno uuid, p_actor uuid, p_motivo text, p_por text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function privado.retirar_foto(uuid, uuid, text, text) from public, anon, authenticated;

create function public.familia_retirar_foto(p_alumno uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function public.familia_retirar_foto(uuid) from public, anon;
grant execute on function public.familia_retirar_foto(uuid) to authenticated;

create function public.admin_retirar_foto(p_alumno uuid, p_motivo text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo del retiro', 300);
begin
  perform 1 from public.alumnos a where a.id = p_alumno for update;
  if not found then
    raise exception 'No existe ese alumno.' using errcode = 'P0001';
  end if;
  return privado.retirar_foto(p_alumno, v_actor, v_motivo, 'administración');
end;
$$;

revoke all on function public.admin_retirar_foto(uuid, text) from public, anon;
grant execute on function public.admin_retirar_foto(uuid, text) to authenticated;
