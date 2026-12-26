-- T008: calendario básico con sesiones de entrenamiento y partidos.
--
-- Cada sesión tiene identificador propio. Una serie semanal crea sus sesiones
-- concretas al programarse. Modificar una fecha cambia solo esa sesión y la
-- marca como excepción. Modificar las futuras cambia la sesión elegida y las
-- siguientes de la misma serie que aún no empezaron, sin tocar las anteriores,
-- las excepciones ni otras series. Nada se borra: cancelar cambia el estado y
-- cada cambio guarda los valores anteriores en `sesion_historial`.
--
-- Fechas y horas se interpretan en Quito (America/Guayaquil, UTC−5).
--
-- Lecturas: la administración lee todo; un entrenador vinculado a su cuenta lee
-- las sesiones de las que es responsable; una familia lee las sesiones de los
-- grupos actuales de sus alumnos. Escrituras: solo con funciones `admin_*`.

create table public.canchas (
  id uuid primary key default gen_random_uuid(),
  sede_id uuid not null references public.sedes (id),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create unique index canchas_nombre_idx on public.canchas (sede_id, lower(nombre));

-- Responsables de actividades. La cuenta de acceso es opcional: el club puede
-- registrar a la persona antes de darle acceso.
create table public.entrenadores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  user_id uuid unique references auth.users (id),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create unique index entrenadores_nombre_idx on public.entrenadores (lower(nombre));

-- Definición con la que se programó una serie. Conserva los datos originales;
-- los cambios posteriores viven en cada sesión y en su historial.
create table public.series_actividad (
  id uuid primary key,
  tipo text not null check (tipo in ('entrenamiento', 'partido')),
  grupo_id uuid not null references public.grupos (id),
  titulo text check (titulo is null or length(titulo) between 1 and 120),
  dias smallint[] not null check (cardinality(dias) between 1 and 7 and dias <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  desde date not null,
  hasta date not null,
  hora time not null,
  duracion_min integer not null check (duracion_min between 15 and 480),
  cancha_id uuid not null references public.canchas (id),
  entrenador_id uuid not null references public.entrenadores (id),
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  check (hasta >= desde)
);

create table public.sesiones (
  id uuid primary key default gen_random_uuid(),
  serie_id uuid references public.series_actividad (id),
  tipo text not null check (tipo in ('entrenamiento', 'partido')),
  grupo_id uuid not null references public.grupos (id),
  titulo text check (titulo is null or length(titulo) between 1 and 120),
  inicio timestamptz not null,
  fin timestamptz not null,
  cancha_id uuid not null references public.canchas (id),
  entrenador_id uuid not null references public.entrenadores (id),
  estado text not null default 'programada' check (estado in ('programada', 'cancelada')),
  motivo_cancelacion text check (motivo_cancelacion is null or length(motivo_cancelacion) between 1 and 200),
  -- Verdadero cuando la sesión se cambió sola y ya no sigue a su serie.
  excepcion boolean not null default false,
  version integer not null default 1,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz,
  check (fin > inicio),
  check ((estado = 'cancelada') = (motivo_cancelacion is not null)),
  check (serie_id is not null or not excepcion)
);

create index sesiones_inicio_idx on public.sesiones (inicio);
create index sesiones_grupo_idx on public.sesiones (grupo_id, inicio);
create index sesiones_entrenador_idx on public.sesiones (entrenador_id, inicio);
create index sesiones_serie_idx on public.sesiones (serie_id, inicio);

create table public.sesion_historial (
  id bigint generated always as identity primary key,
  sesion_id uuid not null references public.sesiones (id),
  accion text not null check (accion in ('programar', 'modificar', 'cancelar', 'restaurar')),
  alcance text check (alcance in ('una', 'futuras')),
  anterior jsonb,
  nuevo jsonb not null,
  motivo text,
  actor uuid not null references auth.users (id),
  creado_en timestamptz not null default now()
);

create index sesion_historial_sesion_idx on public.sesion_historial (sesion_id, id);

-- Las sesiones y su historial no se editan fuera de las funciones ni se borran.
create function privado.impedir_borrado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'El calendario conserva sus registros: cancela en lugar de borrar.' using errcode = 'P0001';
end;
$$;

create trigger sesiones_sin_borrado before delete on public.sesiones
  for each row execute function privado.impedir_borrado();
create trigger sesion_historial_sin_cambios before update or delete on public.sesion_historial
  for each row execute function privado.impedir_borrado();

alter table public.canchas enable row level security;
alter table public.entrenadores enable row level security;
alter table public.series_actividad enable row level security;
alter table public.sesiones enable row level security;
alter table public.sesion_historial enable row level security;

revoke all on public.canchas, public.entrenadores, public.series_actividad, public.sesiones, public.sesion_historial
  from anon, authenticated;
grant select on public.canchas, public.entrenadores, public.series_actividad, public.sesiones, public.sesion_historial
  to authenticated;

-- Responsable vinculado a la sesión actual, si lo hay y está activo.
create function privado.entrenador_del_usuario()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select id from public.entrenadores
  where user_id = (select auth.uid()) and archivado_en is null
$$;

-- Grupos actuales de los alumnos de las familias del usuario.
create function privado.grupos_familiares_del_usuario()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select distinct ag.grupo_id
  from public.familia_alumnos fa
  join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
  join public.matriculas m on m.alumno_id = a.id and m.fecha_baja is null
  join public.asignaciones_grupo ag on ag.matricula_id = m.id
    and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
  where fa.familia_id in (select privado.familias_vigentes_del_usuario())
    and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
$$;

revoke all on function privado.impedir_borrado(), privado.entrenador_del_usuario(),
  privado.grupos_familiares_del_usuario() from public, anon;
grant execute on function privado.entrenador_del_usuario(), privado.grupos_familiares_del_usuario() to authenticated;

create policy "administración lee canchas" on public.canchas for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee entrenadores" on public.entrenadores for select to authenticated
  using ((select privado.es_administrador()));
create policy "entrenador ve su ficha" on public.entrenadores for select to authenticated
  using (user_id = (select auth.uid()) and archivado_en is null);
create policy "administración lee series" on public.series_actividad for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee sesiones" on public.sesiones for select to authenticated
  using ((select privado.es_administrador()));
create policy "entrenador lee sus sesiones" on public.sesiones for select to authenticated
  using (entrenador_id = (select privado.entrenador_del_usuario()));
create policy "familia lee las sesiones de sus grupos" on public.sesiones for select to authenticated
  using (grupo_id in (select privado.grupos_familiares_del_usuario()));
create policy "administración lee el historial" on public.sesion_historial for select to authenticated
  using ((select privado.es_administrador()));

-- La aplicación pregunta si la sesión actual es de un responsable con acceso.
create function public.es_entrenador()
returns boolean
language sql stable
set search_path = ''
as $$ select privado.entrenador_del_usuario() is not null $$;

revoke all on function public.es_entrenador() from public, anon;
grant execute on function public.es_entrenador() to authenticated;

-- ─── Utilidades ─────────────────────────────────────────────────────────────

create function privado.hora_quito(p_fecha date, p_hora time)
returns timestamptz
language sql stable
set search_path = ''
as $$ select (p_fecha + p_hora) at time zone 'America/Guayaquil' $$;

create function privado.hoy_quito()
returns date
language sql stable
set search_path = ''
as $$ select (now() at time zone 'America/Guayaquil')::date $$;

create function privado.instantanea_sesion(s public.sesiones)
returns jsonb
language sql immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'inicio', s.inicio, 'fin', s.fin, 'cancha_id', s.cancha_id, 'entrenador_id', s.entrenador_id,
    'titulo', s.titulo, 'estado', s.estado, 'motivo_cancelacion', s.motivo_cancelacion)
$$;

create function privado.texto_opcional(valor text, campo text, maximo integer)
returns text
language plpgsql immutable
set search_path = ''
as $$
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

-- Bloqueo compartido: archivar una cancha o un responsable espera a que termine
-- la programación que los usa.
create function privado.exigir_recursos_activos(p_cancha uuid, p_entrenador uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform 1 from public.canchas where id = p_cancha for share;
  if not exists (select 1 from public.canchas where id = p_cancha and archivado_en is null) then
    raise exception 'Elige una cancha activa.' using errcode = 'P0001';
  end if;
  perform 1 from public.entrenadores where id = p_entrenador for share;
  if not exists (select 1 from public.entrenadores where id = p_entrenador and archivado_en is null) then
    raise exception 'Elige un responsable activo.' using errcode = 'P0001';
  end if;
end;
$$;

create function privado.validar_horario(p_tipo text, p_titulo text, p_duracion integer)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v_titulo text := privado.texto_opcional(p_titulo, 'el título', 120);
begin
  if p_tipo is null or p_tipo not in ('entrenamiento', 'partido') then
    raise exception 'Elige entrenamiento o partido.' using errcode = 'P0001';
  end if;
  if p_tipo = 'partido' and v_titulo is null then
    raise exception 'Escribe el rival o el nombre del partido.' using errcode = 'P0001';
  end if;
  if p_duracion is null or p_duracion not between 15 and 480 then
    raise exception 'La duración debe estar entre 15 y 480 minutos.' using errcode = 'P0001';
  end if;
  return v_titulo;
end;
$$;

revoke all on function privado.hora_quito(date, time), privado.hoy_quito(), privado.instantanea_sesion(public.sesiones),
  privado.texto_opcional(text, text, integer), privado.exigir_recursos_activos(uuid, uuid),
  privado.validar_horario(text, text, integer) from public, anon, authenticated;

-- ─── Canchas y responsables ────────────────────────────────────────────────

create function public.admin_crear_cancha(p_id uuid, p_nombre text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la cancha', 80);
  v_sede uuid := (select id from public.sedes where nombre = 'Puembo');
begin
  perform privado.exigir_clave(p_id);
  if exists (select 1 from public.canchas where id = p_id) then
    if exists (select 1 from public.canchas where id = p_id and nombre = v_nombre) then
      return p_id;
    end if;
    perform privado.clave_reutilizada();
  end if;
  if exists (select 1 from public.canchas where sede_id = v_sede and lower(nombre) = lower(v_nombre)) then
    raise exception 'Ya existe una cancha con ese nombre.' using errcode = 'P0001';
  end if;
  insert into public.canchas (id, sede_id, nombre) values (p_id, v_sede, v_nombre);
  perform privado.registrar('cancha', p_id, null, 'crear_cancha', jsonb_build_object('nombre', v_nombre), v_actor);
  return p_id;
end;
$$;

create function public.admin_crear_entrenador(p_id uuid, p_nombre text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- Archivar no cambia las sesiones ya programadas: solo impide elegirlos de nuevo.
create function public.admin_archivar_cancha(p_cancha uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_fila public.canchas;
begin
  select * into v_fila from public.canchas where id = p_cancha for update;
  if not found then
    raise exception 'No existe esa cancha.' using errcode = 'P0001';
  end if;
  if (v_fila.archivado_en is not null) = p_archivar then
    return;
  end if;
  update public.canchas set archivado_en = case when p_archivar then now() end where id = p_cancha;
  perform privado.registrar('cancha', p_cancha, null, case when p_archivar then 'archivar_cancha' else 'restaurar_cancha' end, '{}', v_actor);
end;
$$;

create function public.admin_archivar_entrenador(p_entrenador uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- ─── Programación ──────────────────────────────────────────────────────────

-- Sin `p_hasta`, programa una sola sesión con el identificador `p_id`. Con
-- `p_hasta`, programa una serie con ese identificador y crea una sesión por
-- cada día elegido entre `p_fecha` y `p_hasta`. Devuelve cuántas sesiones creó.
-- Repetir la misma clave con los mismos datos no duplica nada.
create function public.admin_programar_actividad(
  p_id uuid, p_tipo text, p_grupo uuid, p_titulo text, p_fecha date, p_hora time, p_duracion integer,
  p_cancha uuid, p_entrenador uuid, p_hasta date default null, p_dias smallint[] default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_titulo text;
  v_dias smallint[];
  v_inicio timestamptz;
  v_dia date;
  v_sesion public.sesiones;
  v_total integer := 0;
begin
  perform privado.exigir_clave(p_id);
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
      where id = p_id and tipo = p_tipo and grupo_id = p_grupo and titulo is not distinct from v_titulo
        and dias = v_dias and desde = p_fecha and hasta = p_hasta and hora = p_hora and duracion_min = p_duracion
        and cancha_id = p_cancha and entrenador_id = p_entrenador and creado_por = v_actor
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
        and h.nuevo = privado.instantanea_sesion((p_id, null, p_tipo, p_grupo, v_titulo,
          privado.hora_quito(p_fecha, p_hora), privado.hora_quito(p_fecha, p_hora) + make_interval(mins => p_duracion),
          p_cancha, p_entrenador, 'programada', null, false, 1, v_actor, now(), null)::public.sesiones)
    ) and v_sesion.tipo = p_tipo and v_sesion.grupo_id = p_grupo then
      return 1;
    end if;
    perform privado.clave_reutilizada();
  end if;

  perform 1 from public.grupos where id = p_grupo for share;
  if not exists (select 1 from public.grupos where id = p_grupo and archivado_en is null) then
    raise exception 'Elige un grupo activo.' using errcode = 'P0001';
  end if;
  perform privado.exigir_recursos_activos(p_cancha, p_entrenador);

  v_inicio := privado.hora_quito(p_fecha, p_hora);
  if v_inicio <= now() then
    raise exception 'La primera sesión debe empezar más tarde que ahora.' using errcode = 'P0001';
  end if;

  if p_hasta is null then
    insert into public.sesiones (id, tipo, grupo_id, titulo, inicio, fin, cancha_id, entrenador_id, creado_por)
    values (p_id, p_tipo, p_grupo, v_titulo, v_inicio, v_inicio + make_interval(mins => p_duracion), p_cancha, p_entrenador, v_actor)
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

  insert into public.series_actividad (id, tipo, grupo_id, titulo, dias, desde, hasta, hora, duracion_min, cancha_id, entrenador_id, creado_por)
  values (p_id, p_tipo, p_grupo, v_titulo, v_dias, p_fecha, p_hasta, p_hora, p_duracion, p_cancha, p_entrenador, v_actor);

  for v_dia in
    select d::date from generate_series(p_fecha, p_hasta, interval '1 day') d
    where extract(isodow from d)::smallint = any (v_dias)
    order by d
  loop
    v_inicio := privado.hora_quito(v_dia, p_hora);
    insert into public.sesiones (serie_id, tipo, grupo_id, titulo, inicio, fin, cancha_id, entrenador_id, creado_por)
    values (p_id, p_tipo, p_grupo, v_titulo, v_inicio, v_inicio + make_interval(mins => p_duracion), p_cancha, p_entrenador, v_actor)
    returning * into v_sesion;
    insert into public.sesion_historial (sesion_id, accion, nuevo, actor)
    values (v_sesion.id, 'programar', privado.instantanea_sesion(v_sesion), v_actor);
    v_total := v_total + 1;
  end loop;

  if v_total = 0 then
    raise exception 'Ninguno de los días elegidos cae entre esas fechas.' using errcode = 'P0001';
  end if;
  perform privado.registrar('serie_actividad', p_id, null, 'programar_serie',
    jsonb_build_object('grupo_id', p_grupo, 'sesiones', v_total), v_actor);
  return v_total;
end;
$$;

-- ─── Cambios ───────────────────────────────────────────────────────────────

-- Bloquea la sesión elegida y comprueba que sigue como la vio la persona.
create function privado.sesion_para_cambio(p_sesion uuid, p_version integer)
returns public.sesiones
language plpgsql
security definer
set search_path = ''
as $$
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

-- Sesiones de la serie desde la elegida que aún no empezaron. Se bloquean en
-- orden de inicio para que dos cambios simultáneos no se crucen.
create function privado.futuras_de_serie(p_elegida public.sesiones, p_incluir_excepciones boolean)
returns setof public.sesiones
language sql
security definer
set search_path = ''
as $$
  select * from public.sesiones s
  where s.serie_id = p_elegida.serie_id
    and s.inicio >= p_elegida.inicio
    and s.inicio > now()
    and (s.id = p_elegida.id or p_incluir_excepciones or not s.excepcion)
  order by s.inicio, s.id
  for update
$$;

-- Solo el último cambio, con los mismos parámetros y autor, se puede repetir.
create function privado.es_reintento_sesion(
  p_sesion uuid, p_accion text, p_alcance text, p_motivo text, p_actor uuid
)
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce((
    select h.accion = p_accion and h.alcance = p_alcance
      and h.motivo is not distinct from p_motivo and h.actor = p_actor
    from public.sesion_historial h
    where h.sesion_id = p_sesion
    order by h.id desc limit 1
  ), false)
$$;

revoke all on function privado.sesion_para_cambio(uuid, integer),
  privado.futuras_de_serie(public.sesiones, boolean),
  privado.es_reintento_sesion(uuid, text, text, text, uuid) from public, anon, authenticated;

-- Cambia fecha, hora, duración, cancha, responsable o título. Con alcance
-- `una`, cambia solo esa sesión (y puede moverla de día). Con `futuras`, aplica
-- hora, duración, cancha, responsable y título a esa sesión y a las siguientes
-- programadas de la serie, cada una en su propio día; las excepciones, las
-- canceladas y las anteriores no cambian. Devuelve cuántas sesiones cambió.
create function public.admin_modificar_sesion(
  p_sesion uuid, p_version integer, p_alcance text, p_fecha date, p_hora time, p_duracion integer,
  p_cancha uuid, p_entrenador uuid, p_titulo text, p_motivo text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_elegida public.sesiones;
  v_fila public.sesiones;
  v_nueva public.sesiones;
  v_titulo text;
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
  v_titulo := privado.validar_horario(v_elegida.tipo, p_titulo, p_duracion);
  v_inicio := privado.hora_quito(p_fecha, p_hora);

  if v_elegida.version <> p_version then
    if v_elegida.version - 1 = p_version
      and privado.es_reintento_sesion(p_sesion, 'modificar', p_alcance, v_motivo, v_actor)
      and v_elegida.inicio = v_inicio and v_elegida.fin = v_inicio + make_interval(mins => p_duracion)
      and v_elegida.cancha_id = p_cancha and v_elegida.entrenador_id = p_entrenador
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
    if p_fecha <> (v_elegida.inicio at time zone 'America/Guayaquil')::date then
      raise exception 'Para cambiar el día, modifica solo esta fecha.' using errcode = 'P0001';
    end if;
  end if;
  perform privado.exigir_recursos_activos(p_cancha, p_entrenador);

  for v_fila in
    select * from privado.futuras_de_serie(v_elegida, false) where p_alcance = 'futuras' and estado = 'programada'
    union all
    select (v_elegida).* where p_alcance = 'una'
  loop
    v_nueva := v_fila;
    v_nueva.inicio := privado.hora_quito((v_fila.inicio at time zone 'America/Guayaquil')::date, p_hora);
    if p_alcance = 'una' then
      v_nueva.inicio := v_inicio;
    end if;
    v_nueva.fin := v_nueva.inicio + make_interval(mins => p_duracion);
    v_nueva.cancha_id := p_cancha;
    v_nueva.entrenador_id := p_entrenador;
    v_nueva.titulo := v_titulo;
    if privado.instantanea_sesion(v_nueva) = privado.instantanea_sesion(v_fila) then
      continue;
    end if;
    update public.sesiones set
      inicio = v_nueva.inicio, fin = v_nueva.fin, cancha_id = p_cancha, entrenador_id = p_entrenador, titulo = v_titulo,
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

-- Cancela esa sesión o esa y las siguientes de la serie que no empezaron,
-- incluidas las excepciones. El motivo es visible para las familias.
create function public.admin_cancelar_sesion(p_sesion uuid, p_version integer, p_alcance text, p_motivo text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- Deshace la cancelación de una sesión que aún no empezó.
create function public.admin_restaurar_sesion(p_sesion uuid, p_version integer, p_motivo text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

revoke all on function
  public.admin_crear_cancha(uuid, text), public.admin_crear_entrenador(uuid, text),
  public.admin_archivar_cancha(uuid, boolean), public.admin_archivar_entrenador(uuid, boolean),
  public.admin_programar_actividad(uuid, text, uuid, text, date, time, integer, uuid, uuid, date, smallint[]),
  public.admin_modificar_sesion(uuid, integer, text, date, time, integer, uuid, uuid, text, text),
  public.admin_cancelar_sesion(uuid, integer, text, text),
  public.admin_restaurar_sesion(uuid, integer, text)
from public, anon, authenticated;
grant execute on function
  public.admin_crear_cancha(uuid, text), public.admin_crear_entrenador(uuid, text),
  public.admin_archivar_cancha(uuid, boolean), public.admin_archivar_entrenador(uuid, boolean),
  public.admin_programar_actividad(uuid, text, uuid, text, date, time, integer, uuid, uuid, date, smallint[]),
  public.admin_modificar_sesion(uuid, integer, text, date, time, integer, uuid, uuid, text, text),
  public.admin_cancelar_sesion(uuid, integer, text, text),
  public.admin_restaurar_sesion(uuid, integer, text)
to authenticated;

-- ─── Lectura del calendario ────────────────────────────────────────────────

-- Agenda de un rango de días de Quito para quien llama: la administración ve
-- todo; un responsable, sus sesiones; una familia, las de los grupos actuales de
-- sus alumnos, con los nombres de esos alumnos. Las tres reglas coinciden con
-- las políticas de `sesiones`. Sin rol, no devuelve filas.
create function public.calendario_visible(p_desde date, p_hasta date)
returns table (
  id uuid, serie_id uuid, tipo text, titulo text, inicio timestamptz, fin timestamptz,
  estado text, motivo_cancelacion text, excepcion boolean, version integer, cambiada boolean,
  grupo_id uuid, grupo text, categoria text, cancha_id uuid, cancha text, entrenador_id uuid, entrenador text,
  alumnos text[]
)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_admin boolean := privado.es_administrador();
  v_entrenador uuid := privado.entrenador_del_usuario();
begin
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta > p_desde + 62 then
    raise exception 'Elige un rango de hasta 62 días.' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.serie_id, s.tipo, s.titulo, s.inicio, s.fin, s.estado, s.motivo_cancelacion, s.excepcion, s.version,
    exists (select 1 from public.sesion_historial h where h.sesion_id = s.id and h.nuevo is distinct from h.anterior and h.accion <> 'programar'),
    g.id, g.nombre, c.nombre, ca.id, ca.nombre, e.id, e.nombre,
    case when v_admin or s.entrenador_id is not distinct from v_entrenador then null else (
      select array_agg(a.nombres || ' ' || a.apellidos order by a.nombres)
      from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      join public.matriculas m on m.alumno_id = a.id and m.fecha_baja is null
      join public.asignaciones_grupo ag on ag.matricula_id = m.id and ag.grupo_id = s.grupo_id
        and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
      where fa.familia_id in (select privado.familias_vigentes_del_usuario())
        and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    ) end
  from public.sesiones s
  join public.grupos g on g.id = s.grupo_id
  join public.categorias c on c.id = g.categoria_id
  join public.canchas ca on ca.id = s.cancha_id
  join public.entrenadores e on e.id = s.entrenador_id
  where s.inicio >= privado.hora_quito(p_desde, '00:00')
    and s.inicio < privado.hora_quito(p_hasta + 1, '00:00')
    and (v_admin
      or s.entrenador_id = v_entrenador
      or s.grupo_id in (select privado.grupos_familiares_del_usuario()))
  order by s.inicio, g.nombre, s.id;
end;
$$;

revoke all on function public.calendario_visible(date, date) from public, anon;
grant execute on function public.calendario_visible(date, date) to authenticated;
