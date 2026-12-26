-- T026: galería privada con audiencia explícita.
--
-- La administración prepara un álbum (título, fecha, descripción, fotos,
-- portada y audiencia), revisa la vista previa y lo publica. Publicar guarda
-- una publicación con el contenido aprobado y la lista de familias de ese
-- momento. Los cambios posteriores quedan pendientes hasta volver a publicar.
--
-- Una familia ve un álbum publicado mientras se cumplan a la vez:
--   1. su cuenta figura en la audiencia guardada al publicar;
--   2. el representante tiene membresía vigente y la familia no está archivada;
--   3. para academia y grupo, al menos uno de los alumnos que la incluyeron
--      sigue vinculado a la familia, sin archivar, con matrícula abierta y, si
--      es un grupo, asignado hoy a ese grupo.
-- Quien entra después de publicar no ve el álbum hasta que se vuelve a
-- publicar con la vista previa. Una baja, una revocación o un cambio de grupo
-- quitan el acceso en el momento.
--
-- Las tablas no se leen con la API desde una cuenta familiar: las familias
-- consultan con funciones que aplican esas reglas. Las imágenes viven en un
-- bucket privado y el servidor las sirve tras preguntar a la base si quien las
-- pide puede verlas. No hay descarga ni reconocimiento facial.

-- ─── Tablas ────────────────────────────────────────────────────────────────

create table public.albumes (
  -- Lo genera el formulario: un doble envío del alta no crea dos álbumes.
  id uuid primary key,
  titulo text not null check (length(titulo) between 1 and 120),
  fecha_evento date not null,
  descripcion text check (descripcion is null or length(descripcion) between 1 and 1000),
  portada_id uuid,
  -- academia: familias con algún alumno matriculado; grupo: las de sus alumnos
  -- asignados hoy; familias: las elegidas en album_familias.
  audiencia text check (audiencia in ('academia', 'grupo', 'familias')),
  audiencia_grupo_id uuid references public.grupos (id),
  estado text not null default 'borrador' check (estado in ('borrador', 'publicado', 'retirado')),
  publicacion_id uuid,
  archivado_en timestamptz,
  version integer not null default 1,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id),
  actualizado_en timestamptz,
  check ((audiencia = 'grupo') = (audiencia_grupo_id is not null)),
  check ((estado = 'publicado') = (publicacion_id is not null)),
  check (archivado_en is null or estado <> 'publicado')
);

create index albumes_lista_idx on public.albumes (fecha_evento desc, id desc);

-- Familias elegidas a mano para un borrador con audiencia «familias».
create table public.album_familias (
  album_id uuid not null references public.albumes (id),
  familia_id uuid not null references public.familias (id),
  primary key (album_id, familia_id)
);

create table public.galeria_fotos (
  id uuid primary key,
  album_id uuid not null references public.albumes (id),
  orden bigint generated always as identity,
  ruta text not null unique,
  ruta_miniatura text not null unique,
  ancho integer not null check (ancho between 1 and 2048),
  alto integer not null check (alto between 1 and 2048),
  tamano_bytes bigint not null check (tamano_bytes between 1 and 5242880),
  nombre_original text check (nombre_original is null or length(nombre_original) between 1 and 200),
  -- Entra en la publicación vigente. Una foto añadida después espera a la
  -- siguiente publicación.
  publicada boolean not null default false,
  estado text not null default 'activa' check (estado in ('activa', 'retirada')),
  subida_por uuid not null references auth.users (id),
  subida_en timestamptz not null default now(),
  retirada_por uuid references auth.users (id),
  retirada_en timestamptz,
  motivo text check (motivo is null or length(motivo) between 1 and 300),
  check ((estado = 'retirada') = (retirada_en is not null)),
  check ((retirada_en is null) = (retirada_por is null)),
  check ((estado = 'retirada') = (motivo is not null))
);

create index galeria_fotos_album_idx on public.galeria_fotos (album_id, orden);

alter table public.albumes add constraint albumes_portada_fk foreign key (portada_id) references public.galeria_fotos (id);

-- Cada publicación o retiro queda con su contenido y su autor. La publicación
-- vigente es la que la familia ve: título, fecha, descripción y portada
-- aprobados en la vista previa.
create table public.album_publicaciones (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.albumes (id),
  accion text not null check (accion in ('publicar', 'retirar')),
  -- Versión del álbum que deja esta publicación o este retiro.
  album_version integer not null,
  titulo text,
  fecha_evento date,
  descripcion text,
  portada_id uuid references public.galeria_fotos (id),
  audiencia text check (audiencia in ('academia', 'grupo', 'familias')),
  audiencia_grupo_id uuid references public.grupos (id),
  audiencia_nombre text,
  familias integer,
  fotos integer,
  -- Quien publica confirma por separado la revisión del contenido y que las
  -- fotos cuentan con la autorización de uso de imagen que el club exija.
  autorizacion_confirmada boolean,
  motivo text check (motivo is null or length(motivo) between 1 and 300),
  actor uuid not null references auth.users (id),
  creada_en timestamptz not null default now(),
  check ((accion = 'publicar') = (titulo is not null and fecha_evento is not null and audiencia is not null
    and familias is not null and fotos is not null and autorizacion_confirmada is true)),
  check ((accion = 'retirar') = (motivo is not null))
);

