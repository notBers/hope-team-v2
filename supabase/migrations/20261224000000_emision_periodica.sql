-- T021 (segunda entrega): emisión periódica de cargos según la configuración
-- de cada plan o servicio.
--
-- Configuración: versiones inmutables por plan. Cada versión rige para los
-- períodos que empiezan desde su fecha de vigencia (hacia adelante). Indica si
-- la emisión automática está activa o en pausa, el primer período que se
-- emite, cuántos días antes del inicio del período se emite, el vencimiento
-- en días desde el inicio y qué hacer con un período parcial: dejarlo para
-- revisión o prorratear por días. Solo planes mensuales (mes calendario) y
-- semanales (lunes a domingo, como el calendario del club en Quito).
--
-- Emisión: un lote reúne candidatos (alumno, plan y período). Cada candidato
-- tiene una identidad económica estable: no se repite en otro lote. Procesar
-- un lote toma unos pocos candidatos pendientes con `skip locked`, así dos
-- trabajadores no procesan el mismo, y cada uno en su propia subtransacción:
-- un fallo marca ese candidato y el resto continúa. El cargo se emite con una
-- clave derivada de la identidad, la base aplica el saldo a favor en la misma
-- transacción (T021, primera entrega) y un reintento no duplica nada.
--
-- Resultados: emitido, ya cubierto (un cargo vigente, manual o no, se solapa
-- con el período), beca (importe cero: se registra sin cargo), omitido (alumno
-- archivado, matrícula cerrada, asignación anulada o un cargo anulado del mismo
-- período, que requiere revisión explícita para reemitir), revisión (regla no
-- confirmada o período parcial sin prorrateo) y fallido (error inesperado).
--
-- Programador: una identidad de servicio sin acceso a la aplicación ejecuta
-- los lotes programados desde el servidor con la clave secreta. Se pausa desde
-- administración. Activarlo en el entorno alojado sigue el protocolo del
-- proyecto: esta migración no programa nada por sí sola.

-- ─── Identidad del programador ─────────────────────────────────────────────

-- Sin contraseña ni identidad de acceso: no puede iniciar sesión. Solo figura
-- como actor de los cambios que hace el programador.
insert into auth.users (id) values ('00000000-0000-4000-8000-00000000e301') on conflict (id) do nothing;
-- Con el esquema completo de Supabase Auth se rellenan los textos que Auth
-- espera no nulos al listar usuarios. La base mínima de las pruebas de
-- migración solo tiene el id.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'confirmation_token') then
    execute $sql$
      update auth.users set instance_id = '00000000-0000-0000-0000-000000000000', aud = 'authenticated', role = 'authenticated',
        email = 'programador-emision@sistema.invalid', raw_app_meta_data = '{"provider":"sistema"}', raw_user_meta_data = '{}',
        created_at = coalesce(created_at, now()), updated_at = now(), confirmation_token = '', recovery_token = '',
        email_change_token_new = '', email_change = '', email_change_token_current = '', reauthentication_token = '',
        phone_change = '', phone_change_token = ''
      where id = '00000000-0000-4000-8000-00000000e301'
    $sql$;
  end if;
end;
$$;

create function privado.actor_programador()
returns uuid
language sql immutable
set search_path = ''
as $$ select '00000000-0000-4000-8000-00000000e301'::uuid $$;

revoke all on function privado.actor_programador() from public, anon, authenticated;

-- ─── Cálculo con cobertura parcial ─────────────────────────────────────────

create function privado.calcular_cargo(p_asignacion uuid, p_desde date, p_hasta date, p_cobertura_parcial boolean,
  out tarifa_id uuid, out tarifa_centavos integer, out beneficios jsonb, out importe_centavos integer, out decision text)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_asignacion public.matricula_planes;
  v_plan public.planes;
  v_tarifa public.tarifas;
  v_periodo daterange := daterange(p_desde, p_hasta, '[]');
  v_total integer;
  v_parciales integer;
  v_beneficio public.beneficios;
begin
  select * into v_asignacion from public.matricula_planes where id = p_asignacion;
  select * into v_plan from public.planes where id = v_asignacion.plan_id;
  select * into v_tarifa from public.tarifas
  where plan_id = v_plan.id and anulada_en is null and vigente_desde <= p_desde
  order by vigente_desde desc limit 1;
  tarifa_id := v_tarifa.id;
  tarifa_centavos := v_tarifa.importe_centavos;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'tipo', b.tipo, 'modalidad', b.modalidad, 'porcentaje', b.porcentaje,
      'importe_centavos', b.importe_centavos, 'vigente_desde', b.vigente_desde, 'vigente_hasta', b.vigente_hasta
    ) order by b.vigente_desde, b.creado_en), '[]'::jsonb),
    count(*)::integer,
    (count(*) filter (where not daterange(b.vigente_desde, b.vigente_hasta, '[]') @> v_periodo))::integer
  into beneficios, v_total, v_parciales
  from public.beneficios b
  where b.asignacion_id = p_asignacion and b.anulado_en is null
    and daterange(b.vigente_desde, b.vigente_hasta, '[]') && v_periodo;

  if not p_cobertura_parcial and not daterange(v_asignacion.vigente_desde, v_asignacion.vigente_hasta, '[]') @> v_periodo then
    decision := 'El alumno no tiene este plan durante todo el período y el prorrateo no está confirmado.';
  elsif v_plan.periodicidad = 'sin_confirmar' then
    decision := 'La frecuencia de este plan no está confirmada.';
  elsif v_plan.periodicidad = 'unica' then
    decision := 'Un plan de pago único requiere indicación manual.';
  elsif v_plan.periodicidad = 'mensual'
    and (p_desde <> date_trunc('month', p_desde)::date or p_hasta <> (date_trunc('month', p_desde) + interval '1 month - 1 day')::date) then
    decision := 'Un plan mensual se calcula por mes completo y el prorrateo no está confirmado.';
  elsif v_plan.periodicidad = 'semanal' and p_hasta - p_desde <> 6 then
    decision := 'Un plan semanal se calcula por semana completa y el prorrateo no está confirmado.';
  elsif v_tarifa.id is null then
    decision := 'El plan no tiene tarifa vigente al inicio del período.';
  elsif exists (
    select 1 from public.tarifas
    where plan_id = v_plan.id and anulada_en is null and vigente_desde > p_desde and vigente_desde <= p_hasta
  ) then
    decision := 'La tarifa cambia dentro del período y el prorrateo no está confirmado.';
  elsif v_total > 1 then
    decision := format('Hay %s beneficios en el período y la acumulación no está confirmada.', v_total);
  elsif v_parciales > 0 then
    decision := 'El beneficio no cubre todo el período y el prorrateo no está confirmado.';
  else
    importe_centavos := v_tarifa.importe_centavos;
    if v_total = 1 then
      select b.* into v_beneficio from public.beneficios b
      where b.id = (calcular_cargo.beneficios -> 0 ->> 'id')::uuid;
      importe_centavos := case v_beneficio.modalidad
        when 'porcentaje' then (v_tarifa.importe_centavos * (100 - v_beneficio.porcentaje) + 50) / 100
        when 'descuento' then greatest(0, v_tarifa.importe_centavos - v_beneficio.importe_centavos)
        else v_beneficio.importe_centavos
      end;
    end if;
    if importe_centavos = 0 then
      importe_centavos := null;
      decision := 'Con el beneficio vigente el importe es USD 0.00: no hace falta emitir el cargo.';
    end if;
  end if;
