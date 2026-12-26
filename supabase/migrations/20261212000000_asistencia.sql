-- T009: cronograma y asistencia del entrenador sobre las sesiones de T008.
--
-- La asistencia es una marca por alumno y sesión: presente, tarde, ausente o
-- ausencia justificada. Un alumno que no pertenecía al grupo de la sesión cuando
-- empezó queda como invitado, sin cambiar su grupo ni su plan. El responsable de
-- la sesión y la administración registran y corrigen; se puede guardar una parte
-- de la lista y completarla después. Cambiar una marca ya guardada es una
-- corrección y exige motivo. Cada registro y corrección guarda valores
-- anteriores y nuevos, autor y hora. Nada se borra.
--
-- El cronograma es el plan de trabajo de la sesión: lo escribe su responsable o
-- la administración. La agenda (fecha, hora, cancha y responsable) sigue siendo
-- exclusiva de la administración.
--
-- Lecturas: la administración y el responsable de la sesión leen la asistencia
-- con las notas internas mediante funciones; la familia solo lee las marcas de
-- sus alumnos con vínculo vigente, sin notas ni historial.

-- ─── Tablas ────────────────────────────────────────────────────────────────

create table public.asistencias (
  id uuid primary key default gen_random_uuid(),
  sesion_id uuid not null references public.sesiones (id),
  alumno_id uuid not null references public.alumnos (id),
  estado text not null check (estado in ('presente', 'tarde', 'ausente', 'justificada')),
  -- Verdadero cuando el alumno no estaba en el grupo de la sesión al empezar.
  invitado boolean not null default false,
  -- Solo para el responsable y la administración. La familia no tiene permiso de columna.
  nota_interna text check (nota_interna is null or length(nota_interna) between 1 and 200),
  version integer not null default 1,
  registrado_por uuid not null references auth.users (id),
  registrado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id),
  actualizado_en timestamptz,
  unique (sesion_id, alumno_id)
);

create index asistencias_alumno_idx on public.asistencias (alumno_id, sesion_id);

-- Cada guardado tiene una clave de operación. Un reintento con la misma clave y
-- los mismos datos devuelve el resultado anterior sin repetir nada.
create table privado.asistencia_operaciones (
  id uuid primary key,
  sesion_id uuid not null references public.sesiones (id),
  actor uuid not null references auth.users (id),
  carga jsonb not null,
  motivo text,
  guardadas integer not null default 0,
  creado_en timestamptz not null default now()
);

create table public.asistencia_historial (
  id bigint generated always as identity primary key,
  asistencia_id uuid not null references public.asistencias (id),
  sesion_id uuid not null references public.sesiones (id),
  alumno_id uuid not null references public.alumnos (id),
  operacion_id uuid not null references privado.asistencia_operaciones (id),
  accion text not null check (accion in ('registrar', 'corregir')),
  anterior jsonb,
  nuevo jsonb not null,
  motivo text,
  actor uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  check ((accion = 'corregir') = (motivo is not null))
);

create index asistencia_historial_sesion_idx on public.asistencia_historial (sesion_id, id);

create table public.cronogramas (
  sesion_id uuid primary key references public.sesiones (id),
  contenido text not null check (length(contenido) between 1 and 2000),
  version integer not null default 1,
  actualizado_por uuid not null references auth.users (id),
  actualizado_en timestamptz not null default now()
);

create table public.cronograma_historial (
  id bigint generated always as identity primary key,
  sesion_id uuid not null references public.cronogramas (sesion_id),
  anterior text,
  nuevo text not null,
  actor uuid not null references auth.users (id),
  creado_en timestamptz not null default now()
);

create function privado.conservar_asistencia()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'La asistencia conserva sus registros: corrige la marca en lugar de borrarla.' using errcode = 'P0001';
end;
$$;

revoke all on function privado.conservar_asistencia() from public, anon, authenticated;

create trigger asistencias_sin_borrado before delete on public.asistencias
  for each row execute function privado.conservar_asistencia();
create trigger asistencia_historial_sin_cambios before update or delete on public.asistencia_historial
  for each row execute function privado.conservar_asistencia();
create trigger asistencia_operaciones_sin_borrado before delete on privado.asistencia_operaciones
  for each row execute function privado.conservar_asistencia();
create trigger cronogramas_sin_borrado before delete on public.cronogramas
  for each row execute function privado.conservar_asistencia();