create index album_publicaciones_album_idx on public.album_publicaciones (album_id, creada_en desc);

alter table public.albumes add constraint albumes_publicacion_fk foreign key (publicacion_id) references public.album_publicaciones (id);

-- Audiencia guardada al publicar: una fila por familia con los alumnos que la incluyeron.
create table public.album_destinatarios (
  publicacion_id uuid not null references public.album_publicaciones (id),
  familia_id uuid not null references public.familias (id),
  alumnos uuid[] not null default '{}',
  primary key (publicacion_id, familia_id)
);

create index album_destinatarios_familia_idx on public.album_destinatarios (familia_id, publicacion_id);

-- Solo la administración lee las tablas con la API. Nadie escribe directamente.
alter table public.albumes enable row level security;
alter table public.album_familias enable row level security;
alter table public.galeria_fotos enable row level security;
alter table public.album_publicaciones enable row level security;
alter table public.album_destinatarios enable row level security;

revoke all on public.albumes, public.album_familias, public.galeria_fotos, public.album_publicaciones,
  public.album_destinatarios from anon, authenticated;
grant select on public.albumes, public.album_familias, public.galeria_fotos, public.album_publicaciones,
  public.album_destinatarios to authenticated;

create policy "administración lee álbumes" on public.albumes for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee familias de álbumes" on public.album_familias for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee fotos de galería" on public.galeria_fotos for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee publicaciones de álbumes" on public.album_publicaciones for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee destinatarios de álbumes" on public.album_destinatarios for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Storage privado ───────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('galeria', 'galeria', false, 5242880, array['image/jpeg']);

create policy "galería solo a través del servidor"
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'galeria')
  with check (bucket_id <> 'galeria');

-- ─── Audiencia ─────────────────────────────────────────────────────────────

-- ¿Sigue la familia dentro de la audiencia aprobada? Exige que uno de los
-- alumnos que la incluyeron siga vinculado, matriculado y, para un grupo,
-- asignado a ese grupo. Para familias elegidas basta la familia activa.
create function privado.destinatario_vigente(p_audiencia text, p_grupo uuid, p_familia uuid, p_alumnos uuid[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.familias f where f.id = p_familia and f.archivado_en is null)
    and (p_audiencia = 'familias' or exists (
      select 1
      from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      join public.matriculas m on m.alumno_id = a.id and m.fecha_baja is null
      where fa.familia_id = p_familia
        and fa.alumno_id = any (p_alumnos)
        and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
        and (p_audiencia = 'academia' or exists (
          select 1 from public.asignaciones_grupo ag
          where ag.matricula_id = m.id and ag.grupo_id = p_grupo
            and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
        ))
    ))
$$;

-- Familias que recibiría el álbum si se publica ahora.
create function privado.familias_de_album(p_album uuid)
returns table (familia_id uuid, alumnos uuid[])
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_album public.albumes;
begin
  select * into v_album from public.albumes a where a.id = p_album;
  if v_album.audiencia in ('academia', 'grupo') then
    return query
    select x.familia_id, x.alumnos
    from privado.familias_de_audiencia(v_album.audiencia, v_album.audiencia_grupo_id) x;
  elsif v_album.audiencia = 'familias' then
    return query
    select f.id, coalesce(
      (select array_agg(a.id order by a.nombres, a.apellidos, a.id)
        from public.familia_alumnos fa join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
        where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)),
      '{}')
    from public.album_familias af join public.familias f on f.id = af.familia_id and f.archivado_en is null
    where af.album_id = p_album;
  end if;
end;
$$;

create function privado.nombre_audiencia_album(p_audiencia text, p_grupo uuid, p_familias integer)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_nombre text;
begin
  if p_audiencia = 'academia' then
    return 'Toda la academia';
  elsif p_audiencia = 'grupo' then
    select nombre into v_nombre from public.grupos where id = p_grupo;
    return 'Grupo ' || v_nombre;
  elsif p_audiencia = 'familias' then
    return case when p_familias = 1 then '1 familia elegida' else p_familias || ' familias elegidas' end;
  end if;
  return null;
end;
$$;