end;
$$;

-- La versión de T006 sigue exigiendo cobertura completa.
create or replace function privado.calcular_cargo(p_asignacion uuid, p_desde date, p_hasta date,
  out tarifa_id uuid, out tarifa_centavos integer, out beneficios jsonb, out importe_centavos integer, out decision text)
language sql stable
security definer
set search_path = ''
as $$ select * from privado.calcular_cargo(p_asignacion, p_desde, p_hasta, false) $$;

revoke all on function privado.calcular_cargo(uuid, date, date, boolean) from public, anon, authenticated;

-- ─── Emisión con actor explícito ───────────────────────────────────────────

-- El cuerpo de admin_emitir_cargo, con el actor como parámetro: lo usan la
-- administración y el programador.
create function privado.emitir_cargo(
  p_asignacion uuid, p_desde date, p_hasta date, p_vence date,
  p_importe_centavos integer, p_motivo text, p_clave uuid, p_actor uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := p_actor;
  v_existente public.cargos;
  v_alumno uuid;
  v_matricula uuid;
  v_asignacion public.matricula_planes;
  v_plan public.planes;
  v_calculo record;
  v_modo text;
  v_motivo text := case when p_importe_centavos is not null
    then privado.texto_requerido(p_motivo, 'el motivo del importe', 300) end;
  v_importe integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  select m.alumno_id into v_alumno
  from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id
  where mp.id = p_asignacion;
  if v_alumno is null then
    raise exception 'Elige un plan del alumno.' using errcode = 'P0001';
  end if;
  -- Bloquea alumno y matrícula: ordena emisiones y cambios de plan simultáneos.
  v_matricula := privado.matricula_para_acuerdo(v_alumno);

  select * into v_existente from public.cargos where clave_operacion = p_clave;
  if found then
    if (v_existente.asignacion_id, v_existente.periodo_desde, v_existente.periodo_hasta, v_existente.vence_el,
        case when v_existente.modo = 'manual' then v_existente.importe_centavos end, v_existente.motivo_importe)
        is distinct from (p_asignacion, p_desde, p_hasta, p_vence, p_importe_centavos, v_motivo) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;

  select * into v_asignacion from public.matricula_planes where id = p_asignacion;
  if v_asignacion.matricula_id <> v_matricula or v_asignacion.anulado_en is not null then
    raise exception 'Ese plan del alumno está anulado o pertenece a una matrícula cerrada.' using errcode = 'P0001';
  end if;
  if p_desde is null or p_hasta is null then
    raise exception 'Indica el período del cargo.' using errcode = 'P0001';
  end if;
  if p_hasta < p_desde then
    raise exception 'El período termina antes de empezar.' using errcode = 'P0001';
  end if;
  if p_hasta - p_desde > 366 then
    raise exception 'El período no puede superar un año.' using errcode = 'P0001';
  end if;
  if p_vence is null or p_vence < p_desde then
    raise exception 'El vencimiento debe ser el primer día del período o posterior.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.cargos
    where alumno_id = v_alumno and plan_id = v_asignacion.plan_id and anulado_en is null
      and daterange(periodo_desde, periodo_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    raise exception 'Este plan ya tiene un cargo en ese período.' using errcode = 'P0001';
  end if;

  select * into v_calculo from privado.calcular_cargo(p_asignacion, p_desde, p_hasta);
  if p_importe_centavos is null then
    if v_calculo.decision is not null then
      raise exception '% Indica el importe y el motivo.', v_calculo.decision using errcode = 'P0001';
    end if;
    v_modo := 'calculado';
    v_importe := v_calculo.importe_centavos;
  else
    if p_importe_centavos <= 0 or p_importe_centavos > 10000000 then
      raise exception 'El importe debe ser mayor que cero y como máximo USD 100.000.' using errcode = 'P0001';
    end if;
    v_modo := 'manual';
    v_importe := p_importe_centavos;
  end if;

  select * into v_plan from public.planes where id = v_asignacion.plan_id;
  insert into public.cargos (matricula_id, alumno_id, asignacion_id, plan_id, plan_nombre, periodo_desde, periodo_hasta,
    vence_el, tarifa_id, tarifa_centavos, beneficios, modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
  values (v_matricula, v_alumno, p_asignacion, v_plan.id, v_plan.nombre, p_desde, p_hasta,
    p_vence, v_calculo.tarifa_id, v_calculo.tarifa_centavos, v_calculo.beneficios, v_modo, v_motivo, v_importe, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('cargo', v_id, v_alumno, 'emitir_cargo',
    jsonb_build_object('plan_id', v_plan.id, 'periodo_desde', p_desde, 'periodo_hasta', p_hasta, 'vence_el', p_vence,
      'importe_centavos', v_importe, 'modo', v_modo, 'motivo', v_motivo), v_actor);
  perform privado.aplicar_saldo(v_id, v_actor, p_clave);
  return v_id;
end;
$$;

revoke all on function privado.emitir_cargo(uuid, date, date, date, integer, text, uuid, uuid) from public, anon, authenticated;

create or replace function public.admin_emitir_cargo(
  p_asignacion uuid, p_desde date, p_hasta date, p_vence date,
  p_importe_centavos integer, p_motivo text, p_clave uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return privado.emitir_cargo(p_asignacion, p_desde, p_hasta, p_vence, p_importe_centavos, p_motivo, p_clave,
    privado.exigir_administrador());
end;
$$;

-- ─── Períodos ──────────────────────────────────────────────────────────────

-- Período que contiene un día: mes calendario o semana de lunes a domingo.
create function privado.periodo_de(p_periodicidad text, p_dia date, out desde date, out hasta date)
language sql immutable
set search_path = ''
as $$
  select
    case p_periodicidad when 'mensual' then date_trunc('month', p_dia)::date else date_trunc('week', p_dia)::date end,
    case p_periodicidad when 'mensual' then (date_trunc('month', p_dia) + interval '1 month - 1 day')::date
      else (date_trunc('week', p_dia) + interval '6 days')::date end
$$;

revoke all on function privado.periodo_de(text, date) from public, anon, authenticated;

-- ─── Configuración por plan ────────────────────────────────────────────────

create table public.configuraciones_emision (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.planes (id),
  -- Rige para los períodos que empiezan desde este día.
  vigente_desde date not null,
  activa boolean not null,
  -- Primer período que se emite automáticamente.
  inicio date not null,
  dias_anticipacion smallint not null check (dias_anticipacion between 0 and 31),
  dias_vencimiento smallint not null check (dias_vencimiento between 0 and 60),
  parciales text not null check (parciales in ('revision', 'prorrateo')),
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now()
);

create index configuraciones_emision_plan_idx on public.configuraciones_emision (plan_id, vigente_desde desc, creado_en desc);

create trigger configuraciones_emision_inmutables
  before update or delete on public.configuraciones_emision
  for each row execute function privado.impedir_cambio_movimiento();

-- Versión que rige un período que empieza en p_dia: la de vigencia más reciente
-- hasta ese día y, entre iguales, la última guardada.
create function privado.configuracion_en(p_plan uuid, p_dia date)
returns public.configuraciones_emision
language sql stable
security definer
set search_path = ''
as $$
  select * from public.configuraciones_emision
  where plan_id = p_plan and vigente_desde <= p_dia
  order by vigente_desde desc, creado_en desc, id desc
  limit 1
$$;

revoke all on function privado.configuracion_en(uuid, date) from public, anon, authenticated;

-- ─── Programador ───────────────────────────────────────────────────────────

create table public.programador_emision (
  id boolean primary key default true check (id),
  pausado boolean not null default true,
  lote_maximo smallint not null default 25 check (lote_maximo between 1 and 200),
  -- Última vez que el servidor llamó al programador, aunque no hubiera nada
  -- que emitir: sirve para ver si la tarea programada sigue corriendo.
  ultima_ejecucion_en timestamptz,
  ultima_fecha_referencia date,
  actualizado_por uuid references auth.users (id),
  actualizado_en timestamptz not null default now()
);

-- Empieza en pausa: la administración lo activa cuando confirma la configuración.
insert into public.programador_emision (id) values (true);

-- ─── Lotes y candidatos ────────────────────────────────────────────────────

create table public.lotes_emision (
  id uuid primary key default gen_random_uuid(),
  -- programado: lo creó el programador; manual: la administración para una
  -- fecha; recuperacion: un período concreto de un plan.
  origen text not null check (origen in ('programado', 'manual', 'recuperacion')),
  fecha_referencia date not null,
  plan_id uuid references public.planes (id),
  periodo_desde date,
  candidatos integer not null default 0,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  clave_operacion uuid not null unique,
  check ((origen = 'recuperacion') = (plan_id is not null and periodo_desde is not null))
);

create index lotes_emision_creado_idx on public.lotes_emision (creado_en desc, id desc);

create table public.emisiones (
  id uuid primary key default gen_random_uuid(),
  lote_id uuid not null references public.lotes_emision (id),
  plan_id uuid not null references public.planes (id),
  alumno_id uuid not null references public.alumnos (id),
  asignacion_id uuid not null references public.matricula_planes (id),
  configuracion_id uuid references public.configuraciones_emision (id),
  periodo_desde date not null,
  periodo_hasta date not null,
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'emitido', 'cubierto', 'beca', 'omitido', 'revision', 'fallido')),
  motivo text check (motivo is null or length(motivo) between 1 and 500),
  cargo_id uuid references public.cargos (id),
  importe_centavos integer,
  aplicado_centavos integer,
  pendiente_centavos integer,
  intentos smallint not null default 0,
  procesado_en timestamptz,
  procesado_por uuid references auth.users (id),
  -- Identidad económica: un alumno, un plan y un período, una sola vez.
  unique (alumno_id, plan_id, periodo_desde),
  check ((estado in ('emitido', 'cubierto')) = (cargo_id is not null)),
  check ((estado in ('omitido', 'revision', 'fallido')) = (motivo is not null))
);

create index emisiones_lote_estado_idx on public.emisiones (lote_id, estado, id);
create index emisiones_cargo_idx on public.emisiones (cargo_id) where cargo_id is not null;

-- Resumen de cada lote para el historial. Con security_invoker la vista
-- respeta la RLS de las tablas: solo la administración la lee.
create view public.resumen_lotes_emision with (security_invoker = true) as
select l.id, l.origen, l.fecha_referencia, l.plan_id, p.nombre as plan, l.periodo_desde, l.candidatos, l.creado_por, l.creado_en,
  count(e.id) filter (where e.estado = 'pendiente')::integer as pendientes,
  count(e.id) filter (where e.estado = 'emitido')::integer as emitidos,
  count(e.id) filter (where e.estado = 'cubierto')::integer as cubiertos,
  count(e.id) filter (where e.estado = 'beca')::integer as becas,
  count(e.id) filter (where e.estado = 'omitido')::integer as omitidos,
  count(e.id) filter (where e.estado = 'revision')::integer as revisiones,
  count(e.id) filter (where e.estado = 'fallido')::integer as fallidos,
  coalesce(sum(e.importe_centavos) filter (where e.estado = 'emitido'), 0)::integer as importe_centavos,
  coalesce(sum(e.aplicado_centavos) filter (where e.estado = 'emitido'), 0)::integer as aplicado_centavos,
  coalesce(sum(e.pendiente_centavos) filter (where e.estado = 'emitido'), 0)::integer as pendiente_centavos
from public.lotes_emision l
left join public.planes p on p.id = l.plan_id
left join public.emisiones e on e.lote_id = l.id
group by l.id, p.nombre;

alter table public.configuraciones_emision enable row level security;
alter table public.programador_emision enable row level security;
alter table public.lotes_emision enable row level security;
alter table public.emisiones enable row level security;
revoke all on public.configuraciones_emision, public.programador_emision, public.lotes_emision, public.emisiones from anon, authenticated;
grant select on public.configuraciones_emision, public.programador_emision, public.lotes_emision, public.emisiones to authenticated;
revoke all on public.resumen_lotes_emision from anon, authenticated;
grant select on public.resumen_lotes_emision to authenticated;
create policy "administración lee configuraciones de emisión" on public.configuraciones_emision for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee el programador" on public.programador_emision for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee lotes" on public.lotes_emision for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee emisiones" on public.emisiones for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Candidatos ────────────────────────────────────────────────────────────

-- Período que corresponde emitir hoy para un plan: el que empieza dentro de
-- la anticipación configurada. Null si no hay configuración activa o el
-- período es anterior al inicio.
create function privado.periodo_a_emitir(p_plan uuid, p_fecha date, out desde date, out hasta date, out configuracion uuid)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_plan public.planes;
  v_hoy public.configuraciones_emision;
  v_config public.configuraciones_emision;
begin
  select * into v_plan from public.planes where id = p_plan;
  if v_plan.periodicidad not in ('mensual', 'semanal') or v_plan.archivado_en is not null then
    return;
  end if;
  v_hoy := privado.configuracion_en(p_plan, p_fecha + 31);
  if v_hoy.id is null then
    return;
  end if;
  select p.desde, p.hasta into desde, hasta from privado.periodo_de(v_plan.periodicidad, p_fecha + v_hoy.dias_anticipacion) p;
  v_config := privado.configuracion_en(p_plan, desde);
  if v_config.id is null or not v_config.activa or desde < v_config.inicio
    or desde - v_config.dias_anticipacion > p_fecha then
    desde := null;
    hasta := null;
    return;
  end if;
  configuracion := v_config.id;
end;
$$;

-- Alumnos con el plan durante algún día del período, con la asignación que lo
-- cubre (la más reciente si hay dos) y cuántas lo cubren.
create function privado.candidatos_periodo(p_plan uuid, p_desde date, p_hasta date)
returns table (alumno_id uuid, asignacion_id uuid, asignaciones integer)
language sql stable
security definer
set search_path = ''
as $$
  select m.alumno_id,
    (array_agg(mp.id order by mp.vigente_desde desc, mp.id))[1],
    count(*)::integer
  from public.matricula_planes mp
  join public.matriculas m on m.id = mp.matricula_id
  where mp.plan_id = p_plan and mp.anulado_en is null
    and daterange(mp.vigente_desde, mp.vigente_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  group by m.alumno_id
$$;

revoke all on function privado.periodo_a_emitir(uuid, date), privado.candidatos_periodo(uuid, date, date)
  from public, anon, authenticated;

-- Evalúa un candidato sin escribir nada: qué pasaría al emitir. Lo usan la
-- vista previa y el procesamiento, que vuelve a evaluarlo bajo bloqueo.
create function privado.evaluar_emision(p_asignacion uuid, p_desde date, p_hasta date, p_configuracion uuid, p_asignaciones integer,
  out estado text, out motivo text, out cargo_id uuid, out importe_centavos integer,
  out emitir_desde date, out emitir_hasta date, out vence date, out motivo_importe text)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_asig public.matricula_planes;
  v_matricula public.matriculas;
  v_alumno public.alumnos;
  v_config public.configuraciones_emision;
  v_calculo record;
  v_dias integer;
  v_cubiertos integer;
begin
  select * into v_asig from public.matricula_planes where id = p_asignacion;
  select * into v_matricula from public.matriculas where id = v_asig.matricula_id;
  select * into v_alumno from public.alumnos where id = v_matricula.alumno_id;
  select * into v_config from public.configuraciones_emision where id = p_configuracion;
  emitir_desde := greatest(p_desde, v_asig.vigente_desde);
  emitir_hasta := least(p_hasta, coalesce(v_asig.vigente_hasta, p_hasta));
  vence := greatest(p_desde + v_config.dias_vencimiento, emitir_desde);

  select c.id into cargo_id from public.cargos c
  where c.alumno_id = v_alumno.id and c.plan_id = v_asig.plan_id and c.anulado_en is null
    and daterange(c.periodo_desde, c.periodo_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  order by c.periodo_desde limit 1;
  if cargo_id is not null then
    estado := 'cubierto';
    return;
  end if;
  if v_alumno.archivado_en is not null then
    estado := 'omitido'; motivo := 'El alumno está archivado.'; return;
  end if;
  if v_matricula.fecha_baja is not null then
    estado := 'omitido'; motivo := 'La matrícula del alumno está cerrada.'; return;
  end if;
  if v_asig.anulado_en is not null then
    estado := 'omitido'; motivo := 'La asignación del plan se anuló.'; return;
  end if;
  if exists (
    select 1 from public.cargos c
    where c.alumno_id = v_alumno.id and c.plan_id = v_asig.plan_id and c.anulado_en is not null
      and daterange(c.periodo_desde, c.periodo_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    estado := 'omitido';
    motivo := 'Hay un cargo anulado en este período. Para volver a cobrarlo, emítelo a mano desde la ficha del alumno.';
    return;
  end if;
  if p_asignaciones > 1 then
    estado := 'revision'; motivo := 'El alumno tiene dos asignaciones de este plan en el período.'; return;
  end if;

  if emitir_desde = p_desde and emitir_hasta = p_hasta then
    select * into v_calculo from privado.calcular_cargo(p_asignacion, p_desde, p_hasta, false);
    if v_calculo.decision is null then
      estado := 'emitir';
      importe_centavos := v_calculo.importe_centavos;
    elsif v_calculo.importe_centavos is null and v_calculo.decision like 'Con el beneficio vigente el importe es USD 0.00%' then
      estado := 'beca'; importe_centavos := 0;
    else
      estado := 'revision'; motivo := v_calculo.decision;
    end if;
    return;
  end if;

  -- Período parcial.
  if v_config.parciales = 'revision' then
    estado := 'revision';
    motivo := format('El plan cubre del %s al %s, no el período completo. La configuración deja los períodos parciales para revisión.',
      to_char(emitir_desde, 'DD/MM/YYYY'), to_char(emitir_hasta, 'DD/MM/YYYY'));
    return;
  end if;
  select * into v_calculo from privado.calcular_cargo(p_asignacion, p_desde, p_hasta, true);
  if v_calculo.decision is not null and v_calculo.importe_centavos is null
    and v_calculo.decision not like 'Con el beneficio vigente el importe es USD 0.00%' then
    estado := 'revision'; motivo := v_calculo.decision; return;
  end if;
  v_dias := p_hasta - p_desde + 1;
  v_cubiertos := emitir_hasta - emitir_desde + 1;
  importe_centavos := (coalesce(v_calculo.importe_centavos, 0) * v_cubiertos * 2 + v_dias) / (v_dias * 2);
  if importe_centavos = 0 then
    estado := 'beca'; importe_centavos := 0; return;
  end if;
  estado := 'emitir';
  motivo_importe := format('Prorrateo automático: %s de %s días del período.', v_cubiertos, v_dias);
end;
$$;

revoke all on function privado.evaluar_emision(uuid, date, date, uuid, integer) from public, anon, authenticated;

-- ─── Lotes ─────────────────────────────────────────────────────────────────

-- Crea un lote con los candidatos que corresponden a la fecha, o al período
-- pedido de un plan (recuperación). Un candidato que ya figura en otro lote
-- no se repite. Repetir la clave devuelve el mismo lote.
create function privado.crear_lote(p_origen text, p_fecha date, p_plan uuid, p_periodo date, p_actor uuid, p_clave uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lote public.lotes_emision;
  v_id uuid;
  v_plan record;
  v_periodo record;
  v_config public.configuraciones_emision;
  v_total integer := 0;
  v_filas integer;
begin
  perform privado.exigir_clave(p_clave);
  if p_fecha is null then
    raise exception 'Indica la fecha de la emisión.' using errcode = 'P0001';
  end if;
  select * into v_lote from public.lotes_emision where clave_operacion = p_clave;
  if not found then
    begin
      insert into public.lotes_emision (origen, fecha_referencia, plan_id, periodo_desde, creado_por, clave_operacion)
      values (p_origen, p_fecha, p_plan, p_periodo, p_actor, p_clave)
      returning id into v_id;
    exception when unique_violation then
      -- Otra ejecución lo creó a la vez: se sigue con el suyo.
      select * into v_lote from public.lotes_emision where clave_operacion = p_clave;
    end;
  end if;
  if v_lote.id is not null then
    if (v_lote.origen, v_lote.fecha_referencia, v_lote.plan_id, v_lote.periodo_desde) is distinct from (p_origen, p_fecha, p_plan, p_periodo) then
      perform privado.clave_reutilizada();
    end if;
    -- Un lote manual o de recuperación repetido devuelve el mismo. El lote
    -- programado del día se amplía con los candidatos nuevos (un plan
    -- configurado o un alumno dado de alta después de la primera ejecución).
    if v_lote.origen <> 'programado' then
      return v_lote.id;
    end if;
    v_id := v_lote.id;
  end if;

  for v_plan in
    select p.id, p.periodicidad from public.planes p
    where (p_plan is null or p.id = p_plan) and p.periodicidad in ('mensual', 'semanal')
    order by p.id
  loop
    if p_origen = 'recuperacion' then
      select pd.desde, pd.hasta into v_periodo from privado.periodo_de(v_plan.periodicidad, p_periodo) pd;
      if v_periodo.desde <> p_periodo then
        raise exception 'El período debe empezar el % (inicio del período de este plan).', to_char(v_periodo.desde, 'DD/MM/YYYY')
          using errcode = 'P0001';
      end if;
      v_config := privado.configuracion_en(v_plan.id, v_periodo.desde);
      if v_config.id is null then
        raise exception 'El plan no tiene configuración de emisión para ese período.' using errcode = 'P0001';
      end if;
      select v_periodo.desde as desde, v_periodo.hasta as hasta, v_config.id as configuracion into v_periodo;
    else
      select * into v_periodo from privado.periodo_a_emitir(v_plan.id, p_fecha);
      continue when v_periodo.desde is null;
    end if;
    insert into public.emisiones (lote_id, plan_id, alumno_id, asignacion_id, configuracion_id, periodo_desde, periodo_hasta)
    select v_id, v_plan.id, c.alumno_id, c.asignacion_id, v_periodo.configuracion, v_periodo.desde, v_periodo.hasta
    from privado.candidatos_periodo(v_plan.id, v_periodo.desde, v_periodo.hasta) c
    order by c.alumno_id
    on conflict (alumno_id, plan_id, periodo_desde) do nothing;
    get diagnostics v_filas = row_count;
    v_total := v_total + v_filas;
  end loop;
  if v_lote.id is not null then
    if v_total > 0 then
      update public.lotes_emision set candidatos = candidatos + v_total where id = v_id;
      perform privado.registrar('lote_emision', v_id, null, 'ampliar_lote', jsonb_build_object('candidatos_nuevos', v_total), p_actor);
    end if;
    return v_id;
  end if;
  update public.lotes_emision set candidatos = v_total where id = v_id;
  perform privado.registrar('lote_emision', v_id, null, 'crear_lote',
    jsonb_build_object('origen', p_origen, 'fecha', p_fecha, 'plan_id', p_plan, 'periodo_desde', p_periodo, 'candidatos', v_total), p_actor);
  return v_id;
end;
$$;

-- Procesa hasta p_limite candidatos pendientes del lote (o de todos los lotes
-- programados si p_lote es null). Cada uno en su subtransacción. Devuelve
-- cuántos procesó.
create function privado.procesar_emisiones(p_lote uuid, p_limite integer, p_actor uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.emisiones;
  v_eval record;
  v_cargo uuid;
  v_saldo public.operaciones_saldo;
  v_hechos integer := 0;
  v_cuantos integer;
begin
  for v_item in
    select e.* from public.emisiones e
    where e.estado = 'pendiente'
      and (e.lote_id = p_lote or (p_lote is null and e.lote_id in (select id from public.lotes_emision where origen = 'programado')))
    order by e.lote_id, e.id
    limit least(greatest(coalesce(p_limite, 25), 1), 200)
    for update of e skip locked
  loop
    begin
      -- Bloquea alumno y matrícula como una emisión manual antes de evaluar.
      perform 1 from public.alumnos where id = v_item.alumno_id for update;
      select count(*)::integer into v_cuantos
      from privado.candidatos_periodo(v_item.plan_id, v_item.periodo_desde, v_item.periodo_hasta) c
      where c.alumno_id = v_item.alumno_id;
      select * into v_eval from privado.evaluar_emision(v_item.asignacion_id, v_item.periodo_desde, v_item.periodo_hasta,
        v_item.configuracion_id, greatest(v_cuantos, 1));
      if v_eval.estado = 'emitir' then
        v_cargo := privado.emitir_cargo(v_item.asignacion_id, v_eval.emitir_desde, v_eval.emitir_hasta, v_eval.vence,
          case when v_eval.motivo_importe is not null then v_eval.importe_centavos end, v_eval.motivo_importe,
          md5('emision:' || v_item.alumno_id || ':' || v_item.plan_id || ':' || v_item.periodo_desde)::uuid, p_actor);
        select * into v_saldo from public.operaciones_saldo where cargo_id = v_cargo order by creado_en desc limit 1;
        update public.emisiones set estado = 'emitido', motivo = null, cargo_id = v_cargo, importe_centavos = v_eval.importe_centavos,
          aplicado_centavos = v_saldo.aplicado_centavos, pendiente_centavos = v_saldo.pendiente_centavos,
          intentos = intentos + 1, procesado_en = now(), procesado_por = p_actor
        where id = v_item.id;
        -- La revisión de saldo (cuenta ambigua) no impide el cargo: queda en
        -- operaciones_saldo y en la ficha.
      else
        update public.emisiones set estado = v_eval.estado, motivo = v_eval.motivo, cargo_id = v_eval.cargo_id,
          importe_centavos = v_eval.importe_centavos, intentos = intentos + 1, procesado_en = now(), procesado_por = p_actor
        where id = v_item.id;
        if v_eval.estado = 'beca' then
          perform privado.registrar('emision', v_item.id, v_item.alumno_id, 'registrar_sin_cargo',
            jsonb_build_object('plan_id', v_item.plan_id, 'periodo_desde', v_item.periodo_desde, 'periodo_hasta', v_item.periodo_hasta,
              'motivo', 'Beneficio que cubre todo el importe'), p_actor);
        end if;
      end if;
    exception when others then
      update public.emisiones set estado = 'fallido', motivo = left(sqlerrm, 500), cargo_id = null,
        intentos = intentos + 1, procesado_en = now(), procesado_por = p_actor
      where id = v_item.id;
    end;
    v_hechos := v_hechos + 1;
  end loop;
  return v_hechos;
end;
$$;

revoke all on function privado.crear_lote(text, date, uuid, date, uuid, uuid), privado.procesar_emisiones(uuid, integer, uuid)
  from public, anon, authenticated;

-- ─── Funciones de administración ───────────────────────────────────────────

-- Guarda una versión nueva de la configuración. Rige desde hoy o después:
-- los períodos ya empezados conservan la versión anterior.
create function public.admin_guardar_configuracion_emision(
  p_plan uuid, p_vigente_desde date, p_activa boolean, p_inicio date,
  p_dias_anticipacion integer, p_dias_vencimiento integer, p_parciales text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_plan public.planes;
  v_inicio record;
  v_id uuid;
begin
  select * into v_plan from public.planes where id = p_plan for share;
  if not found then
    raise exception 'No existe ese plan.' using errcode = 'P0001';
  end if;
  if v_plan.archivado_en is not null then
    raise exception 'El plan está archivado. Restáuralo antes de configurarlo.' using errcode = 'P0001';
  end if;
  if v_plan.periodicidad not in ('mensual', 'semanal') then
    raise exception 'La emisión automática solo está disponible para planes mensuales o semanales.' using errcode = 'P0001';
  end if;
  if p_vigente_desde is null or p_vigente_desde < privado.hoy() then
    raise exception 'La configuración rige desde hoy o una fecha posterior.' using errcode = 'P0001';
  end if;
  if p_activa is null then
    raise exception 'Indica si la emisión automática está activa.' using errcode = 'P0001';
  end if;
  if p_inicio is null then
    raise exception 'Indica el primer período que se emite.' using errcode = 'P0001';
  end if;
  select * into v_inicio from privado.periodo_de(v_plan.periodicidad, p_inicio);
  if v_inicio.desde <> p_inicio then
    raise exception '%', case v_plan.periodicidad when 'mensual' then 'El primer período de un plan mensual empieza el día 1.'
      else 'El primer período de un plan semanal empieza un lunes.' end using errcode = 'P0001';
  end if;
  if p_dias_anticipacion is null or p_dias_anticipacion not between 0 and 31 then
    raise exception 'La anticipación va de 0 a 31 días.' using errcode = 'P0001';
  end if;
  if v_plan.periodicidad = 'semanal' and p_dias_anticipacion > 6 then
    raise exception 'En un plan semanal la anticipación va de 0 a 6 días.' using errcode = 'P0001';
  end if;
  if p_dias_vencimiento is null or p_dias_vencimiento not between 0 and 60 then
    raise exception 'El vencimiento va de 0 a 60 días desde el inicio del período.' using errcode = 'P0001';
  end if;
  if p_parciales is null or p_parciales not in ('revision', 'prorrateo') then
    raise exception 'Elige qué hacer con los períodos parciales.' using errcode = 'P0001';
  end if;
  insert into public.configuraciones_emision (plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
  values (p_plan, p_vigente_desde, p_activa, p_inicio, p_dias_anticipacion, p_dias_vencimiento, p_parciales, v_actor)
  returning id into v_id;
  perform privado.registrar('plan', p_plan, null, 'configurar_emision',
    jsonb_build_object('configuracion_id', v_id, 'vigente_desde', p_vigente_desde, 'activa', p_activa, 'inicio', p_inicio,
      'dias_anticipacion', p_dias_anticipacion, 'dias_vencimiento', p_dias_vencimiento, 'parciales', p_parciales), v_actor);
  return v_id;
end;
$$;

-- Vista previa: candidatos, resultado previsto, efecto del saldo a favor y
-- totales. No escribe nada. El saldo se estima en orden de alumno; la
-- ejecución lo vuelve a calcular bajo bloqueo.
create function public.admin_vista_emision(p_fecha date, p_plan uuid default null, p_periodo date default null)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_plan record;
  v_periodo record;
  v_config public.configuraciones_emision;
  v_cand record;
  v_eval record;
  v_filas jsonb := '[]';
  v_familia uuid;
  v_familias integer;
  v_saldos jsonb := '{}';
  v_libre integer;
  v_aplicar integer;
begin
  perform privado.exigir_administrador();
  if p_fecha is null then
    raise exception 'Indica la fecha de la emisión.' using errcode = 'P0001';
  end if;
  if (p_plan is null) <> (p_periodo is null) then
    raise exception 'Para recuperar un período indica el plan y el inicio del período.' using errcode = 'P0001';
  end if;
  for v_plan in
    select p.id, p.nombre, p.periodicidad from public.planes p
    where (p_plan is null or p.id = p_plan) and p.periodicidad in ('mensual', 'semanal')
    order by p.nombre, p.id
  loop
    if p_periodo is not null then
      select pd.desde, pd.hasta into v_periodo from privado.periodo_de(v_plan.periodicidad, p_periodo) pd;
      if v_periodo.desde <> p_periodo then
        raise exception 'El período debe empezar el % (inicio del período de este plan).', to_char(v_periodo.desde, 'DD/MM/YYYY')
          using errcode = 'P0001';
      end if;
      v_config := privado.configuracion_en(v_plan.id, v_periodo.desde);
      if v_config.id is null then
        raise exception 'El plan no tiene configuración de emisión para ese período.' using errcode = 'P0001';
      end if;
      select v_periodo.desde as desde, v_periodo.hasta as hasta, v_config.id as configuracion into v_periodo;
    else
      select * into v_periodo from privado.periodo_a_emitir(v_plan.id, p_fecha);
      continue when v_periodo.desde is null;
    end if;
    for v_cand in
      select c.*, a.nombres || ' ' || a.apellidos as alumno,
        (select e.estado from public.emisiones e where e.alumno_id = c.alumno_id and e.plan_id = v_plan.id
          and e.periodo_desde = v_periodo.desde) as ya_procesado
      from privado.candidatos_periodo(v_plan.id, v_periodo.desde, v_periodo.hasta) c
      join public.alumnos a on a.id = c.alumno_id
      order by a.apellidos, a.nombres, c.alumno_id
    loop
      select * into v_eval from privado.evaluar_emision(v_cand.asignacion_id, v_periodo.desde, v_periodo.hasta,
        v_periodo.configuracion, v_cand.asignaciones);
      v_aplicar := 0;
      v_familia := null;
      if v_eval.estado = 'emitir' and v_cand.ya_procesado is null then
        select (array_agg(fa.familia_id))[1], count(*)::integer into v_familia, v_familias
        from public.familia_alumnos fa join public.familias f on f.id = fa.familia_id
        where fa.alumno_id = v_cand.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en) and f.archivado_en is null;
        if v_familias = 1 then
          v_libre := coalesce((v_saldos ->> v_familia::text)::integer, (
            select coalesce(sum(p.importe_centavos - privado.aplicado_de_pago(p.id)), 0)::integer
            from public.pagos p where p.familia_id = v_familia and p.estado = 'validado'));
          v_aplicar := least(v_libre, v_eval.importe_centavos);
          v_saldos := v_saldos || jsonb_build_object(v_familia::text, v_libre - v_aplicar);
        else
          v_familia := null;
        end if;
      end if;
      v_filas := v_filas || jsonb_build_object(
        'plan_id', v_plan.id, 'plan', v_plan.nombre, 'alumno_id', v_cand.alumno_id, 'alumno', v_cand.alumno,
        'periodo_desde', v_periodo.desde, 'periodo_hasta', v_periodo.hasta,
        'estado', case when v_cand.ya_procesado is not null then 'ya_procesado' else v_eval.estado end,
        'estado_anterior', v_cand.ya_procesado,
        'motivo', coalesce(v_eval.motivo, v_eval.motivo_importe),
        'importe_centavos', v_eval.importe_centavos, 'vence', v_eval.vence,
        'saldo_aplicado_centavos', v_aplicar,
        'cuenta_ambigua', v_eval.estado = 'emitir' and v_familia is null);
    end loop;
  end loop;
  return jsonb_build_object(
    'fecha', p_fecha,
    'candidatos', v_filas,
    'totales', (
      select jsonb_build_object(
        'candidatos', count(*),
        'emitir', count(*) filter (where f ->> 'estado' = 'emitir'),
        'importe_centavos', coalesce(sum((f ->> 'importe_centavos')::integer) filter (where f ->> 'estado' = 'emitir'), 0),
        'saldo_aplicado_centavos', coalesce(sum((f ->> 'saldo_aplicado_centavos')::integer) filter (where f ->> 'estado' = 'emitir'), 0),
        'cubierto', count(*) filter (where f ->> 'estado' = 'cubierto'),
        'beca', count(*) filter (where f ->> 'estado' = 'beca'),
        'omitido', count(*) filter (where f ->> 'estado' = 'omitido'),
        'revision', count(*) filter (where f ->> 'estado' = 'revision'),
        'ya_procesado', count(*) filter (where f ->> 'estado' = 'ya_procesado'),
        'cuenta_ambigua', count(*) filter (where (f ->> 'cuenta_ambigua')::boolean))
      from jsonb_array_elements(v_filas) f)
  );
end;
$$;

-- Lote manual (fecha) o de recuperación (plan y período).
create function public.admin_crear_lote_emision(p_fecha date, p_plan uuid, p_periodo date, p_clave uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if p_fecha is null or p_fecha > privado.hoy() then
    raise exception 'La fecha de la emisión es hoy o anterior.' using errcode = 'P0001';
  end if;
  if (p_plan is null) <> (p_periodo is null) then
    raise exception 'Para recuperar un período indica el plan y el inicio del período.' using errcode = 'P0001';
  end if;
  return privado.crear_lote(case when p_plan is null then 'manual' else 'recuperacion' end, p_fecha, p_plan, p_periodo, v_actor, p_clave);
end;
$$;

create function public.admin_procesar_lote(p_lote uuid, p_limite integer default 25)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if p_lote is null or not exists (select 1 from public.lotes_emision where id = p_lote) then
    raise exception 'No existe ese lote.' using errcode = 'P0001';
  end if;
  return privado.procesar_emisiones(p_lote, p_limite, v_actor);
end;
$$;

-- Vuelve a dejar pendiente un candidato omitido, en revisión o fallido, por
-- decisión explícita y con motivo. El siguiente procesamiento lo reevalúa.
create function public.admin_reintentar_emision(p_emision uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_item public.emisiones;
begin
  select * into v_item from public.emisiones where id = p_emision for update;
  if not found then
    raise exception 'No existe esa emisión.' using errcode = 'P0001';
  end if;
  if v_item.estado not in ('omitido', 'revision', 'fallido') then
    raise exception 'Solo se reintenta una emisión omitida, en revisión o fallida.' using errcode = 'P0001';
  end if;
  update public.emisiones set estado = 'pendiente', motivo = null where id = p_emision;
  perform privado.registrar('emision', p_emision, v_item.alumno_id, 'reintentar_emision',
    jsonb_build_object('estado_anterior', v_item.estado, 'motivo_anterior', v_item.motivo, 'motivo', v_motivo), v_actor);
end;
$$;

create function public.admin_pausar_programador(p_pausado boolean, p_lote_maximo integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if p_pausado is null then
    raise exception 'Indica si el programador queda en pausa.' using errcode = 'P0001';
  end if;
  if p_lote_maximo is not null and p_lote_maximo not between 1 and 200 then
    raise exception 'El tamaño del lote va de 1 a 200.' using errcode = 'P0001';
  end if;
  update public.programador_emision
  set pausado = p_pausado, lote_maximo = coalesce(p_lote_maximo, lote_maximo), actualizado_por = v_actor, actualizado_en = now()
  where id;
  perform privado.registrar('programador_emision', '00000000-0000-4000-8000-00000000e301', null,
    case when p_pausado then 'pausar' else 'reanudar' end, jsonb_build_object('lote_maximo', p_lote_maximo), v_actor);
end;
$$;

-- ─── Programador (solo el servidor) ────────────────────────────────────────

-- Una ejecución: si no está en pausa, crea (una vez por día) el lote
-- programado de la fecha y procesa hasta lote_maximo candidatos pendientes de
-- los lotes programados. La fecha se puede fijar para ensayar con reloj
-- controlado en local. Devuelve el resumen.
create function public.servicio_ejecutar_programador(p_fecha date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado public.programador_emision;
  v_fecha date := coalesce(p_fecha, privado.hoy());
  v_lote uuid;
  v_hechos integer;
begin
  -- Sin bloqueo: una pausa que llega a mitad de una ejecución vale desde la
  -- siguiente llamada, y dos ejecuciones simultáneas no se esperan.
  select * into v_estado from public.programador_emision;
  if v_estado.pausado then
    return jsonb_build_object('pausado', true, 'fecha', v_fecha);
  end if;
  v_lote := privado.crear_lote('programado', v_fecha, null, null, privado.actor_programador(),
    md5('programado:' || v_fecha::text)::uuid);
  -- Un día sin nada que emitir no deja un lote vacío en el historial; basta
  -- con la marca de la última ejecución.
  delete from public.lotes_emision l where l.id = v_lote and l.candidatos = 0
    and not exists (select 1 from public.emisiones e where e.lote_id = l.id);
  if found then
    v_lote := null;
  end if;
  v_hechos := privado.procesar_emisiones(null, v_estado.lote_maximo, privado.actor_programador());
  update public.programador_emision
  set ultima_ejecucion_en = now(), ultima_fecha_referencia = v_fecha
  where id;
  return jsonb_build_object('pausado', false, 'fecha', v_fecha, 'lote_id', v_lote, 'procesados', v_hechos,
    'pendientes', (select count(*) from public.emisiones e join public.lotes_emision l on l.id = e.lote_id
      where l.origen = 'programado' and e.estado = 'pendiente'));
end;
$$;

revoke all on function
  public.admin_guardar_configuracion_emision(uuid, date, boolean, date, integer, integer, text),
  public.admin_vista_emision(date, uuid, date),
  public.admin_crear_lote_emision(date, uuid, date, uuid),
  public.admin_procesar_lote(uuid, integer),
  public.admin_reintentar_emision(uuid, text),
  public.admin_pausar_programador(boolean, integer),
  public.servicio_ejecutar_programador(date)
from public, anon;
grant execute on function
  public.admin_guardar_configuracion_emision(uuid, date, boolean, date, integer, integer, text),
  public.admin_vista_emision(date, uuid, date),
  public.admin_crear_lote_emision(date, uuid, date, uuid),
  public.admin_procesar_lote(uuid, integer),
  public.admin_reintentar_emision(uuid, text),
  public.admin_pausar_programador(boolean, integer)
to authenticated;
revoke all on function public.servicio_ejecutar_programador(date) from authenticated;
grant execute on function public.servicio_ejecutar_programador(date) to service_role;
