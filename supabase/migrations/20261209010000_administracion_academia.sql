-- T003: base administrativa de academia.
-- Administración de prueba, sede, categorías y grupos editables, matrícula con
-- historial de grupo, vínculo familiar y archivo/restauración de alumnos.
--
-- Lecturas: RLS. La administración lee todo; las familias conservan las
-- políticas de T002 y además leen el catálogo de categorías.
-- Escrituras: solo mediante funciones `admin_*`. Cada una verifica que quien
-- llama es administrador vigente, valida los datos, escribe de forma atómica y
-- deja constancia en `registro_cambios`. Las tablas no conceden insert, update
-- ni delete a `anon` ni a `authenticated`.

-- Personas con capacidad administrativa. El alta la hace el club; no hay
-- función para concederse permisos a sí mismo.
create table public.administradores (
  user_id uuid primary key references auth.users (id),
  vigente_desde timestamptz not null default now(),
  revocado_en timestamptz,
  creado_en timestamptz not null default now(),
  check (revocado_en is null or revocado_en >= vigente_desde)
);

create table public.sedes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique check (length(trim(nombre)) > 0),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create table public.categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  orden integer not null default 0,
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create unique index categorias_nombre_idx on public.categorias (lower(nombre));

create table public.grupos (
  id uuid primary key default gen_random_uuid(),
  sede_id uuid not null references public.sedes (id),
  categoria_id uuid not null references public.categorias (id),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create unique index grupos_nombre_idx on public.grupos (sede_id, lower(nombre));
create index grupos_categoria_idx on public.grupos (categoria_id);

-- Matrícula del alumno en una sede. Una sola matrícula abierta por alumno y sede.
create table public.matriculas (
  id uuid primary key default gen_random_uuid(),
  alumno_id uuid not null references public.alumnos (id),
  sede_id uuid not null references public.sedes (id),
  fecha_alta timestamptz not null default now(),
  fecha_baja timestamptz,
  creado_por uuid references auth.users (id),
  check (fecha_baja is null or fecha_baja >= fecha_alta)
);

create unique index matriculas_abierta_idx on public.matriculas (alumno_id, sede_id) where fecha_baja is null;

-- Historial de grupos de una matrícula. Cambiar de grupo cierra la asignación
-- vigente y abre otra; ninguna se borra. El modelo admite varios grupos, pero
-- solo un grupo principal vigente.
create table public.asignaciones_grupo (
  id uuid primary key default gen_random_uuid(),
  matricula_id uuid not null references public.matriculas (id),
  grupo_id uuid not null references public.grupos (id),
  principal boolean not null default true,
  vigente_desde timestamptz not null default now(),
  vigente_hasta timestamptz,
  creado_por uuid references auth.users (id),
  check (vigente_hasta is null or vigente_hasta >= vigente_desde)
);

create unique index asignaciones_principal_vigente_idx
  on public.asignaciones_grupo (matricula_id) where principal and vigente_hasta is null;
create index asignaciones_grupo_idx on public.asignaciones_grupo (grupo_id) where vigente_hasta is null;

-- Registro de cambios administrativos: quién, cuándo, qué y con qué datos.
create table public.registro_cambios (
  id bigint generated always as identity primary key,
  entidad text not null,
  entidad_id uuid not null,
  alumno_id uuid references public.alumnos (id),
  accion text not null,
  detalle jsonb not null default '{}',
  actor uuid not null references auth.users (id),
  creado_en timestamptz not null default now()
);

create index registro_cambios_alumno_idx on public.registro_cambios (alumno_id, creado_en);

-- Categoría como referencia estable en lugar de texto libre. Las once
-- categorías confirmadas por el club son valores iniciales editables. Si una
-- base ya tiene alumnos con otra categoría, se conserva como categoría propia.
-- T002 admitía cualquier texto: se normalizan espacios, se recorta a 80
-- caracteres y un texto vacío pasa a «Sin categoría».
create function privado.nombre_categoria_heredada(valor text)
returns text
language sql immutable
set search_path = ''
as $$
  select coalesce(nullif(trim(left(regexp_replace(trim(coalesce(valor, '')), '\s+', ' ', 'g'), 80)), ''), 'Sin categoría')
$$;

insert into public.categorias (nombre, orden) values
  ('Sub 10 masculino', 10), ('Sub 10 femenino', 11),
  ('Sub 11 masculino', 20), ('Sub 11 femenino', 21),
  ('Sub 12 masculino', 30), ('Sub 12 femenino', 31),
  ('Sub 13 masculino', 40),
  ('Sub 14 masculino', 50), ('Sub 14 femenino', 51),
  ('Sub 15 masculino', 60),
  ('Sub 17 masculino', 70);

insert into public.categorias (nombre, orden)
select distinct on (lower(n.nombre)) n.nombre, 100
from public.alumnos a
cross join lateral (select privado.nombre_categoria_heredada(a.categoria) as nombre) n
where not exists (select 1 from public.categorias c where lower(c.nombre) = lower(n.nombre))
order by lower(n.nombre), n.nombre;

alter table public.alumnos add column categoria_id uuid references public.categorias (id);
update public.alumnos a set categoria_id = c.id
from public.categorias c where lower(c.nombre) = lower(privado.nombre_categoria_heredada(a.categoria));
alter table public.alumnos alter column categoria_id set not null;
alter table public.alumnos add column actualizado_en timestamptz;
create index alumnos_categoria_idx on public.alumnos (categoria_id);
drop function privado.nombre_categoria_heredada(text);

-- Transición: la versión desplegada 75729f1 lee alumnos.categoria. La columna
-- se mantiene como copia del nombre de la categoría hasta que ningún despliegue
-- la consulte; entonces se eliminará en una migración posterior.
comment on column public.alumnos.categoria is
  'Obsoleta: copia de categorias.nombre para la versión 75729f1. Usar categoria_id.';

create function privado.copiar_nombre_categoria()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.categoria := (select nombre from public.categorias where id = new.categoria_id);
  return new;
end;
$$;

create trigger alumnos_categoria_heredada
  before insert or update of categoria_id on public.alumnos
  for each row execute function privado.copiar_nombre_categoria();

create function privado.propagar_nombre_categoria()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.alumnos set categoria = new.nombre where categoria_id = new.id;
  return null;
end;
$$;

create trigger categorias_nombre_heredado
  after update of nombre on public.categorias
  for each row when (old.nombre is distinct from new.nombre)
  execute function privado.propagar_nombre_categoria();

revoke all on function privado.copiar_nombre_categoria(), privado.propagar_nombre_categoria() from public, anon, authenticated;

insert into public.sedes (nombre) values ('Puembo');

-- Permisos de tabla: solo lectura; RLS decide las filas.
alter table public.administradores enable row level security;
alter table public.sedes enable row level security;
alter table public.categorias enable row level security;
alter table public.grupos enable row level security;
alter table public.matriculas enable row level security;
alter table public.asignaciones_grupo enable row level security;
alter table public.registro_cambios enable row level security;

revoke all on public.administradores, public.sedes, public.categorias, public.grupos,
  public.matriculas, public.asignaciones_grupo, public.registro_cambios from anon, authenticated;
grant select on public.administradores, public.sedes, public.categorias, public.grupos,
  public.matriculas, public.asignaciones_grupo, public.registro_cambios to authenticated;

-- Administrador vigente. Esquema no expuesto; security definer evita depender
-- de las políticas de `administradores`.
create function privado.es_administrador()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.administradores a
    where a.user_id = (select auth.uid())
      and public.vinculo_vigente(a.vigente_desde, a.revocado_en)
  )
