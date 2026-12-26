-- T010: avisos internos y cola de envíos simulada.
--
-- Un aviso se escribe como borrador, se revisa con la vista previa del texto y
-- de los destinatarios, y la administración lo publica. Al publicar se guarda
-- la audiencia de ese momento (familias y alumnos que la motivan): no se
-- recalcula después. La familia lo lee en su bandeja mientras su membresía siga
-- vigente.
--
-- La publicación deja en la misma transacción un envío pendiente por familia
-- en la cola (outbox). La cola también recibe recordatorios de pago. Todos los
-- envíos usan un canal simulado: nada sale del sistema. Cada envío tiene una
-- clave única que evita duplicados, un número máximo de intentos y el registro
-- de cada intento con su hora y resultado. La cola se puede pausar: mientras
-- está en pausa no se toma ningún envío.
--
-- Los avisos no incluyen notas internas de asistencia ni cronogramas.

-- ─── Avisos ────────────────────────────────────────────────────────────────

create table public.avisos (
  -- Lo genera el formulario: un doble envío del alta no crea dos borradores.
  id uuid primary key,
  titulo text not null check (length(titulo) between 1 and 120),
  cuerpo text not null check (length(cuerpo) between 1 and 4000),
  -- academia: familias con algún alumno matriculado; categoría y grupo: las de
  -- sus alumnos; familia: una cuenta concreta.
  audiencia text not null check (audiencia in ('academia', 'categoria', 'grupo', 'familia')),
  audiencia_id uuid,
  -- Nombre de la audiencia al publicar (la categoría o el grupo pueden renombrarse).
  audiencia_nombre text,
  estado text not null default 'borrador' check (estado in ('borrador', 'publicado', 'archivado')),
  version integer not null default 1,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id),
  actualizado_en timestamptz,
  publicado_por uuid references auth.users (id),
  publicado_en timestamptz,
  archivado_en timestamptz,
  check ((audiencia = 'academia') = (audiencia_id is null)),
  check ((estado = 'publicado') = (publicado_en is not null) and (publicado_en is null) = (publicado_por is null)),
  check ((estado = 'archivado') = (archivado_en is not null))
);

create index avisos_estado_idx on public.avisos (estado, coalesce(publicado_en, creado_en) desc);

-- Audiencia guardada al publicar: una fila por familia, con los alumnos que la
-- incluyeron. `visto_en` es la primera lectura de cualquier representante.
create table public.aviso_destinatarios (
  aviso_id uuid not null references public.avisos (id),
  familia_id uuid not null references public.familias (id),
  alumnos uuid[] not null default '{}',
  visto_en timestamptz,
  visto_por uuid references auth.users (id),
  primary key (aviso_id, familia_id),
  check ((visto_en is null) = (visto_por is null))
);

create index aviso_destinatarios_familia_idx on public.aviso_destinatarios (familia_id, aviso_id);

-- ─── Cola de envíos ────────────────────────────────────────────────────────

create table public.envios (
  id uuid primary key default gen_random_uuid(),
  -- aviso:<aviso>:<familia> o recordatorio:<familia>:<mes>. Repetir la
  -- publicación o la preparación no crea otro envío.
  clave text not null unique,
  tipo text not null check (tipo in ('aviso', 'recordatorio')),
  aviso_id uuid references public.avisos (id),
  familia_id uuid not null references public.familias (id),
  -- Recordatorio: primer día del mes al que corresponde.
  periodo date,
  canal text not null default 'simulado' check (canal = 'simulado'),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'enviado', 'fallido', 'omitido')),
  intentos integer not null default 0 check (intentos >= 0),
  max_intentos integer not null default 3 check (max_intentos between 1 and 10),
  proximo_intento timestamptz not null default now(),
  -- Mientras un intento está en curso nadie más lo toma. Si quien lo tomó no
  -- responde antes de esta hora, el intento vence y el envío vuelve a la cola.
  bloqueado_hasta timestamptz,
  ultimo_error text,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz,
  check ((tipo = 'aviso') = (aviso_id is not null)),
  check ((tipo = 'recordatorio') = (periodo is not null)),
  check ((estado = 'en_curso') = (bloqueado_hasta is not null)),
  check (intentos <= max_intentos)
);

create index envios_cola_idx on public.envios (proximo_intento, creado_en) where estado = 'pendiente';
create index envios_aviso_idx on public.envios (aviso_id) where aviso_id is not null;

create table public.envio_intentos (
  id bigint generated always as identity primary key,
  envio_id uuid not null references public.envios (id),
  numero integer not null check (numero >= 1),
  iniciado_en timestamptz not null default now(),
  iniciado_por uuid not null references auth.users (id),
  -- Texto entregado al canal en este intento.
  asunto text,
  contenido text,
  terminado_en timestamptz,
  resultado text check (resultado in ('enviado', 'fallido', 'omitido', 'vencido')),
  detalle text check (detalle is null or length(detalle) <= 300),
  unique (envio_id, numero),
  check ((terminado_en is null) = (resultado is null))
);

