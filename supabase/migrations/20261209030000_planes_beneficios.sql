-- T005: planes, tarifas y beneficios de academia. Sin cargos ni cobros.
--
-- Plan: lo que se contrata (mensualidad o servicio adicional) y su
-- periodicidad. Tarifa: importe en centavos de USD con fecha de inicio; una
-- tarifa rige hasta que empieza la siguiente. Las tarifas no se editan: se
-- programa otra y una futura se puede anular con motivo.
-- Plan de la matrícula: qué plan tiene el alumno y entre qué fechas.
-- Beneficio: beca, descuento de hermanos, acuerdo o excepción individual con
-- motivo y fechas. Plan y beneficios cuelgan de la matrícula, no del grupo: un
-- cambio de grupo no los modifica.
-- Reglas de cobro no confirmadas (porcentajes de hermanos y acumulación): se
-- guardan como configuración y ninguna función las aplica.
--
-- Lecturas: solo la administración, mediante RLS. Escrituras: solo funciones
-- `admin_*`, que verifican el rol en la base, bloquean filas y registran el
-- cambio. Las fechas de vigencia son días en la hora de Quito; los finales son
-- inclusivos.

create extension if not exists btree_gist with schema extensions;

-- Día actual en Quito: las vigencias se expresan en días del club.
create function privado.hoy()
returns date
language sql stable
set search_path = ''
as $$ select (now() at time zone 'America/Guayaquil')::date $$;

revoke all on function privado.hoy() from public, anon, authenticated;

create table public.planes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  tipo text not null check (tipo in ('mensualidad', 'servicio')),
  -- «sin_confirmar»: el club aún no fijó la frecuencia (bus).
  periodicidad text not null check (periodicidad in ('mensual', 'semanal', 'unica', 'sin_confirmar')),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create unique index planes_nombre_idx on public.planes (lower(nombre));

create table public.tarifas (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.planes (id),
  importe_centavos integer not null check (importe_centavos > 0 and importe_centavos <= 10000000),
  moneda text not null default 'USD' check (moneda = 'USD'),
  vigente_desde date not null,
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  anulada_en timestamptz,
  anulada_por uuid references auth.users (id),
  motivo_anulacion text,
  check ((anulada_en is null) = (motivo_anulacion is null) and (anulada_en is null) = (anulada_por is null))
);

-- Una sola tarifa válida por plan y día de inicio.
create unique index tarifas_plan_desde_idx on public.tarifas (plan_id, vigente_desde) where anulada_en is null;

create table public.matricula_planes (
  id uuid primary key default gen_random_uuid(),
  matricula_id uuid not null references public.matriculas (id),
  plan_id uuid not null references public.planes (id),
  vigente_desde date not null,
  vigente_hasta date,
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por uuid references auth.users (id),
  motivo_anulacion text,
  check (vigente_hasta is null or vigente_hasta >= vigente_desde),
  check ((anulado_en is null) = (motivo_anulacion is null) and (anulado_en is null) = (anulado_por is null)),
  unique (id, matricula_id, plan_id),
  -- El mismo plan no se solapa consigo mismo en una matrícula.
  exclude using gist (
    matricula_id with =, plan_id with =, daterange(vigente_desde, vigente_hasta, '[]') with &&
  ) where (anulado_en is null)
);

create index matricula_planes_plan_idx on public.matricula_planes (plan_id) where anulado_en is null;