create trigger cronograma_historial_sin_cambios before update or delete on public.cronograma_historial
  for each row execute function privado.conservar_asistencia();

alter table public.asistencias enable row level security;
alter table public.asistencia_historial enable row level security;
alter table public.cronogramas enable row level security;
alter table public.cronograma_historial enable row level security;
alter table privado.asistencia_operaciones enable row level security;

revoke all on public.asistencias, public.asistencia_historial, public.cronogramas, public.cronograma_historial
  from anon, authenticated;
revoke all on privado.asistencia_operaciones from public, anon, authenticated;
-- Sin `nota_interna` ni autores: esas columnas se leen solo con las funciones de abajo.
grant select (id, sesion_id, alumno_id, estado, invitado, version, registrado_en, actualizado_en)
  on public.asistencias to authenticated;
grant select on public.asistencia_historial, public.cronogramas, public.cronograma_historial to authenticated;

-- ─── Permisos ──────────────────────────────────────────────────────────────

-- Verdadero si quien llama es la administración o el responsable de la sesión.
create function privado.gestiona_sesion(p_sesion uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select privado.es_administrador() or exists (
    select 1 from public.sesiones s
    where s.id = p_sesion and s.entrenador_id = privado.entrenador_del_usuario()
  )
$$;

revoke all on function privado.gestiona_sesion(uuid) from public, anon;
grant execute on function privado.gestiona_sesion(uuid) to authenticated;

-- La aplicación pregunta si la sesión actual gestiona una sesión concreta.
create function public.gestiona_sesion(p_sesion uuid)
returns boolean
language sql stable
set search_path = ''
as $$ select privado.gestiona_sesion(p_sesion) $$;

revoke all on function public.gestiona_sesion(uuid) from public, anon;
grant execute on function public.gestiona_sesion(uuid) to authenticated;

create policy "administración y responsable leen la asistencia" on public.asistencias for select to authenticated
  using ((select privado.gestiona_sesion(sesion_id)));
create policy "familia lee la asistencia de sus alumnos" on public.asistencias for select to authenticated
  using (alumno_id in (select privado.alumnos_vigentes_del_usuario()));
create policy "administración y responsable leen el historial de asistencia" on public.asistencia_historial
  for select to authenticated using ((select privado.gestiona_sesion(sesion_id)));
create policy "administración y responsable leen el cronograma" on public.cronogramas for select to authenticated
  using ((select privado.gestiona_sesion(sesion_id)));
create policy "administración y responsable leen el historial del cronograma" on public.cronograma_historial
  for select to authenticated using ((select privado.gestiona_sesion(sesion_id)));

-- Bloquea la sesión y exige que quien llama la gestione. Para quien no la
-- gestiona, una sesión ajena y una inexistente dan el mismo error.
create function privado.sesion_gestionada(p_sesion uuid)
returns public.sesiones
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.sesiones;
begin
  if (select auth.uid()) is null then
    raise exception 'Inicia sesión para continuar.' using errcode = '42501';
  end if;
  if not privado.gestiona_sesion(p_sesion) then
    raise exception 'Solo el responsable de la sesión o la administración pueden hacerlo.' using errcode = '42501';
  end if;
  select * into v from public.sesiones where id = p_sesion for no key update;
  -- `is not distinct from`: sin ficha de responsable, la comparación con nulo no debe dejar pasar.
  if not found or not (privado.es_administrador() or v.entrenador_id is not distinct from privado.entrenador_del_usuario()) then
    raise exception 'Solo el responsable de la sesión o la administración pueden hacerlo.' using errcode = '42501';
  end if;
  return v;
end;
$$;

-- Alumnos del grupo de la sesión en el momento en que empieza.
create function privado.lista_de_sesion(p_sesion uuid)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select distinct a.id
  from public.sesiones s
  join public.asignaciones_grupo ag on ag.grupo_id = s.grupo_id
    and ag.vigente_desde <= s.inicio and (ag.vigente_hasta is null or ag.vigente_hasta > s.inicio)
  join public.matriculas m on m.id = ag.matricula_id
    and (m.fecha_baja is null or m.fecha_baja > s.inicio)
  join public.alumnos a on a.id = m.alumno_id
    and (a.archivado_en is null or a.archivado_en > s.inicio)
  where s.id = p_sesion
$$;

create function privado.nombre_actor(p_usuario uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    (select e.nombre from public.entrenadores e where e.user_id = p_usuario),
    (select 'Administración' from public.administradores a where a.user_id = p_usuario limit 1),
    'Otra cuenta')
$$;

revoke all on function privado.sesion_gestionada(uuid), privado.lista_de_sesion(uuid), privado.nombre_actor(uuid)
  from public, anon, authenticated;

-- ─── Guardar asistencia ────────────────────────────────────────────────────

-- `p_marcas` es una lista de objetos `{alumno_id, estado, nota, version}`. La
-- versión es la que vio la persona: 0 si el alumno aún no tenía marca. Solo se
-- envían las marcas nuevas o cambiadas; las demás quedan como estaban, así se
-- puede guardar una parte de la lista y seguir después. Si alguna marca cambió
-- mientras se editaba, no se guarda nada. Cambiar una marca guardada es una
-- corrección y necesita motivo. Devuelve cuántas marcas registró o corrigió.
create function public.guardar_asistencia(p_sesion uuid, p_operacion uuid, p_marcas jsonb, p_motivo text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_sesion public.sesiones;
  v_motivo text := privado.texto_opcional(p_motivo, 'el motivo', 200);
  v_carga jsonb;
  v_previa privado.asistencia_operaciones;
  v_marca record;
  v_fila public.asistencias;
  v_nueva public.asistencias;
  v_nombre text;
  v_total integer := 0;
begin
  v_sesion := privado.sesion_gestionada(p_sesion);
  perform privado.exigir_clave(p_operacion);

  if p_marcas is null or jsonb_typeof(p_marcas) <> 'array' or jsonb_array_length(p_marcas) = 0 then
    raise exception 'Marca al menos un alumno antes de guardar.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_marcas) > 200 then
    raise exception 'Guarda como máximo 200 marcas a la vez.' using errcode = 'P0001';
  end if;

  -- Forma normalizada de la carga, para reconocer un reintento.
  begin
    select jsonb_agg(jsonb_build_object(
        'alumno_id', (m ->> 'alumno_id')::uuid,
        'estado', m ->> 'estado',
        'nota', privado.texto_opcional(m ->> 'nota', 'la nota', 200),
        'version', (m ->> 'version')::integer)
      order by (m ->> 'alumno_id')::uuid)
    into v_carga
    from jsonb_array_elements(p_marcas) m;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end;

  select * into v_previa from privado.asistencia_operaciones where id = p_operacion;
  if found then
    if v_previa.sesion_id = p_sesion and v_previa.actor = v_actor and v_previa.carga = v_carga
      and v_previa.motivo is not distinct from v_motivo then
      return v_previa.guardadas;
    end if;
    perform privado.clave_reutilizada();
  end if;

  if v_sesion.estado = 'cancelada' then
    raise exception 'La sesión está cancelada: no lleva asistencia.' using errcode = 'P0001';
  end if;
  if v_sesion.inicio > now() then
    raise exception 'La asistencia se registra cuando empieza la sesión.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_carga) m
    where m ->> 'alumno_id' is null or m ->> 'version' is null or (m ->> 'version')::integer < 0
  ) then
    raise exception 'Recarga la página y vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_carga) m
    where m ->> 'estado' is null or m ->> 'estado' not in ('presente', 'tarde', 'ausente', 'justificada')
  ) then
    raise exception 'Elige presente, tarde, ausente o ausencia justificada.' using errcode = 'P0001';
  end if;
  if (select count(distinct m ->> 'alumno_id') from jsonb_array_elements(v_carga) m) <> jsonb_array_length(v_carga) then
    raise exception 'Cada alumno se marca una sola vez.' using errcode = 'P0001';
  end if;

  insert into privado.asistencia_operaciones (id, sesion_id, actor, carga, motivo)
  values (p_operacion, p_sesion, v_actor, v_carga, v_motivo);

  for v_marca in
    select (m ->> 'alumno_id')::uuid as alumno_id, m ->> 'estado' as estado, m ->> 'nota' as nota,
      (m ->> 'version')::integer as version
    from jsonb_array_elements(v_carga) m
    order by 1
  loop
    select * into v_fila from public.asistencias where sesion_id = p_sesion and alumno_id = v_marca.alumno_id for update;
    select a.nombres || ' ' || a.apellidos into v_nombre from public.alumnos a where a.id = v_marca.alumno_id;

    if v_fila.id is null then
      if v_marca.version <> 0 then
        raise exception 'La asistencia de % cambió mientras la editabas. Recarga la página y revisa las marcas.',
          coalesce(v_nombre, 'un alumno') using errcode = 'P0001';
      end if;
      if not exists (
        select 1 from public.alumnos a join public.matriculas m on m.alumno_id = a.id and m.fecha_baja is null
        where a.id = v_marca.alumno_id and a.archivado_en is null
      ) and v_marca.alumno_id not in (select privado.lista_de_sesion(p_sesion)) then
        raise exception 'Elige un alumno activo.' using errcode = 'P0001';
      end if;
      insert into public.asistencias (sesion_id, alumno_id, estado, invitado, nota_interna, registrado_por)
      values (p_sesion, v_marca.alumno_id, v_marca.estado,
        v_marca.alumno_id not in (select privado.lista_de_sesion(p_sesion)), v_marca.nota, v_actor)
      returning * into v_nueva;
      insert into public.asistencia_historial (asistencia_id, sesion_id, alumno_id, operacion_id, accion, nuevo, actor)
      values (v_nueva.id, p_sesion, v_marca.alumno_id, p_operacion, 'registrar',
        jsonb_build_object('estado', v_nueva.estado, 'nota', v_nueva.nota_interna), v_actor);
      v_total := v_total + 1;
    else
      if v_fila.version <> v_marca.version then
        raise exception 'La asistencia de % cambió mientras la editabas. Recarga la página y revisa las marcas.',
          v_nombre using errcode = 'P0001';
      end if;
      if v_fila.estado = v_marca.estado and v_fila.nota_interna is not distinct from v_marca.nota then
        continue;
      end if;
      if v_motivo is null then
        raise exception 'Escribe el motivo de la corrección de %.', v_nombre using errcode = 'P0001';
      end if;
      update public.asistencias set estado = v_marca.estado, nota_interna = v_marca.nota,
        version = version + 1, actualizado_por = v_actor, actualizado_en = now()
      where id = v_fila.id;
      insert into public.asistencia_historial (asistencia_id, sesion_id, alumno_id, operacion_id, accion, anterior, nuevo, motivo, actor)
      values (v_fila.id, p_sesion, v_marca.alumno_id, p_operacion, 'corregir',
        jsonb_build_object('estado', v_fila.estado, 'nota', v_fila.nota_interna),
        jsonb_build_object('estado', v_marca.estado, 'nota', v_marca.nota), v_motivo, v_actor);
      v_total := v_total + 1;
    end if;
  end loop;

  if v_total = 0 then
    raise exception 'No hay cambios que guardar.' using errcode = 'P0001';
  end if;
  update privado.asistencia_operaciones set guardadas = v_total where id = p_operacion;
  return v_total;