$$;

revoke all on function privado.es_administrador() from public, anon;
grant execute on function privado.es_administrador() to authenticated;

-- La aplicación pregunta por el rol de la sesión actual; no revela el de otros.
create function public.es_administrador()
returns boolean
language sql stable
set search_path = ''
as $$ select privado.es_administrador() $$;

revoke all on function public.es_administrador() from public, anon;
grant execute on function public.es_administrador() to authenticated;

create policy "administrador ve su registro"
  on public.administradores for select to authenticated
  using (user_id = (select auth.uid()) and (select privado.es_administrador()));

create policy "administración lee sedes" on public.sedes for select to authenticated
  using ((select privado.es_administrador()));
create policy "cuentas leen categorías" on public.categorias for select to authenticated
  using (true);
create policy "administración lee grupos" on public.grupos for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee matrículas" on public.matriculas for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee asignaciones" on public.asignaciones_grupo for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee el registro" on public.registro_cambios for select to authenticated
  using ((select privado.es_administrador()));

-- Las políticas familiares de T002 se mantienen; se añaden lecturas administrativas.
create policy "administración lee familias" on public.familias for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee alumnos" on public.alumnos for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee vínculos" on public.familia_alumnos for select to authenticated
  using ((select privado.es_administrador()));

