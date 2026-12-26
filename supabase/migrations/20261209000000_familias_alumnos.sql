-- T002: cuentas familiares, alumnos y vínculos con aislamiento por RLS.
-- Una cuenta familiar puede tener varios representantes y varios alumnos.
-- Un vínculo da acceso entre vigente_desde y revocado_en; revocar conserva el historial.
-- Archivar una familia corta el acceso a la familia, sus vínculos y sus alumnos.

create table public.familias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) > 0),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create table public.familia_miembros (
  familia_id uuid not null references public.familias (id),
  user_id uuid not null references auth.users (id),
  vigente_desde timestamptz not null default now(),
  revocado_en timestamptz,
  primary key (familia_id, user_id),
  check (revocado_en is null or revocado_en >= vigente_desde)
);

create index familia_miembros_user_idx on public.familia_miembros (user_id);

create table public.alumnos (
  id uuid primary key default gen_random_uuid(),
  nombres text not null check (length(trim(nombres)) > 0),
  apellidos text not null check (length(trim(apellidos)) > 0),
  categoria text not null,
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create table public.familia_alumnos (
  familia_id uuid not null references public.familias (id),
  alumno_id uuid not null references public.alumnos (id),
  vigente_desde timestamptz not null default now(),
  revocado_en timestamptz,
  primary key (familia_id, alumno_id),
  check (revocado_en is null or revocado_en >= vigente_desde)
);

create index familia_alumnos_alumno_idx on public.familia_alumnos (alumno_id);

alter table public.familias enable row level security;
alter table public.familia_miembros enable row level security;
alter table public.alumnos enable row level security;
alter table public.familia_alumnos enable row level security;

-- Sin acceso para sesiones ausentes. Las familias solo leen; la administración
-- de cuentas y matrículas queda fuera de T002.
revoke all on public.familias, public.familia_miembros, public.alumnos, public.familia_alumnos from anon, authenticated;
grant select on public.familias, public.familia_miembros, public.alumnos, public.familia_alumnos to authenticated;

-- Un vínculo está vigente si ya empezó y aún no llegó su revocación.
create function public.vinculo_vigente(desde timestamptz, hasta timestamptz)
returns boolean
language sql stable
set search_path = ''
as $$ select desde <= now() and (hasta is null or hasta > now()) $$;

revoke all on function public.vinculo_vigente(timestamptz, timestamptz) from public, anon;
grant execute on function public.vinculo_vigente(timestamptz, timestamptz) to authenticated;

-- Familias a las que el usuario actual pertenece hoy: membresía vigente y familia sin archivar.
-- Esquema no expuesto por la API; security definer evita la recursión entre políticas.
create schema privado;
revoke all on schema privado from public;
grant usage on schema privado to authenticated;

create function privado.familias_vigentes_del_usuario()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select fm.familia_id
  from public.familia_miembros fm
  join public.familias f on f.id = fm.familia_id
  where fm.user_id = (select auth.uid())
    and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)
    and f.archivado_en is null
$$;

revoke all on function privado.familias_vigentes_del_usuario() from public, anon;
grant execute on function privado.familias_vigentes_del_usuario() to authenticated;

create policy "miembro ve sus vínculos vigentes"
  on public.familia_miembros for select to authenticated
  using (
    user_id = (select auth.uid())
    and familia_id in (select privado.familias_vigentes_del_usuario())
  );

create policy "miembro ve su familia"
  on public.familias for select to authenticated
  using (id in (select privado.familias_vigentes_del_usuario()));

create policy "miembro ve los vínculos vigentes de su familia"
  on public.familia_alumnos for select to authenticated
  using (
    public.vinculo_vigente(vigente_desde, revocado_en)
    and familia_id in (select privado.familias_vigentes_del_usuario())
  );

-- Depende de la política de familia_alumnos: solo cuenta vínculos vigentes de familias vigentes.
create policy "miembro ve los alumnos vinculados"
  on public.alumnos for select to authenticated
  using (
    archivado_en is null
    and exists (
      select 1 from public.familia_alumnos fa
      where fa.alumno_id = alumnos.id
    )
  );