-- Álbumes publicados que el usuario puede ver hoy, con la publicación vigente.
create function privado.albumes_visibles_de(p_usuario uuid)
returns table (album_id uuid, publicacion_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select a.id, a.publicacion_id
  from public.albumes a
  join public.album_publicaciones p on p.id = a.publicacion_id
  where a.estado = 'publicado'
    and exists (
      select 1 from public.album_destinatarios d
      where d.publicacion_id = a.publicacion_id
        and d.familia_id in (select privado.familias_vigentes_de(p_usuario))
        and privado.destinatario_vigente(p.audiencia, p.audiencia_grupo_id, d.familia_id, d.alumnos)
    )
$$;

revoke all on function privado.destinatario_vigente(text, uuid, uuid, uuid[]), privado.familias_de_album(uuid),
  privado.nombre_audiencia_album(text, uuid, integer), privado.albumes_visibles_de(uuid)
  from public, anon, authenticated;

-- ─── Utilidades ────────────────────────────────────────────────────────────

-- Bloquea el álbum y exige que exista. Si `p_version` no es null, debe coincidir.
create function privado.album_para_cambio(p_album uuid, p_version integer)
returns public.albumes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.albumes;
begin
  select * into v from public.albumes where id = p_album for update;
  if not found then
    raise exception 'No existe ese álbum.' using errcode = 'P0001';
  end if;
  if v.archivado_en is not null then
    raise exception 'El álbum está archivado. Restáuralo antes de modificarlo.' using errcode = 'P0001';
  end if;
  if p_version is not null and v.version <> p_version then
    raise exception 'El álbum cambió mientras lo editabas. Recarga la página y revisa los cambios.' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

create function privado.descripcion_album(p_descripcion text)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v text := btrim(regexp_replace(replace(coalesce(p_descripcion, ''), E'\r\n', E'\n'), '[ \t]+(\n|$)', '\1', 'g'), E' \t\n');
begin
  if v = '' then
    return null;
  end if;
  if length(v) > 1000 then
    raise exception 'Usa como máximo 1000 caracteres en la descripción.' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

revoke all on function privado.album_para_cambio(uuid, integer), privado.descripcion_album(text)
  from public, anon, authenticated;

-- ─── Administración: borrador ──────────────────────────────────────────────

-- Crea (`p_version` = 0) o corrige los datos del álbum. Un reintento con los
-- mismos datos devuelve la versión actual. Devuelve la versión resultante.
create function public.admin_guardar_album(p_album uuid, p_version integer, p_titulo text, p_fecha date, p_descripcion text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_titulo text := privado.texto_requerido(p_titulo, 'el título', 120);
  v_descripcion text := privado.descripcion_album(p_descripcion);
  v_actual public.albumes;
begin
  perform privado.exigir_clave(p_album);
  if p_fecha is null then
    raise exception 'Elige la fecha del evento.' using errcode = 'P0001';
  end if;
  if p_version is null or p_version < 0 then
    raise exception 'Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  select * into v_actual from public.albumes where id = p_album for update;
  if v_actual.id is not null
    and (v_actual.titulo, v_actual.fecha_evento, v_actual.descripcion) is not distinct from (v_titulo, p_fecha, v_descripcion)
    and v_actual.version in (p_version, p_version + 1) then
    return v_actual.version;
  end if;
  if v_actual.id is null then
    if p_version <> 0 then
      raise exception 'No existe ese álbum.' using errcode = 'P0001';
    end if;
    insert into public.albumes (id, titulo, fecha_evento, descripcion, creado_por)
    values (p_album, v_titulo, p_fecha, v_descripcion, v_actor);
    perform privado.registrar('album', p_album, null, 'crear_album', jsonb_build_object('titulo', v_titulo, 'fecha', p_fecha), v_actor);
    return 1;
  end if;
  perform privado.album_para_cambio(p_album, p_version);
  update public.albumes set titulo = v_titulo, fecha_evento = p_fecha, descripcion = v_descripcion,
    version = version + 1, actualizado_por = v_actor, actualizado_en = now()
  where id = p_album;
  perform privado.registrar('album', p_album, null, 'editar_album',
    jsonb_build_object('titulo', v_titulo, 'fecha', p_fecha, 'antes', jsonb_build_object('titulo', v_actual.titulo, 'fecha', v_actual.fecha_evento)), v_actor);
  return v_actual.version + 1;
end;
$$;

-- Elige la audiencia: toda la academia, un grupo activo o familias concretas.
create function public.admin_guardar_audiencia_album(p_album uuid, p_version integer, p_audiencia text, p_grupo uuid, p_familias uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_actual public.albumes;
  v_grupo uuid := case when p_audiencia = 'grupo' then p_grupo end;
  v_familias uuid[] := case when p_audiencia = 'familias' then array(select distinct unnest(coalesce(p_familias, '{}')) order by 1) else '{}' end;
  v_previas uuid[];
begin
  if p_version is null then
    raise exception 'Revisa la versión del álbum.' using errcode = 'P0001';
  end if;
  if p_audiencia is null or p_audiencia not in ('academia', 'grupo', 'familias') then
    raise exception 'Elige quién puede ver el álbum.' using errcode = 'P0001';
  end if;
  if p_audiencia = 'grupo' and not exists (select 1 from public.grupos g where g.id = v_grupo and g.archivado_en is null) then
    raise exception 'Elige un grupo activo.' using errcode = 'P0001';
  end if;
  if p_audiencia = 'familias' then
    if cardinality(v_familias) = 0 then
      raise exception 'Elige al menos una familia.' using errcode = 'P0001';
    end if;
    if cardinality(v_familias) > 200 then
      raise exception 'Elige como máximo 200 familias. Para más, usa un grupo o toda la academia.' using errcode = 'P0001';
    end if;
    if exists (select 1 from unnest(v_familias) x (id)
      where not exists (select 1 from public.familias f where f.id = x.id and f.archivado_en is null)) then
      raise exception 'Elige familias activas.' using errcode = 'P0001';
    end if;
  end if;

  select * into v_actual from public.albumes where id = p_album for update;
  if found then
    select coalesce(array_agg(af.familia_id order by af.familia_id), '{}') into v_previas
    from public.album_familias af where af.album_id = p_album;
    if (v_actual.audiencia, v_actual.audiencia_grupo_id) is not distinct from (p_audiencia, v_grupo)
      and v_previas = v_familias and v_actual.version in (p_version, p_version + 1) then
      return v_actual.version;
    end if;
  end if;
  perform privado.album_para_cambio(p_album, p_version);

  delete from public.album_familias where album_id = p_album;
  insert into public.album_familias (album_id, familia_id) select p_album, x from unnest(v_familias) x;
  update public.albumes set audiencia = p_audiencia, audiencia_grupo_id = v_grupo,
    version = version + 1, actualizado_por = v_actor, actualizado_en = now()
  where id = p_album;
  perform privado.registrar('album', p_album, null, 'elegir_audiencia',
    jsonb_build_object('audiencia', p_audiencia, 'grupo', v_grupo, 'familias', cardinality(v_familias)), v_actor);
  return v_actual.version + 1;
end;
$$;

-- Registra una foto ya procesada y guardada por el servidor (imagen grande y
-- miniatura). Comprueba que ambos objetos existen en el bucket con su tipo. El
-- mismo identificador repetido con las mismas rutas no crea otra foto.
create function public.admin_registrar_foto_album(
  p_album uuid, p_foto uuid, p_ruta text, p_ruta_miniatura text, p_ancho integer, p_alto integer, p_nombre text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_tamano bigint;
  v_previa public.galeria_fotos;
  v_prefijo text := p_album::text || '/' || p_foto::text;
  v_nombre text := nullif(left(btrim(coalesce(p_nombre, '')), 200), '');
begin
  perform privado.exigir_clave(p_foto);
  select * into v_previa from public.galeria_fotos where id = p_foto;
  if found then
    if v_previa.album_id = p_album and v_previa.ruta = p_ruta then
      return p_foto;
    end if;
    raise exception 'Esta clave de operación ya se usó para otra operación. Recarga la página.' using errcode = 'P0001';
  end if;
  perform privado.album_para_cambio(p_album, null);
  if p_ruta is distinct from v_prefijo || '.jpg' or p_ruta_miniatura is distinct from v_prefijo || '-m.jpg' then
    raise exception 'La foto no corresponde a ese álbum.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.galeria_fotos f where f.album_id = p_album and f.estado = 'activa') >= 300 then
    raise exception 'El álbum ya tiene 300 fotos. Crea otro álbum para el resto.' using errcode = 'P0001';
  end if;
  select (o.metadata ->> 'size')::bigint into v_tamano
  from storage.objects o
  where o.bucket_id = 'galeria' and o.name = p_ruta and o.metadata ->> 'mimetype' = 'image/jpeg';
  if v_tamano is null or not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'galeria' and o.name = p_ruta_miniatura and o.metadata ->> 'mimetype' = 'image/jpeg') then
    raise exception 'No encontramos la foto subida. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;

  insert into public.galeria_fotos (id, album_id, ruta, ruta_miniatura, ancho, alto, tamano_bytes, nombre_original, subida_por)
  values (p_foto, p_album, p_ruta, p_ruta_miniatura, p_ancho, p_alto, v_tamano, v_nombre, v_actor);
  update public.albumes set portada_id = coalesce(portada_id, p_foto), version = version + 1,
    actualizado_por = v_actor, actualizado_en = now()
  where id = p_album;
  perform privado.registrar('album', p_album, null, 'subir_foto', jsonb_build_object('foto_id', p_foto, 'nombre', v_nombre), v_actor);
  return p_foto;
end;
$$;

create function public.admin_elegir_portada_album(p_album uuid, p_foto uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_album public.albumes := privado.album_para_cambio(p_album, null);
begin
  if not exists (select 1 from public.galeria_fotos f where f.id = p_foto and f.album_id = p_album and f.estado = 'activa') then
    raise exception 'Elige una foto activa de este álbum.' using errcode = 'P0001';
  end if;
  if v_album.portada_id = p_foto then
    return v_album.version;
  end if;
  update public.albumes set portada_id = p_foto, version = version + 1, actualizado_por = v_actor, actualizado_en = now()
  where id = p_album;
  perform privado.registrar('album', p_album, null, 'elegir_portada', jsonb_build_object('foto_id', p_foto), v_actor);
  return v_album.version + 1;
end;
$$;

-- Retira una foto con motivo. Deja de servirse en el momento, también en un
-- álbum publicado. Devuelve las rutas que el servidor debe eliminar, o null si
-- ya estaba retirada.
create function public.admin_retirar_foto_album(p_foto uuid, p_motivo text)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo del retiro', 300);
  v_foto public.galeria_fotos;
  v_album public.albumes;
  v_portada uuid;
begin
  select * into v_foto from public.galeria_fotos where id = p_foto;
  if not found then
    raise exception 'No existe esa foto.' using errcode = 'P0001';
  end if;
  -- Primero el álbum, luego la foto: el mismo orden que la carga y la publicación.
  select * into v_album from public.albumes where id = v_foto.album_id for update;
  select * into v_foto from public.galeria_fotos where id = p_foto for update;
  if v_foto.estado = 'retirada' then
    return null;
  end if;
  update public.galeria_fotos set estado = 'retirada', retirada_por = v_actor, retirada_en = now(), motivo = v_motivo
  where id = p_foto;
  if v_album.portada_id = p_foto then
    select f.id into v_portada from public.galeria_fotos f
    where f.album_id = v_album.id and f.estado = 'activa' order by f.orden limit 1;
  else
    v_portada := v_album.portada_id;
  end if;
  update public.albumes set portada_id = v_portada, version = version + 1, actualizado_por = v_actor, actualizado_en = now()
  where id = v_album.id;
  perform privado.registrar('album', v_album.id, null, 'retirar_foto',
    jsonb_build_object('foto_id', p_foto, 'motivo', v_motivo, 'estaba_publicada', v_foto.publicada), v_actor);
  return array[v_foto.ruta, v_foto.ruta_miniatura];
end;
$$;

-- Archiva un álbum sin publicar (borrador o retirado) o lo restaura.
create function public.admin_archivar_album(p_album uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v public.albumes;
begin
  select * into v from public.albumes where id = p_album for update;
  if not found then
    raise exception 'No existe ese álbum.' using errcode = 'P0001';
  end if;
  if (v.archivado_en is not null) = p_archivar then
    return;
  end if;
  if p_archivar and v.estado = 'publicado' then
    raise exception 'Retira el álbum antes de archivarlo.' using errcode = 'P0001';
  end if;
  update public.albumes set archivado_en = case when p_archivar then now() end, version = version + 1,
    actualizado_por = v_actor, actualizado_en = now()
  where id = p_album;
  perform privado.registrar('album', p_album, null, case when p_archivar then 'archivar_album' else 'restaurar_album' end, '{}', v_actor);
end;
$$;

-- ─── Administración: vista previa, publicación y retiro ────────────────────

-- Familias del álbum: si `p_vigentes`, las que lo reciben con la publicación
-- vigente (y si siguen teniendo acceso hoy); si no, las que lo recibirían al
-- publicar ahora.
create function public.admin_destinatarios_album(p_album uuid, p_vigentes boolean)
returns table (familia_id uuid, familia text, alumnos text, representantes integer, acceso_vigente boolean)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_album public.albumes;
  v_publicacion public.album_publicaciones;
begin
  perform privado.exigir_administrador();
  select * into v_album from public.albumes where id = p_album;
  if v_album.id is null then
    raise exception 'No existe ese álbum.' using errcode = 'P0001';
  end if;
  select * into v_publicacion from public.album_publicaciones where id = v_album.publicacion_id;
  return query
  with lista as (
    select d.familia_id, d.alumnos,
      privado.destinatario_vigente(v_publicacion.audiencia, v_publicacion.audiencia_grupo_id, d.familia_id, d.alumnos) as vigente
    from public.album_destinatarios d
    where p_vigentes and d.publicacion_id = v_album.publicacion_id
    union all
    select x.familia_id, x.alumnos, true from privado.familias_de_album(p_album) x where not p_vigentes
  )
  select l.familia_id, f.nombre,
    coalesce((select string_agg(a.nombres || ' ' || a.apellidos, ', ' order by u.n)
      from unnest(l.alumnos) with ordinality u (id, n) join public.alumnos a on a.id = u.id), ''),
    (select count(*)::integer from public.familia_miembros fm
      where fm.familia_id = l.familia_id and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)),
    l.vigente
  from lista l join public.familias f on f.id = l.familia_id
  order by f.nombre, l.familia_id;
end;
$$;

-- Publica el álbum o sus cambios. `p_version` es la versión revisada en la
-- vista previa y `p_destinatarios` las familias que mostró: si algo cambió
-- desde entonces, no se publica. Guarda una publicación con el contenido y la
-- audiencia, y marca las fotos activas como publicadas. Un reintento devuelve
-- el mismo número sin crear otra publicación.
create function public.admin_publicar_album(p_album uuid, p_version integer, p_destinatarios uuid[], p_autorizacion boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_album public.albumes;
  v_publicacion uuid;
  v_total integer;
  v_fotos integer;
  v_familias uuid[];
  v_destinatarios public.album_destinatarios[];
  v_confirmadas uuid[] := array(select distinct unnest(coalesce(p_destinatarios, '{}')) order by 1);
begin
  select * into v_album from public.albumes where id = p_album for update;
  if v_album.id is null then
    raise exception 'No existe ese álbum.' using errcode = 'P0001';
  end if;
  if p_version is null then
    raise exception 'Revisa la versión del álbum.' using errcode = 'P0001';
  end if;
  if v_album.estado = 'publicado' and v_album.version = p_version + 1
    and exists (select 1 from public.album_publicaciones p where p.id = v_album.publicacion_id and p.album_version = p_version + 1 and p.actor = v_actor) then
    select array_agg(d.familia_id order by d.familia_id) into v_familias
    from public.album_destinatarios d where d.publicacion_id = v_album.publicacion_id;
    if v_familias = v_confirmadas then
      return cardinality(v_familias);
    end if;
  end if;
  perform privado.album_para_cambio(p_album, p_version);
  if p_autorizacion is not true then
    raise exception 'Confirma que las fotos cuentan con la autorización de uso de imagen.' using errcode = 'P0001';
  end if;
  if v_album.audiencia is null then
    raise exception 'Elige quién puede ver el álbum.' using errcode = 'P0001';
  end if;
  if v_album.audiencia = 'grupo' and not exists (select 1 from public.grupos g where g.id = v_album.audiencia_grupo_id and g.archivado_en is null) then
    raise exception 'El grupo del álbum está archivado. Elige otra audiencia.' using errcode = 'P0001';
  end if;
  select count(*) into v_fotos from public.galeria_fotos f where f.album_id = p_album and f.estado = 'activa';
  if v_fotos = 0 then
    raise exception 'Añade al menos una foto antes de publicar.' using errcode = 'P0001';
  end if;

  -- Una sola lectura para validar y guardar, incluso si cambia el grupo durante la publicación.
  select array_agg(x.familia_id order by x.familia_id),
         array_agg(row(null, x.familia_id, x.alumnos)::public.album_destinatarios)
    into v_familias, v_destinatarios
    from privado.familias_de_album(p_album) x;
  v_total := coalesce(cardinality(v_familias), 0);
  if v_total = 0 then
    raise exception 'El álbum no llega a ninguna familia. Elige otra audiencia.' using errcode = 'P0001';
  end if;
  if v_familias <> v_confirmadas then
    raise exception 'Las familias cambiaron después de la vista previa (ahora son %). Revísalas antes de publicar.', v_total
      using errcode = 'P0001';
  end if;

  insert into public.album_publicaciones (album_id, accion, album_version, titulo, fecha_evento, descripcion, portada_id,
    audiencia, audiencia_grupo_id, audiencia_nombre, familias, fotos, autorizacion_confirmada, actor)
  values (p_album, 'publicar', v_album.version + 1, v_album.titulo, v_album.fecha_evento, v_album.descripcion, v_album.portada_id,
    v_album.audiencia, v_album.audiencia_grupo_id, privado.nombre_audiencia_album(v_album.audiencia, v_album.audiencia_grupo_id, v_total),
    v_total, v_fotos, true, v_actor)
  returning id into v_publicacion;
  insert into public.album_destinatarios (publicacion_id, familia_id, alumnos)
  select v_publicacion, x.familia_id, x.alumnos from unnest(v_destinatarios) x;

  update public.galeria_fotos set publicada = true where album_id = p_album and estado = 'activa' and not publicada;
  update public.albumes set estado = 'publicado', publicacion_id = v_publicacion, version = version + 1,
    actualizado_por = v_actor, actualizado_en = now()
  where id = p_album;
  perform privado.registrar('album', p_album, null,
    case when v_album.estado = 'publicado' then 'publicar_cambios' else 'publicar_album' end,
    jsonb_build_object('publicacion_id', v_publicacion, 'familias', v_total, 'fotos', v_fotos), v_actor);
  return v_total;
end;
$$;

-- Retira un álbum publicado: deja de verse en el momento. Se puede volver a
-- publicar con otra vista previa.
create function public.admin_retirar_album(p_album uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo del retiro', 300);
  v_album public.albumes;
  v_publicacion uuid;
begin
  select * into v_album from public.albumes where id = p_album for update;
  if v_album.id is null then
    raise exception 'No existe ese álbum.' using errcode = 'P0001';
  end if;
  if v_album.estado <> 'publicado' then
    return;
  end if;
  insert into public.album_publicaciones (album_id, accion, album_version, motivo, actor)
  values (p_album, 'retirar', v_album.version + 1, v_motivo, v_actor)
  returning id into v_publicacion;
  update public.galeria_fotos set publicada = false where album_id = p_album and publicada;
  update public.albumes set estado = 'retirado', publicacion_id = null, version = version + 1,
    actualizado_por = v_actor, actualizado_en = now()
  where id = p_album;
  perform privado.registrar('album', p_album, null, 'retirar_album', jsonb_build_object('motivo', v_motivo, 'publicacion_id', v_publicacion), v_actor);
end;
$$;

-- Listado administrativo por estado, del evento más reciente al más antiguo.
create function public.admin_albumes(p_filtro text, p_desde_fecha date, p_desde_id uuid, p_limite integer)
returns table (id uuid, titulo text, fecha_evento date, estado text, archivado_en timestamptz, portada_id uuid,
  fotos integer, pendientes integer, audiencia_nombre text, cambios_sin_publicar boolean, total bigint)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  perform privado.exigir_administrador();
  if p_filtro not in ('activos', 'borrador', 'publicado', 'retirado', 'archivados') then
    raise exception 'Filtro no válido.' using errcode = 'P0001';
  end if;
  return query
  with base as (
    select a.* from public.albumes a
    where case p_filtro
      when 'activos' then a.archivado_en is null
      when 'archivados' then a.archivado_en is not null
      else a.archivado_en is null and a.estado = p_filtro end
  )
  select a.id, a.titulo, a.fecha_evento, a.estado, a.archivado_en, a.portada_id,
    (select count(*)::integer from public.galeria_fotos f where f.album_id = a.id and f.estado = 'activa'),
    (select count(*)::integer from public.galeria_fotos f where f.album_id = a.id and f.estado = 'activa' and not f.publicada),
    p.audiencia_nombre,
    a.estado = 'publicado' and p.album_version < a.version,
    (select count(*) from base)
  from base a
  left join public.album_publicaciones p on p.id = a.publicacion_id
  where p_desde_fecha is null or (a.fecha_evento, a.id) < (p_desde_fecha, p_desde_id)
  order by a.fecha_evento desc, a.id desc
  limit least(greatest(coalesce(p_limite, 24), 1), 500);
end;
$$;

revoke all on function public.admin_guardar_album(uuid, integer, text, date, text),
  public.admin_guardar_audiencia_album(uuid, integer, text, uuid, uuid[]),
  public.admin_registrar_foto_album(uuid, uuid, text, text, integer, integer, text),
  public.admin_elegir_portada_album(uuid, uuid), public.admin_retirar_foto_album(uuid, text),
  public.admin_archivar_album(uuid, boolean), public.admin_destinatarios_album(uuid, boolean),
  public.admin_publicar_album(uuid, integer, uuid[], boolean), public.admin_retirar_album(uuid, text),
  public.admin_albumes(text, date, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.admin_guardar_album(uuid, integer, text, date, text),
  public.admin_guardar_audiencia_album(uuid, integer, text, uuid, uuid[]),
  public.admin_registrar_foto_album(uuid, uuid, text, text, integer, integer, text),
  public.admin_elegir_portada_album(uuid, uuid), public.admin_retirar_foto_album(uuid, text),
  public.admin_archivar_album(uuid, boolean), public.admin_destinatarios_album(uuid, boolean),
  public.admin_publicar_album(uuid, integer, uuid[], boolean), public.admin_retirar_album(uuid, text),
  public.admin_albumes(text, date, uuid, integer)
  to authenticated;

-- ─── Familias ──────────────────────────────────────────────────────────────

-- Álbumes que la sesión puede ver hoy, con el contenido de la publicación vigente.
create function public.familia_albumes(p_desde_fecha date, p_desde_id uuid, p_limite integer)
returns table (id uuid, titulo text, fecha_evento date, descripcion text, portada_id uuid, fotos integer, total bigint)
language sql stable
security definer
set search_path = ''
as $$
  with visibles as (
    select v.album_id, p.titulo, p.fecha_evento, p.descripcion, p.portada_id
    from privado.albumes_visibles_de((select auth.uid())) v
    join public.album_publicaciones p on p.id = v.publicacion_id
  ),
  fotos as (
    select s.album_id,
      (select count(*)::integer from public.galeria_fotos f where f.album_id = s.album_id and f.estado = 'activa' and f.publicada) as n,
      (select f.id from public.galeria_fotos f where f.album_id = s.album_id and f.estado = 'activa' and f.publicada
        order by (f.id = s.portada_id) desc, f.orden limit 1) as portada
    from visibles s
  )
  select s.album_id, s.titulo, s.fecha_evento, s.descripcion, x.portada, x.n, count(*) over ()
  from visibles s join fotos x on x.album_id = s.album_id
  where x.n > 0
    and (p_desde_fecha is null or (s.fecha_evento, s.album_id) < (p_desde_fecha, p_desde_id))
  order by s.fecha_evento desc, s.album_id desc
  limit least(greatest(coalesce(p_limite, 12), 1), 480)
$$;

-- Un álbum visible para la sesión, o ninguna fila.
create function public.familia_album(p_album uuid)
returns table (id uuid, titulo text, fecha_evento date, descripcion text, portada_id uuid, fotos integer, total bigint)
language sql stable
security definer
set search_path = ''
as $$
  select p.album_id, p.titulo, p.fecha_evento, p.descripcion, null::uuid,
    (select count(*)::integer from public.galeria_fotos f where f.album_id = p.album_id and f.estado = 'activa' and f.publicada), 1::bigint
  from (
    select v.album_id, x.titulo, x.fecha_evento, x.descripcion
    from privado.albumes_visibles_de((select auth.uid())) v
    join public.album_publicaciones x on x.id = v.publicacion_id
    where v.album_id = p_album
  ) p
$$;

-- Fotos publicadas de un álbum visible, por orden de carga y con cursor.
create function public.familia_fotos_album(p_album uuid, p_desde bigint, p_limite integer)
returns table (id uuid, orden bigint, ancho integer, alto integer, total bigint)
language sql stable
security definer
set search_path = ''
as $$
  select f.id, f.orden, f.ancho, f.alto, count(*) over ()
  from public.galeria_fotos f
  where f.album_id = p_album and f.estado = 'activa' and f.publicada
    and p_album in (select v.album_id from privado.albumes_visibles_de((select auth.uid())) v)
    and (p_desde is null or f.orden > p_desde)
  order by f.orden
  limit least(greatest(coalesce(p_limite, 24), 1), 300)
$$;

-- Una foto visible con su posición y las vecinas para recorrer el álbum.
create function public.familia_foto_album(p_foto uuid)
returns table (id uuid, album_id uuid, ancho integer, alto integer, posicion bigint, total bigint, anterior uuid, siguiente uuid)
language sql stable
security definer
set search_path = ''
as $$
  with lista as (
    select f.id, f.album_id, f.ancho, f.alto,
      row_number() over (order by f.orden) as posicion, count(*) over () as total,
      lag(f.id) over (order by f.orden) as anterior, lead(f.id) over (order by f.orden) as siguiente
    from public.galeria_fotos f
    where f.album_id = (select g.album_id from public.galeria_fotos g where g.id = p_foto)
      and f.estado = 'activa' and f.publicada
      and f.album_id in (select v.album_id from privado.albumes_visibles_de((select auth.uid())) v)
  )
  select * from lista where lista.id = p_foto
$$;

-- Ruta del objeto que el servidor puede entregar a la sesión, o null. La
-- administración ve las fotos activas de cualquier álbum (vista previa); la
-- familia solo las publicadas de un álbum que puede ver hoy.
create function public.galeria_ruta_foto(p_foto uuid, p_miniatura boolean)
returns text
language sql stable
security definer
set search_path = ''
as $$
  select case when p_miniatura then f.ruta_miniatura else f.ruta end
  from public.galeria_fotos f
  where f.id = p_foto and f.estado = 'activa'
    and ((select privado.es_administrador())
      or (f.publicada and f.album_id in (select v.album_id from privado.albumes_visibles_de((select auth.uid())) v)))
$$;

revoke all on function public.familia_albumes(date, uuid, integer), public.familia_album(uuid), public.familia_fotos_album(uuid, bigint, integer),
  public.familia_foto_album(uuid), public.galeria_ruta_foto(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.familia_albumes(date, uuid, integer), public.familia_album(uuid), public.familia_fotos_album(uuid, bigint, integer),
  public.familia_foto_album(uuid), public.galeria_ruta_foto(uuid, boolean)
  to authenticated;