create table public.beneficios (
  id uuid primary key default gen_random_uuid(),
  asignacion_id uuid not null,
  matricula_id uuid not null,
  plan_id uuid not null,
  tipo text not null check (tipo in ('beca', 'hermanos', 'acuerdo', 'excepcion')),
  -- porcentaje: descuento sobre la tarifa; descuento: importe fijo que se resta;
  -- precio: importe acordado que sustituye a la tarifa.
  modalidad text not null check (modalidad in ('porcentaje', 'descuento', 'precio')),
  porcentaje smallint check (porcentaje between 1 and 100),
  importe_centavos integer check (importe_centavos between 0 and 10000000),
  motivo text not null check (length(trim(motivo)) between 1 and 300),
  vigente_desde date not null,
  vigente_hasta date,
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por uuid references auth.users (id),
  motivo_anulacion text,
  foreign key (asignacion_id, matricula_id, plan_id)
    references public.matricula_planes (id, matricula_id, plan_id),
  check (vigente_hasta is null or vigente_hasta >= vigente_desde),
  check ((anulado_en is null) = (motivo_anulacion is null) and (anulado_en is null) = (anulado_por is null)),
  check (
    (modalidad = 'porcentaje' and porcentaje is not null and importe_centavos is null)
    or (modalidad = 'descuento' and porcentaje is null and importe_centavos > 0)
    or (modalidad = 'precio' and porcentaje is null and importe_centavos is not null)
  )
);

create index beneficios_matricula_idx on public.beneficios (matricula_id);
create index beneficios_asignacion_idx on public.beneficios (asignacion_id);

-- Reglas económicas pendientes de confirmar con el club. Se pueden anotar, pero
-- ninguna función las lee para calcular importes ni crear beneficios.
create table public.reglas_cobro (
  clave text primary key check (clave in ('descuento_segundo_hermano', 'descuento_tercer_hermano', 'acumulacion_beneficios')),
  id uuid not null unique default gen_random_uuid(),
  porcentaje smallint check (porcentaje between 0 and 100),
  opcion text check (opcion in ('no_acumula', 'acumula')),
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id),
  check (clave = 'acumulacion_beneficios' or opcion is null),
  check (clave <> 'acumulacion_beneficios' or porcentaje is null)
);

insert into public.reglas_cobro (clave) values
  ('descuento_segundo_hermano'), ('descuento_tercer_hermano'), ('acumulacion_beneficios');

-- Valores iniciales confirmados en SPEC, editables: USD 60 Sub 10-12, USD 90
-- categorías superiores y bus USD 20 con frecuencia por confirmar.
with nuevos (nombre, tipo, periodicidad, importe) as (
  values
    ('Mensualidad Sub 10 a Sub 12', 'mensualidad', 'mensual', 6000),
    ('Mensualidad Sub 13 a Sub 17', 'mensualidad', 'mensual', 9000),
    ('Bus', 'servicio', 'sin_confirmar', 2000)
), planes_creados as (
  insert into public.planes (nombre, tipo, periodicidad)
  select nombre, tipo, periodicidad from nuevos
  returning id, nombre
)
insert into public.tarifas (plan_id, importe_centavos, vigente_desde)
select p.id, n.importe, privado.hoy()
from planes_creados p join nuevos n on n.nombre = p.nombre;

alter table public.planes enable row level security;
alter table public.tarifas enable row level security;
alter table public.matricula_planes enable row level security;
alter table public.beneficios enable row level security;
alter table public.reglas_cobro enable row level security;

revoke all on public.planes, public.tarifas, public.matricula_planes, public.beneficios, public.reglas_cobro
  from anon, authenticated;
grant select on public.planes, public.tarifas, public.matricula_planes, public.beneficios, public.reglas_cobro
  to authenticated;

-- Las familias no leen precios ni acuerdos en esta entrega (D011).
create policy "administración lee planes" on public.planes for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee tarifas" on public.tarifas for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee planes de matrícula" on public.matricula_planes for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee beneficios" on public.beneficios for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee reglas de cobro" on public.reglas_cobro for select to authenticated
  using ((select privado.es_administrador()));

-- Tarifa que rige un plan en una fecha: la última no anulada que ya empezó.
-- Se ejecuta con los permisos de quien llama: sin rol administrativo, RLS no
-- devuelve tarifas.
create function public.tarifa_vigente(p_plan uuid, p_fecha date)
returns public.tarifas
language sql stable
set search_path = ''
as $$
  select * from public.tarifas
  where plan_id = p_plan and anulada_en is null and vigente_desde <= p_fecha
  order by vigente_desde desc
  limit 1
$$;