end;
$$;

-- ─── Cronograma ────────────────────────────────────────────────────────────

-- Guarda el plan de la sesión. `p_version` es la que vio la persona: 0 si aún
-- no había plan. Repetir el último guardado de la misma persona no lo duplica.
-- Devuelve la versión resultante.
create function public.guardar_cronograma(p_sesion uuid, p_version integer, p_contenido text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function public.guardar_asistencia(uuid, uuid, jsonb, text), public.guardar_cronograma(uuid, integer, text)
  from public, anon, authenticated;
grant execute on function public.guardar_asistencia(uuid, uuid, jsonb, text), public.guardar_cronograma(uuid, integer, text)
  to authenticated;

-- ─── Lecturas ──────────────────────────────────────────────────────────────

-- Lista de la sesión para su responsable o la administración: el grupo al
-- empezar la sesión más quienes ya tienen marca (invitados o alumnos que
-- cambiaron de grupo), con la marca, la nota interna y el último autor.
create function public.asistencia_de_sesion(p_sesion uuid)
returns table (
  alumno_id uuid, alumno text, en_lista boolean, asistencia_id uuid, estado text, invitado boolean,
  nota_interna text, version integer, actualizado_en timestamptz, autor text
)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if not privado.gestiona_sesion(p_sesion) then
    raise exception 'Solo el responsable de la sesión o la administración pueden hacerlo.' using errcode = '42501';
  end if;
  return query
  with lista as (select privado.lista_de_sesion(p_sesion) as id)
  select a.id, a.nombres || ' ' || a.apellidos, a.id in (select id from lista),
    x.id, x.estado, x.invitado, x.nota_interna, coalesce(x.version, 0),
    coalesce(x.actualizado_en, x.registrado_en), privado.nombre_actor(coalesce(x.actualizado_por, x.registrado_por))
  from public.alumnos a
  left join public.asistencias x on x.sesion_id = p_sesion and x.alumno_id = a.id
  where a.id in (select id from lista) or x.id is not null
  order by coalesce(x.invitado, false), a.apellidos, a.nombres, a.id;
end;
$$;

-- Alumnos activos con matrícula abierta que se pueden añadir como invitados.
create function public.invitables_de_sesion(p_sesion uuid)
returns table (alumno_id uuid, alumno text, categoria text)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if not privado.gestiona_sesion(p_sesion) then
    raise exception 'Solo el responsable de la sesión o la administración pueden hacerlo.' using errcode = '42501';
  end if;
  return query
  select distinct a.id, a.nombres || ' ' || a.apellidos, c.nombre
  from public.alumnos a
  join public.matriculas m on m.alumno_id = a.id and m.fecha_baja is null
  join public.categorias c on c.id = a.categoria_id
  where a.archivado_en is null
    and a.id not in (select privado.lista_de_sesion(p_sesion))
    and not exists (select 1 from public.asistencias x where x.sesion_id = p_sesion and x.alumno_id = a.id)
  order by 2, 1;
end;
$$;

-- Historial de la asistencia y del cronograma de una sesión, con el autor.
create function public.historial_asistencia(p_sesion uuid)
returns table (
  id bigint, tipo text, alumno text, accion text, anterior jsonb, nuevo jsonb, motivo text, autor text, creado_en timestamptz
)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if not privado.gestiona_sesion(p_sesion) then
    raise exception 'Solo el responsable de la sesión o la administración pueden hacerlo.' using errcode = '42501';
  end if;
  return query
  select * from (
    select h.id, 'asistencia'::text, a.nombres || ' ' || a.apellidos, h.accion, h.anterior, h.nuevo, h.motivo,
      privado.nombre_actor(h.actor), h.creado_en
    from public.asistencia_historial h join public.alumnos a on a.id = h.alumno_id
    where h.sesion_id = p_sesion
    union all
    select h.id, 'cronograma'::text, null, case when h.anterior is null then 'registrar' else 'corregir' end,
      to_jsonb(h.anterior), to_jsonb(h.nuevo), null, privado.nombre_actor(h.actor), h.creado_en
    from public.cronograma_historial h
    where h.sesion_id = p_sesion
  ) t
  order by t.creado_en desc, t.id desc;
end;
$$;

-- Asistencia de los alumnos de la familia en un rango de días de Quito: solo la
-- marca, sin notas internas, autores ni historial.
create function public.asistencia_familiar(p_desde date, p_hasta date)
returns table (
  alumno_id uuid, alumno text, sesion_id uuid, tipo text, titulo text, inicio timestamptz, fin timestamptz,
  grupo text, estado text, invitado boolean
)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta > p_desde + 92 then
    raise exception 'Elige un rango de hasta 92 días.' using errcode = 'P0001';
  end if;
  return query
  select a.id, a.nombres || ' ' || a.apellidos, s.id, s.tipo, s.titulo, s.inicio, s.fin, g.nombre, x.estado, x.invitado
  from public.asistencias x
  join public.alumnos a on a.id = x.alumno_id
  join public.sesiones s on s.id = x.sesion_id
  join public.grupos g on g.id = s.grupo_id
  where x.alumno_id in (select privado.alumnos_vigentes_del_usuario())
    and s.inicio >= privado.hora_quito(p_desde, '00:00')
    and s.inicio < privado.hora_quito(p_hasta + 1, '00:00')
  order by a.nombres, a.apellidos, a.id, s.inicio desc;
end;
$$;

revoke all on function public.asistencia_de_sesion(uuid), public.invitables_de_sesion(uuid),
  public.historial_asistencia(uuid), public.asistencia_familiar(date, date) from public, anon;
grant execute on function public.asistencia_de_sesion(uuid), public.invitables_de_sesion(uuid),
  public.historial_asistencia(uuid), public.asistencia_familiar(date, date) to authenticated;