-- Utilidades internas de las funciones administrativas.
create function privado.exigir_administrador()
returns uuid
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not privado.es_administrador() then
    raise exception 'Esta cuenta no tiene permisos de administración.' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

create function privado.texto_requerido(valor text, campo text, maximo integer default 80)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  limpio text := regexp_replace(trim(coalesce(valor, '')), '\s+', ' ', 'g');
begin
  if limpio = '' then
    raise exception 'Escribe %.', campo using errcode = 'P0001';
  end if;
  if length(limpio) > maximo then
    raise exception 'Usa como máximo % caracteres en %.', maximo, campo using errcode = 'P0001';
  end if;
  return limpio;
end;
$$;

-- Bloquea el alumno y exige que exista y no esté archivado.
create function privado.alumno_activo_para_cambio(p_alumno uuid)
returns public.alumnos
language plpgsql
security definer
set search_path = ''
as $$
declare
  fila public.alumnos;
begin
  select * into fila from public.alumnos where id = p_alumno for update;
  if not found then
    raise exception 'No existe ese alumno.' using errcode = 'P0001';
  end if;
  if fila.archivado_en is not null then
    raise exception 'El alumno está archivado. Restáuralo antes de modificarlo.' using errcode = 'P0001';
  end if;
  return fila;
end;
$$;