revoke all on function public.tarifa_vigente(uuid, date) from public, anon;
grant execute on function public.tarifa_vigente(uuid, date) to authenticated;

-- ─── Utilidades internas ───────────────────────────────────────────────────

create function privado.motivo_requerido(valor text)
returns text
language sql immutable
set search_path = ''
as $$ select privado.texto_requerido(valor, 'el motivo', 300) $$;

-- Matrícula abierta del alumno, bloqueada. Plan y beneficios se registran en
-- ella; el alumno debe existir, estar activo y tener matrícula.
create function privado.matricula_para_acuerdo(p_alumno uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_matricula uuid;
begin
  perform privado.alumno_activo_para_cambio(p_alumno);
  select id into v_matricula from public.matriculas
  where alumno_id = p_alumno and fecha_baja is null
  order by fecha_alta
  limit 1
  for update;
  if v_matricula is null then
    raise exception 'El alumno no tiene matrícula abierta. Asígnale un grupo primero.' using errcode = 'P0001';
  end if;
  return v_matricula;
end;
$$;

-- Bloqueo compartido del plan: coordina con su archivo, que lo bloquea en exclusiva.
create function privado.exigir_plan_activo(p_plan uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform 1 from public.planes where id = p_plan for share;
  if not exists (select 1 from public.planes where id = p_plan and archivado_en is null) then
    raise exception 'Elige un plan activo.' using errcode = 'P0001';
  end if;
end;
$$;

-- Solo se acorta una vigencia: así un final nunca crea solapamientos.
create function privado.validar_nuevo_final(p_desde date, p_hasta_actual date, p_hasta date)
returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_hasta is null then
    raise exception 'Indica la fecha de fin.' using errcode = 'P0001';
  end if;
  if p_hasta < p_desde then
    raise exception 'La fecha de fin no puede ser anterior al inicio.' using errcode = 'P0001';
  end if;
  if p_hasta_actual is not null and p_hasta >= p_hasta_actual then
    raise exception 'La vigencia ya termina en esa fecha o antes.' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function privado.motivo_requerido(text), privado.matricula_para_acuerdo(uuid),
  privado.exigir_plan_activo(uuid), privado.validar_nuevo_final(date, date, date)
  from public, anon, authenticated;

-- ─── Planes y tarifas ──────────────────────────────────────────────────────

create function public.admin_guardar_plan(p_id uuid, p_nombre text, p_tipo text, p_periodicidad text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre del plan');
  v_antes public.planes;
  v_id uuid;
begin
  if p_tipo is null or p_tipo not in ('mensualidad', 'servicio') then
    raise exception 'Elige si es una mensualidad o un servicio adicional.' using errcode = 'P0001';
  end if;
  if p_periodicidad is null or p_periodicidad not in ('mensual', 'semanal', 'unica', 'sin_confirmar') then
    raise exception 'Elige la periodicidad.' using errcode = 'P0001';
  end if;
  if p_id is not null then
    select * into v_antes from public.planes where id = p_id for update;
    if not found then
      raise exception 'No existe ese plan.' using errcode = 'P0001';
    end if;
    if v_antes.archivado_en is not null then
      raise exception 'El plan está archivado. Restáuralo antes de modificarlo.' using errcode = 'P0001';
    end if;
  end if;
  if exists (select 1 from public.planes where lower(nombre) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe un plan con ese nombre.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.planes (nombre, tipo, periodicidad) values (v_nombre, p_tipo, p_periodicidad)
    returning id into v_id;
    perform privado.registrar('plan', v_id, null, 'crear',
      jsonb_build_object('nombre', v_nombre, 'tipo', p_tipo, 'periodicidad', p_periodicidad), v_actor);
  else
    if (v_antes.nombre, v_antes.tipo, v_antes.periodicidad) = (v_nombre, p_tipo, p_periodicidad) then
      return p_id;
    end if;
    update public.planes set nombre = v_nombre, tipo = p_tipo, periodicidad = p_periodicidad where id = p_id;
    v_id := p_id;
    perform privado.registrar('plan', v_id, null, 'corregir',
      jsonb_build_object(
        'antes', jsonb_build_object('nombre', v_antes.nombre, 'tipo', v_antes.tipo, 'periodicidad', v_antes.periodicidad),
        'despues', jsonb_build_object('nombre', v_nombre, 'tipo', p_tipo, 'periodicidad', p_periodicidad)),
      v_actor);
  end if;
  return v_id;
end;
$$;

-- No se archiva un plan que algún alumno tiene vigente o programado.
create function public.admin_archivar_plan(p_id uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  -- Bloqueo exclusivo antes de comprobar: coordina con la asignación del plan.
  perform 1 from public.planes where id = p_id for update;
  if p_archivar and exists (
    select 1 from public.matricula_planes
    where plan_id = p_id and anulado_en is null and (vigente_hasta is null or vigente_hasta >= privado.hoy())
  ) then
    raise exception 'Hay alumnos con este plan vigente o programado. Finaliza esos planes antes de archivarlo.'
      using errcode = 'P0001';
  end if;
  update public.planes set archivado_en = case when p_archivar then now() end
  where id = p_id and (archivado_en is null) = p_archivar;
  if not found then
    raise exception 'El plan no existe o ya tiene ese estado.' using errcode = 'P0001';
  end if;
  perform privado.registrar('plan', p_id, null, case when p_archivar then 'archivar' else 'restaurar' end, '{}', v_actor);
end;
$$;

-- Programa una tarifa desde hoy o una fecha futura. El pasado no se reescribe.
create function public.admin_crear_tarifa(p_plan uuid, p_importe_centavos integer, p_desde date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_plan public.planes;
  v_id uuid;
begin
  -- Exclusivo: ordena tarifas simultáneas del mismo plan y su archivo.
  select * into v_plan from public.planes where id = p_plan for update;
  if not found or v_plan.archivado_en is not null then
    raise exception 'Elige un plan activo.' using errcode = 'P0001';
  end if;
  if p_importe_centavos is null or p_importe_centavos <= 0 or p_importe_centavos > 10000000 then
    raise exception 'El importe debe ser mayor que cero y como máximo USD 100.000.' using errcode = 'P0001';
  end if;
  if p_desde is null then
    raise exception 'Indica desde qué fecha rige la tarifa.' using errcode = 'P0001';
  end if;
  if p_desde < privado.hoy() then
    raise exception 'Una tarifa nueva empieza hoy o en una fecha futura.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tarifas where plan_id = p_plan and vigente_desde = p_desde and anulada_en is null) then
    raise exception 'El plan ya tiene una tarifa que empieza ese día. Anúlala antes de programar otra.' using errcode = 'P0001';
  end if;
  insert into public.tarifas (plan_id, importe_centavos, vigente_desde, creado_por)
  values (p_plan, p_importe_centavos, p_desde, v_actor)
  returning id into v_id;
  perform privado.registrar('tarifa', v_id, null, 'crear',
    jsonb_build_object('plan_id', p_plan, 'importe_centavos', p_importe_centavos, 'vigente_desde', p_desde), v_actor);
  return v_id;
end;
$$;

-- Solo una tarifa que aún no empezó se anula; la fila se conserva con su motivo.
create function public.admin_anular_tarifa(p_tarifa uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_tarifa public.tarifas;
begin
  select * into v_tarifa from public.tarifas where id = p_tarifa;
  if not found then
    raise exception 'No existe esa tarifa.' using errcode = 'P0001';
  end if;
  perform 1 from public.planes where id = v_tarifa.plan_id for update;
  select * into v_tarifa from public.tarifas where id = p_tarifa for update;
  if v_tarifa.anulada_en is not null then
    raise exception 'La tarifa ya está anulada.' using errcode = 'P0001';
  end if;
  if v_tarifa.vigente_desde <= privado.hoy() then
    raise exception 'Solo se anula una tarifa que todavía no rige. Programa otra con fecha futura.' using errcode = 'P0001';
  end if;
  update public.tarifas set anulada_en = now(), anulada_por = v_actor, motivo_anulacion = v_motivo where id = p_tarifa;
  perform privado.registrar('tarifa', p_tarifa, null, 'anular',
    jsonb_build_object('plan_id', v_tarifa.plan_id, 'importe_centavos', v_tarifa.importe_centavos,
      'vigente_desde', v_tarifa.vigente_desde, 'motivo', v_motivo), v_actor);
end;
$$;

-- ─── Plan de la matrícula ──────────────────────────────────────────────────

create function public.admin_asignar_plan(p_alumno uuid, p_plan uuid, p_desde date, p_hasta date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_matricula uuid := privado.matricula_para_acuerdo(p_alumno);
  v_id uuid;
begin
  perform privado.exigir_plan_activo(p_plan);
  if p_desde is null then
    raise exception 'Indica desde qué fecha tiene el plan.' using errcode = 'P0001';
  end if;
  if p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha de fin no puede ser anterior al inicio.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.matricula_planes
    where matricula_id = v_matricula and plan_id = p_plan and anulado_en is null
      and daterange(vigente_desde, vigente_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    raise exception 'El alumno ya tiene este plan en esas fechas.' using errcode = 'P0001';
  end if;
  insert into public.matricula_planes (matricula_id, plan_id, vigente_desde, vigente_hasta, creado_por)
  values (v_matricula, p_plan, p_desde, p_hasta, v_actor)
  returning id into v_id;
  perform privado.registrar('matricula_plan', v_id, p_alumno, 'asignar_plan',
    jsonb_build_object('plan_id', p_plan, 'vigente_desde', p_desde, 'vigente_hasta', p_hasta), v_actor);
  return v_id;
end;
$$;

create function public.admin_finalizar_plan(p_asignacion uuid, p_hasta date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_fila public.matricula_planes;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id
  where mp.id = p_asignacion;
  if v_alumno is null then
    raise exception 'No existe ese plan del alumno.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.matricula_planes where id = p_asignacion for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese plan está anulado.' using errcode = 'P0001';
  end if;
  perform privado.validar_nuevo_final(v_fila.vigente_desde, v_fila.vigente_hasta, p_hasta);
  if exists (
    select 1 from public.beneficios
    where asignacion_id = p_asignacion and anulado_en is null
      and (vigente_hasta is null or vigente_hasta > p_hasta)
  ) then
    raise exception 'Finaliza o anula primero los beneficios que exceden el último día del plan.' using errcode = 'P0001';
  end if;
  update public.matricula_planes set vigente_hasta = p_hasta where id = p_asignacion;
  perform privado.registrar('matricula_plan', p_asignacion, v_alumno, 'finalizar_plan',
    jsonb_build_object('plan_id', v_fila.plan_id, 'hasta_anterior', v_fila.vigente_hasta, 'vigente_hasta', p_hasta), v_actor);
end;
$$;

-- Anular corrige un plan registrado por error; la fila queda con su motivo.
create function public.admin_anular_plan(p_asignacion uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_fila public.matricula_planes;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id
  where mp.id = p_asignacion;
  if v_alumno is null then
    raise exception 'No existe ese plan del alumno.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.matricula_planes where id = p_asignacion for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese plan ya está anulado.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.beneficios where asignacion_id = p_asignacion and anulado_en is null
  ) then
    raise exception 'Anula primero los beneficios asociados a este plan.' using errcode = 'P0001';
  end if;
  update public.matricula_planes set anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo
  where id = p_asignacion;
  perform privado.registrar('matricula_plan', p_asignacion, v_alumno, 'anular_plan',
    jsonb_build_object('plan_id', v_fila.plan_id, 'motivo', v_motivo), v_actor);
end;
$$;

-- ─── Beneficios ────────────────────────────────────────────────────────────

-- Registra una beca, descuento de hermanos, acuerdo o excepción. Debe cubrir
-- fechas en que el alumno tiene ese plan. Varios beneficios pueden coincidir:
-- cómo se acumulan no está confirmado y no se calcula.
create function public.admin_registrar_beneficio(
  p_alumno uuid, p_plan uuid, p_tipo text, p_modalidad text, p_porcentaje integer,
  p_importe_centavos integer, p_motivo text, p_desde date, p_hasta date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_matricula uuid := privado.matricula_para_acuerdo(p_alumno);
  v_asignacion uuid;
  v_porcentaje smallint;
  v_importe integer;
  v_id uuid;
begin
  if p_tipo is null or p_tipo not in ('beca', 'hermanos', 'acuerdo', 'excepcion') then
    raise exception 'Elige el tipo de beneficio.' using errcode = 'P0001';
  end if;
  case p_modalidad
    when 'porcentaje' then
      if p_porcentaje is null or p_porcentaje not between 1 and 100 then
        raise exception 'El porcentaje debe estar entre 1 y 100.' using errcode = 'P0001';
      end if;
      v_porcentaje := p_porcentaje;
    when 'descuento' then
      if p_importe_centavos is null or p_importe_centavos <= 0 or p_importe_centavos > 10000000 then
        raise exception 'El descuento debe ser mayor que cero.' using errcode = 'P0001';
      end if;
      v_importe := p_importe_centavos;
    when 'precio' then
      if p_importe_centavos is null or p_importe_centavos < 0 or p_importe_centavos > 10000000 then
        raise exception 'Indica el precio acordado.' using errcode = 'P0001';
      end if;
      v_importe := p_importe_centavos;
    else
      raise exception 'Elige cómo se aplica el beneficio.' using errcode = 'P0001';
  end case;
  if p_desde is null then
    raise exception 'Indica desde qué fecha rige el beneficio.' using errcode = 'P0001';
  end if;
  if p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha de fin no puede ser anterior al inicio.' using errcode = 'P0001';
  end if;
  -- La matrícula ya está bloqueada. La asignación debe cubrir todos los días
  -- del beneficio y su identificador permanece en el historial.
  select id into v_asignacion from public.matricula_planes
  where matricula_id = v_matricula and plan_id = p_plan and anulado_en is null
    and daterange(vigente_desde, vigente_hasta, '[]') @> daterange(p_desde, p_hasta, '[]');
  if not found then
    raise exception 'El alumno no tiene ese plan durante toda la vigencia del beneficio.' using errcode = 'P0001';
  end if;
  insert into public.beneficios (asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, importe_centavos, motivo,
    vigente_desde, vigente_hasta, creado_por)
  values (v_asignacion, v_matricula, p_plan, p_tipo, p_modalidad, v_porcentaje, v_importe, v_motivo, p_desde, p_hasta, v_actor)
  returning id into v_id;
  perform privado.registrar('beneficio', v_id, p_alumno, 'registrar_beneficio',
    jsonb_build_object('plan_id', p_plan, 'asignacion_id', v_asignacion, 'tipo', p_tipo, 'modalidad', p_modalidad, 'porcentaje', v_porcentaje,
      'importe_centavos', v_importe, 'motivo', v_motivo, 'vigente_desde', p_desde, 'vigente_hasta', p_hasta),
    v_actor);
  return v_id;
end;
$$;

create function public.admin_finalizar_beneficio(p_beneficio uuid, p_hasta date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_fila public.beneficios;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.beneficios b join public.matriculas m on m.id = b.matricula_id
  where b.id = p_beneficio;
  if v_alumno is null then
    raise exception 'No existe ese beneficio.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.beneficios where id = p_beneficio for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese beneficio está anulado.' using errcode = 'P0001';
  end if;
  perform privado.validar_nuevo_final(v_fila.vigente_desde, v_fila.vigente_hasta, p_hasta);
  update public.beneficios set vigente_hasta = p_hasta where id = p_beneficio;
  perform privado.registrar('beneficio', p_beneficio, v_alumno, 'finalizar_beneficio',
    jsonb_build_object('tipo', v_fila.tipo, 'hasta_anterior', v_fila.vigente_hasta, 'vigente_hasta', p_hasta), v_actor);
end;
$$;

create function public.admin_anular_beneficio(p_beneficio uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.motivo_requerido(p_motivo);
  v_fila public.beneficios;
  v_alumno uuid;
begin
  select m.alumno_id into v_alumno
  from public.beneficios b join public.matriculas m on m.id = b.matricula_id
  where b.id = p_beneficio;
  if v_alumno is null then
    raise exception 'No existe ese beneficio.' using errcode = 'P0001';
  end if;
  perform privado.matricula_para_acuerdo(v_alumno);
  select * into v_fila from public.beneficios where id = p_beneficio for update;
  if v_fila.anulado_en is not null then
    raise exception 'Ese beneficio ya está anulado.' using errcode = 'P0001';
  end if;
  update public.beneficios set anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo
  where id = p_beneficio;
  perform privado.registrar('beneficio', p_beneficio, v_alumno, 'anular_beneficio',
    jsonb_build_object('tipo', v_fila.tipo, 'motivo', v_motivo), v_actor);
end;
$$;

-- ─── Reglas pendientes de confirmar ────────────────────────────────────────

-- Anota el valor propuesto de una regla. No activa ningún cálculo.
create function public.admin_guardar_regla_cobro(p_clave text, p_porcentaje integer, p_opcion text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_antes public.reglas_cobro;
begin
  select * into v_antes from public.reglas_cobro where clave = p_clave for update;
  if not found then
    raise exception 'No existe esa regla.' using errcode = 'P0001';
  end if;
  if p_clave = 'acumulacion_beneficios' then
    if p_porcentaje is not null or (p_opcion is not null and p_opcion not in ('no_acumula', 'acumula')) then
      raise exception 'Elige si los beneficios se acumulan.' using errcode = 'P0001';
    end if;
  elsif p_opcion is not null or (p_porcentaje is not null and p_porcentaje not between 0 and 100) then
    raise exception 'El porcentaje debe estar entre 0 y 100.' using errcode = 'P0001';
  end if;
  if (v_antes.porcentaje, v_antes.opcion) is not distinct from (p_porcentaje::smallint, p_opcion) then
    return;
  end if;
  update public.reglas_cobro
  set porcentaje = p_porcentaje, opcion = p_opcion, actualizado_en = now(), actualizado_por = v_actor
  where clave = p_clave;
  perform privado.registrar('regla_cobro', v_antes.id, null, 'corregir',
    jsonb_build_object('clave', p_clave,
      'antes', jsonb_build_object('porcentaje', v_antes.porcentaje, 'opcion', v_antes.opcion),
      'despues', jsonb_build_object('porcentaje', p_porcentaje, 'opcion', p_opcion)),
    v_actor);
end;
$$;

revoke all on function
  public.admin_guardar_plan(uuid, text, text, text),
  public.admin_archivar_plan(uuid, boolean),
  public.admin_crear_tarifa(uuid, integer, date),
  public.admin_anular_tarifa(uuid, text),
  public.admin_asignar_plan(uuid, uuid, date, date),
  public.admin_finalizar_plan(uuid, date),
  public.admin_anular_plan(uuid, text),
  public.admin_registrar_beneficio(uuid, uuid, text, text, integer, integer, text, date, date),
  public.admin_finalizar_beneficio(uuid, date),
  public.admin_anular_beneficio(uuid, text),
  public.admin_guardar_regla_cobro(text, integer, text)
from public, anon;

grant execute on function
  public.admin_guardar_plan(uuid, text, text, text),
  public.admin_archivar_plan(uuid, boolean),
  public.admin_crear_tarifa(uuid, integer, date),
  public.admin_anular_tarifa(uuid, text),
  public.admin_asignar_plan(uuid, uuid, date, date),
  public.admin_finalizar_plan(uuid, date),
  public.admin_anular_plan(uuid, text),
  public.admin_registrar_beneficio(uuid, uuid, text, text, integer, integer, text, date, date),
  public.admin_finalizar_beneficio(uuid, date),
  public.admin_anular_beneficio(uuid, text),
  public.admin_guardar_regla_cobro(text, integer, text)
to authenticated;