-- Una sola fila: estado de la cola. Pausar no cancela nada; solo impide tomar envíos.
create table public.cola_envios (
  id boolean primary key default true check (id),
  pausada boolean not null default false,
  motivo text,
  cambiado_por uuid references auth.users (id),
  cambiado_en timestamptz
);

insert into public.cola_envios (id) values (true);

create table public.cola_eventos (
  id bigint generated always as identity primary key,
  accion text not null check (accion in ('pausar', 'reanudar', 'reintentar')),
  envio_id uuid references public.envios (id),
  motivo text,
  actor uuid not null references auth.users (id),
  creado_en timestamptz not null default now()
);

-- ─── Conservación ──────────────────────────────────────────────────────────

create function privado.conservar_avisos()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Los avisos y envíos conservan su historial: archiva o reintenta en lugar de borrar.' using errcode = 'P0001';
end;
$$;

revoke all on function privado.conservar_avisos() from public, anon, authenticated;

create trigger avisos_sin_borrado before delete on public.avisos
  for each row execute function privado.conservar_avisos();
create trigger aviso_destinatarios_sin_borrado before delete on public.aviso_destinatarios
  for each row execute function privado.conservar_avisos();
create trigger envios_sin_borrado before delete on public.envios
  for each row execute function privado.conservar_avisos();
create trigger envio_intentos_sin_borrado before delete on public.envio_intentos
  for each row execute function privado.conservar_avisos();
create trigger cola_eventos_sin_cambios before update or delete on public.cola_eventos
  for each row execute function privado.conservar_avisos();

-- Un aviso publicado no cambia su texto ni su audiencia.
create function privado.fijar_aviso_publicado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.estado = 'publicado' and (new.titulo, new.cuerpo, new.audiencia, new.audiencia_id, new.estado)
    is distinct from (old.titulo, old.cuerpo, old.audiencia, old.audiencia_id, old.estado) then
    raise exception 'Un aviso publicado no se modifica.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function privado.fijar_aviso_publicado() from public, anon, authenticated;

create trigger avisos_publicados_fijos before update on public.avisos
  for each row execute function privado.fijar_aviso_publicado();

-- ─── Permisos ──────────────────────────────────────────────────────────────

alter table public.avisos enable row level security;
alter table public.aviso_destinatarios enable row level security;
alter table public.envios enable row level security;
alter table public.envio_intentos enable row level security;
alter table public.cola_envios enable row level security;
alter table public.cola_eventos enable row level security;

revoke all on public.avisos, public.aviso_destinatarios, public.envios, public.envio_intentos,
  public.cola_envios, public.cola_eventos from anon, authenticated;
-- De la recepción, la familia solo lee si ya se vio: quién lo vio y los alumnos
-- de la audiencia se consultan como administración.
grant select on public.avisos to authenticated;
grant select (aviso_id, familia_id, visto_en) on public.aviso_destinatarios to authenticated;
grant select on public.envios, public.envio_intentos, public.cola_envios, public.cola_eventos to authenticated;

create policy "administración lee avisos" on public.avisos for select to authenticated
  using ((select privado.es_administrador()));
create policy "familia lee los avisos publicados para ella" on public.avisos for select to authenticated
  using (estado = 'publicado' and exists (
    select 1 from public.aviso_destinatarios d
    where d.aviso_id = avisos.id and d.familia_id in (select privado.familias_vigentes_del_usuario())
  ));
create policy "administración lee destinatarios" on public.aviso_destinatarios for select to authenticated
  using ((select privado.es_administrador()));
create policy "familia lee su recepción" on public.aviso_destinatarios for select to authenticated
  using (familia_id in (select privado.familias_vigentes_del_usuario()));
create policy "administración lee envíos" on public.envios for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee intentos" on public.envio_intentos for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee la cola" on public.cola_envios for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee los eventos de la cola" on public.cola_eventos for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Audiencias ────────────────────────────────────────────────────────────