-- Bloqueo compartido: un archivo simultáneo de la categoría espera a que termine
-- la operación que la usa, y viceversa.
create function privado.exigir_categoria_activa(p_categoria uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform 1 from public.categorias where id = p_categoria for share;
  if not exists (select 1 from public.categorias where id = p_categoria and archivado_en is null) then
    raise exception 'Elige una categoría activa.' using errcode = 'P0001';
  end if;
end;
$$;

create function privado.registrar(p_entidad text, p_entidad_id uuid, p_alumno uuid, p_accion text, p_detalle jsonb, p_actor uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.registro_cambios (entidad, entidad_id, alumno_id, accion, detalle, actor)
  values (p_entidad, p_entidad_id, p_alumno, p_accion, coalesce(p_detalle, '{}'), p_actor)
$$;

revoke all on function privado.exigir_administrador(), privado.texto_requerido(text, text, integer),
  privado.alumno_activo_para_cambio(uuid), privado.exigir_categoria_activa(uuid),
  privado.registrar(text, uuid, uuid, text, jsonb, uuid) from public, anon, authenticated;

-- Matricula en Puembo si hace falta y asigna el grupo principal. Si ya tiene
-- otro grupo vigente, lo cierra en el mismo instante: así queda el historial.
create function privado.asignar_grupo(p_alumno uuid, p_grupo uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grupo public.grupos;
  v_matricula uuid;
  v_actual public.asignaciones_grupo;
begin
  -- Bloqueo compartido del grupo: un archivo simultáneo espera a que esta
  -- asignación termine y entonces ve al alumno; si el archivo va primero, esta
  -- lectura espera y ve el grupo archivado.
  select * into v_grupo from public.grupos where id = p_grupo for share;
  if not found or v_grupo.archivado_en is not null then
    raise exception 'Elige un grupo activo.' using errcode = 'P0001';
  end if;

  select id into v_matricula from public.matriculas
  where alumno_id = p_alumno and sede_id = v_grupo.sede_id and fecha_baja is null
  for update;
  if v_matricula is null then
    insert into public.matriculas (alumno_id, sede_id, creado_por)
    values (p_alumno, v_grupo.sede_id, p_actor)
    returning id into v_matricula;
    perform privado.registrar('matricula', v_matricula, p_alumno, 'matricular',
      jsonb_build_object('sede_id', v_grupo.sede_id), p_actor);
  end if;

  select * into v_actual from public.asignaciones_grupo
  where matricula_id = v_matricula and principal and vigente_hasta is null
  for update;
  if found then
    if v_actual.grupo_id = p_grupo then
      raise exception 'El alumno ya está en ese grupo.' using errcode = 'P0001';
    end if;
    update public.asignaciones_grupo set vigente_hasta = now() where id = v_actual.id;
  end if;

  insert into public.asignaciones_grupo (matricula_id, grupo_id, creado_por)
  values (v_matricula, p_grupo, p_actor);
  perform privado.registrar('matricula', v_matricula, p_alumno, 'asignar_grupo',
    jsonb_build_object('desde', v_actual.grupo_id, 'hasta', p_grupo), p_actor);
end;
$$;

create function privado.vincular_familia(p_alumno uuid, p_familia uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function privado.asignar_grupo(uuid, uuid, uuid), privado.vincular_familia(uuid, uuid, uuid)
  from public, anon, authenticated;

-- Funciones expuestas a la aplicación.

create function public.admin_crear_alumno(
  p_nombres text, p_apellidos text, p_categoria uuid, p_familia uuid default null, p_grupo uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombres text := privado.texto_requerido(p_nombres, 'los nombres');
  v_apellidos text := privado.texto_requerido(p_apellidos, 'los apellidos');
  v_id uuid;
begin
  perform privado.exigir_categoria_activa(p_categoria);
  insert into public.alumnos (nombres, apellidos, categoria_id)
  values (v_nombres, v_apellidos, p_categoria)
  returning id into v_id;
  perform privado.registrar('alumno', v_id, v_id, 'crear',
    jsonb_build_object('nombres', v_nombres, 'apellidos', v_apellidos, 'categoria_id', p_categoria), v_actor);
  if p_familia is not null then
    perform privado.vincular_familia(v_id, p_familia, v_actor);
  end if;
  if p_grupo is not null then
    perform privado.asignar_grupo(v_id, p_grupo, v_actor);
  end if;
  return v_id;
end;
$$;

create function public.admin_corregir_alumno(p_alumno uuid, p_nombres text, p_apellidos text, p_categoria uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

create function public.admin_asignar_grupo(p_alumno uuid, p_grupo uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  perform privado.alumno_activo_para_cambio(p_alumno);
  perform privado.asignar_grupo(p_alumno, p_grupo, v_actor);
end;
$$;

create function public.admin_vincular_familia(p_alumno uuid, p_familia uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  perform privado.alumno_activo_para_cambio(p_alumno);
  perform privado.vincular_familia(p_alumno, p_familia, v_actor);
end;
$$;

-- Desvincular revoca el vínculo desde ahora y conserva el registro.
create function public.admin_desvincular_familia(p_alumno uuid, p_familia uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- Archivar oculta al alumno a las familias sin borrar matrícula, vínculos ni historial.
create function public.admin_archivar_alumno(p_alumno uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

create function public.admin_guardar_categoria(p_id uuid, p_nombre text, p_orden integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la categoría');
  v_antes public.categorias;
  v_id uuid;
begin
  if exists (select 1 from public.categorias where lower(nombre) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe una categoría con ese nombre.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.categorias (nombre, orden) values (v_nombre, coalesce(p_orden, 0)) returning id into v_id;
    perform privado.registrar('categoria', v_id, null, 'crear',
      jsonb_build_object('nombre', v_nombre, 'orden', coalesce(p_orden, 0)), v_actor);
  else
    select * into v_antes from public.categorias where id = p_id for update;
    if not found then
      raise exception 'No existe esa categoría.' using errcode = 'P0001';
    end if;
    update public.categorias set nombre = v_nombre, orden = coalesce(p_orden, orden) where id = p_id;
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

create function public.admin_archivar_categoria(p_id uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  perform 1 from public.categorias where id = p_id for update;
  if p_archivar and exists (select 1 from public.grupos where categoria_id = p_id and archivado_en is null) then
    raise exception 'Archiva o mueve primero los grupos activos de esta categoría.' using errcode = 'P0001';
  end if;
  update public.categorias set archivado_en = case when p_archivar then now() end
  where id = p_id and (archivado_en is null) = p_archivar;
  if not found then
    raise exception 'La categoría no existe o ya tiene ese estado.' using errcode = 'P0001';
  end if;
  perform privado.registrar('categoria', p_id, null, case when p_archivar then 'archivar' else 'restaurar' end, '{}', v_actor);
end;
$$;

create function public.admin_guardar_grupo(p_id uuid, p_categoria uuid, p_nombre text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre del grupo');
  v_sede uuid;
  v_antes public.grupos;
  v_id uuid;
begin
  perform privado.exigir_categoria_activa(p_categoria);
  if p_id is null then
    -- Piloto de una sede: los grupos nuevos pertenecen a Puembo.
    select id into v_sede from public.sedes where nombre = 'Puembo' and archivado_en is null;
  else
    select * into v_antes from public.grupos where id = p_id for update;
    if not found then
      raise exception 'No existe ese grupo.' using errcode = 'P0001';
    end if;
    v_sede := v_antes.sede_id;
  end if;
  if exists (select 1 from public.grupos where sede_id = v_sede and lower(nombre) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe un grupo con ese nombre en la sede.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.grupos (sede_id, categoria_id, nombre) values (v_sede, p_categoria, v_nombre) returning id into v_id;
    perform privado.registrar('grupo', v_id, null, 'crear',
      jsonb_build_object('nombre', v_nombre, 'categoria_id', p_categoria), v_actor);
  else
    update public.grupos set nombre = v_nombre, categoria_id = p_categoria where id = p_id;
    v_id := p_id;
    perform privado.registrar('grupo', v_id, null, 'corregir',
      jsonb_build_object(
        'antes', jsonb_build_object('nombre', v_antes.nombre, 'categoria_id', v_antes.categoria_id),
        'despues', jsonb_build_object('nombre', v_nombre, 'categoria_id', p_categoria)),
      v_actor);
  end if;
  return v_id;
end;
$$;

create function public.admin_archivar_grupo(p_id uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_categoria_archivada_en timestamptz;
begin
  -- Bloqueo exclusivo antes de comprobar: coordina con privado.asignar_grupo.
  perform 1 from public.grupos where id = p_id for update;
  if p_archivar and exists (
    select 1 from public.asignaciones_grupo ag
    join public.matriculas m on m.id = ag.matricula_id
    where ag.grupo_id = p_id and ag.vigente_hasta is null and m.fecha_baja is null
  ) then
    raise exception 'El grupo tiene alumnos. Muévelos a otro grupo antes de archivarlo.' using errcode = 'P0001';
  end if;
  if not p_archivar then
    -- Bloquear la categoría aunque esté activa: su archivo comprueba los grupos
    -- mientras mantiene un bloqueo exclusivo sobre esta misma fila.
    select c.archivado_en into v_categoria_archivada_en
    from public.grupos g join public.categorias c on c.id = g.categoria_id
    where g.id = p_id
    for share of c;
    if v_categoria_archivada_en is not null then
      raise exception 'Restaura primero la categoría del grupo.' using errcode = 'P0001';
    end if;
  end if;
  update public.grupos set archivado_en = case when p_archivar then now() end
  where id = p_id and (archivado_en is null) = p_archivar;
  if not found then
    raise exception 'El grupo no existe o ya tiene ese estado.' using errcode = 'P0001';
  end if;
  perform privado.registrar('grupo', p_id, null, case when p_archivar then 'archivar' else 'restaurar' end, '{}', v_actor);
end;
$$;

revoke all on function
  public.admin_crear_alumno(text, text, uuid, uuid, uuid),
  public.admin_corregir_alumno(uuid, text, text, uuid),
  public.admin_asignar_grupo(uuid, uuid),
  public.admin_vincular_familia(uuid, uuid),
  public.admin_desvincular_familia(uuid, uuid),
  public.admin_archivar_alumno(uuid, boolean),
  public.admin_guardar_categoria(uuid, text, integer),
  public.admin_archivar_categoria(uuid, boolean),
  public.admin_guardar_grupo(uuid, uuid, text),
  public.admin_archivar_grupo(uuid, boolean)
from public, anon;

grant execute on function
  public.admin_crear_alumno(text, text, uuid, uuid, uuid),
  public.admin_corregir_alumno(uuid, text, text, uuid),
  public.admin_asignar_grupo(uuid, uuid),
  public.admin_vincular_familia(uuid, uuid),
  public.admin_desvincular_familia(uuid, uuid),
  public.admin_archivar_alumno(uuid, boolean),
  public.admin_guardar_categoria(uuid, text, integer),
  public.admin_archivar_categoria(uuid, boolean),
  public.admin_guardar_grupo(uuid, uuid, text),
  public.admin_archivar_grupo(uuid, boolean)
to authenticated;