-- Familias de una audiencia según los vínculos vigentes de hoy: familia sin
-- archivar, vínculo familia-alumno vigente, alumno sin archivar y, salvo para
-- una familia concreta, matrícula abierta. Devuelve los alumnos que la motivan.
create function privado.familias_de_audiencia(p_audiencia text, p_audiencia_id uuid)
returns table (familia_id uuid, alumnos uuid[])
language sql stable security definer
set search_path = ''
as $$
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
    where p_audiencia in ('academia', 'categoria', 'grupo')
      and exists (
        select 1 from public.matriculas m
        where m.alumno_id = v.alumno_id and m.fecha_baja is null
          and (p_audiencia <> 'grupo' or exists (
            select 1 from public.asignaciones_grupo ag
            where ag.matricula_id = m.id and ag.grupo_id = p_audiencia_id
              and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
          ))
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

-- Nombre visible de la audiencia, o error si ya no se puede usar.
create function privado.nombre_audiencia(p_audiencia text, p_audiencia_id uuid)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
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
  elsif p_audiencia = 'grupo' then
    select nombre into v_nombre from public.grupos where id = p_audiencia_id and archivado_en is null;
    if v_nombre is null then
      raise exception 'Elige un grupo activo.' using errcode = 'P0001';
    end if;
    return 'Grupo ' || v_nombre;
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

-- Cuerpo del aviso: conserva los saltos de línea y quita espacios al final.
create function privado.cuerpo_aviso(p_cuerpo text)
returns text
language plpgsql immutable
set search_path = ''
as $$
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
$$;

revoke all on function privado.familias_de_audiencia(text, uuid), privado.nombre_audiencia(text, uuid),
  privado.cuerpo_aviso(text) from public, anon, authenticated;

-- ─── Borradores ────────────────────────────────────────────────────────────

-- Crea (`p_version` = 0) o corrige un borrador. Un reintento con los mismos
-- datos devuelve la versión actual sin crear otra. Si otra persona lo cambió
-- desde la versión vista, se rechaza. Devuelve la versión resultante.
create function public.admin_guardar_aviso(
  p_aviso uuid, p_version integer, p_titulo text, p_cuerpo text, p_audiencia text, p_audiencia_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- Archiva un borrador o lo devuelve a borrador. Repetir la misma acción no cambia nada.
create function public.admin_archivar_aviso(p_aviso uuid, p_version integer, p_archivar boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- ─── Vista previa y publicación ────────────────────────────────────────────

-- Destinatarios que tendría el aviso si se publica ahora, o los guardados si ya
-- se publicó: familia, alumnos que la incluyen y representantes con acceso.
create function public.admin_destinatarios_aviso(p_aviso uuid)
returns table (familia_id uuid, familia text, alumnos text, representantes integer, visto_en timestamptz)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_aviso public.avisos;
begin
  perform privado.exigir_administrador();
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

-- Publica un borrador. `p_destinatarios` identifica las familias que mostró
-- la vista previa: si la audiencia cambió desde entonces, no se publica.
-- Guarda la audiencia y pone en cola un envío por familia en la misma
-- transacción. Repetir la publicación devuelve el mismo número sin duplicar.
create function public.admin_publicar_aviso(p_aviso uuid, p_version integer, p_destinatarios uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- La familia abre un aviso: queda visto para su cuenta familiar. Solo la primera lectura cuenta.
create function public.familia_marcar_aviso_visto(p_aviso uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function public.admin_guardar_aviso(uuid, integer, text, text, text, uuid),
  public.admin_archivar_aviso(uuid, integer, boolean), public.admin_destinatarios_aviso(uuid),
  public.admin_publicar_aviso(uuid, integer, uuid[]), public.familia_marcar_aviso_visto(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_guardar_aviso(uuid, integer, text, text, text, uuid),
  public.admin_archivar_aviso(uuid, integer, boolean), public.admin_destinatarios_aviso(uuid),
  public.admin_publicar_aviso(uuid, integer, uuid[]), public.familia_marcar_aviso_visto(uuid)
  to authenticated;

-- ─── Recordatorios de pago ─────────────────────────────────────────────────

-- Lo que falta pagar de los cargos vigentes de los alumnos vinculados hoy a la
-- familia. Se recalcula al tomar cada recordatorio.
create function privado.pendiente_de_familia(p_familia uuid)
returns table (pendiente integer, cargos integer)
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(c.importe_centavos - privado.aplicado_a_cargo(c.id)), 0)::integer, count(*)::integer
  from public.cargos c
  where c.anulado_en is null
    and c.importe_centavos > privado.aplicado_a_cargo(c.id)
    and c.alumno_id in (
      select fa.alumno_id from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      join public.familias f on f.id = fa.familia_id and f.archivado_en is null
      where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    )
$$;

revoke all on function privado.pendiente_de_familia(uuid) from public, anon, authenticated;

-- Familias activas con saldo pendiente y si ya tienen recordatorio este mes.
create function public.admin_vista_previa_recordatorios()
returns table (familia_id uuid, familia text, pendiente_centavos integer, cargos integer, en_cola boolean)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_mes date := date_trunc('month', privado.hoy_quito())::date;
begin
  perform privado.exigir_administrador();
  return query
  select f.id, f.nombre, p.pendiente, p.cargos,
    exists (select 1 from public.envios e where e.clave = 'recordatorio:' || f.id || ':' || to_char(v_mes, 'YYYY-MM'))
  from public.familias f
  cross join lateral privado.pendiente_de_familia(f.id) p
  where f.archivado_en is null and p.pendiente > 0
  order by f.nombre, f.id;
end;
$$;

-- Pone en cola un recordatorio del mes por cada familia con saldo pendiente.
-- `p_familias` identifica las familias de la vista previa. Una familia que ya tiene su
-- recordatorio del mes no recibe otro. Devuelve cuántos se añadieron.
create function public.admin_preparar_recordatorios(p_familias uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_mes date := date_trunc('month', privado.hoy_quito())::date;
  v_familias uuid[];
  v_confirmadas uuid[] := array(select unnest(p_familias) order by 1);
  v_nuevos integer;
begin
  select array_agg(f.id order by f.id) into v_familias from public.familias f
  cross join lateral privado.pendiente_de_familia(f.id) p
  where f.archivado_en is null and p.pendiente > 0;
  if v_familias is null then
    raise exception 'Ninguna familia tiene saldo pendiente.' using errcode = 'P0001';
  end if;
  if v_confirmadas <> v_familias then
    raise exception 'Las familias con saldo cambiaron. Revisa la vista previa.' using errcode = 'P0001';
  end if;
  insert into public.envios (clave, tipo, familia_id, periodo, creado_por)
  select 'recordatorio:' || f.id || ':' || to_char(v_mes, 'YYYY-MM'), 'recordatorio', f.id, v_mes, v_actor
  from unnest(v_familias) as f(id)
  on conflict (clave) do nothing;
  get diagnostics v_nuevos = row_count;
  return v_nuevos;
end;
$$;

revoke all on function public.admin_vista_previa_recordatorios(), public.admin_preparar_recordatorios(uuid[])
  from public, anon, authenticated;
grant execute on function public.admin_vista_previa_recordatorios(), public.admin_preparar_recordatorios(uuid[])
  to authenticated;

-- ─── Procesar la cola ──────────────────────────────────────────────────────

-- Pausa o reanuda la cola. Repetir el mismo estado no registra nada.
create function public.admin_pausar_cola(p_pausar boolean, p_motivo text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- Texto del envío para el canal. Para un recordatorio recalcula el saldo: si
-- ya no hay nada pendiente devuelve nulo y el envío se omite.
create function privado.texto_envio(e public.envios, out asunto text, out contenido text)
language plpgsql stable security definer
set search_path = ''
as $$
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
  select p.pendiente into v_pendiente from privado.pendiente_de_familia(e.familia_id) p;
  if coalesce(v_pendiente, 0) <= 0 then
    return;
  end if;
  -- Texto provisional: el definitivo necesita la aprobación del club.
  asunto := 'Recordatorio de pago (prueba)';
  contenido := format('%s: saldo pendiente de %s. Mensaje de prueba del canal simulado.', v_familia, privado.usd(v_pendiente));
end;
$$;

revoke all on function privado.texto_envio(public.envios) from public, anon, authenticated;

-- Toma hasta `p_limite` envíos pendientes cuya hora ya llegó. Si la cola está
-- en pausa no toma ninguno. `skip locked`: dos procesos simultáneos se reparten
-- los envíos sin tomar el mismo. Cada envío tomado abre un intento numerado;
-- quien lo procesa lo cierra con `admin_completar_envio`. Los intentos que
-- quedaron abiertos más allá de su plazo se cierran como vencidos.
create function public.admin_tomar_envios(p_limite integer)
returns table (envio_id uuid, intento integer, tipo text, familia text, asunto text, contenido text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- Cierra un intento con el resultado del canal. Un fallo vuelve a la cola con
-- espera creciente (1, 2, 4… minutos) hasta agotar los intentos. Repetir el
-- mismo cierre devuelve el estado sin cambiar nada; cerrar un intento vencido
-- o ya cerrado con otro resultado se rechaza.
create function public.admin_completar_envio(p_envio uuid, p_intento integer, p_enviado boolean, p_detalle text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- Adelanta el siguiente intento de un envío que falló. Si había agotado sus
-- intentos, le concede uno más. Queda registrado quién lo pidió.
create function public.admin_reintentar_envio(p_envio uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

revoke all on function public.admin_pausar_cola(boolean, text), public.admin_tomar_envios(integer),
  public.admin_completar_envio(uuid, integer, boolean, text), public.admin_reintentar_envio(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_pausar_cola(boolean, text), public.admin_tomar_envios(integer),
  public.admin_completar_envio(uuid, integer, boolean, text), public.admin_reintentar_envio(uuid)
  to authenticated;
