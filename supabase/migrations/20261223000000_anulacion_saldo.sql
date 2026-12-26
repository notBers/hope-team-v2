-- T021 (primera entrega): anulación de pagos validados por error y aplicación
-- automática del saldo a favor.
--
-- Anulación: corrige una validación equivocada (el dinero no se recibió, se
-- validó a otra familia o dos veces). No es una devolución: el dinero que sí
-- entró y se devuelve sigue otro flujo, todavía sin implementar. El pago se
-- conserva con su recibo, comprobante, fecha, actor y motivo, y pasa al estado
-- «anulado». En la misma transacción:
--   · cada aplicación vigente del pago recibe su corrección compensatoria
--     (origen «anulacion»), así el cargo vuelve a quedar pendiente;
--   · si el pago tiene un ingreso vigente en caja o banco, se registra su
--     reversión en la misma cuenta y fecha, como cualquier corrección de caja;
--     si no lo tenía o ya estaba revertido, solo queda constancia.
-- La anulación no reasigna otros fondos para cubrir lo que se reabre.
--
-- Regla de corte: un pago anulado no cuenta en ningún corte, tampoco en los
-- anteriores a la anulación. La validación fue un error, no un hecho
-- financiero. Su ingreso y la reversión tienen la misma fecha, así que la
-- caja de cualquier corte tampoco lo cuenta. Un corte exportado antes de la
-- anulación cambia al volver a generarlo; el reporte lista los pagos anulados
-- con su recibo y motivo para que el cambio sea visible.
--
-- Saldo a favor: al emitir un cargo, la base aplica en la misma transacción el
-- saldo libre de los pagos validados de la familia responsable del alumno,
-- empezando por el pago más antiguo (fecha de pago e identificador). Cubre lo
-- que alcance y deja pendiente el resto. Si el alumno tiene más de una familia
-- vigente, la cuenta responsable es ambigua: no se aplica nada y el cargo
-- queda marcado para revisión. Aplicar crédito no es un ingreso nuevo: no
-- toca caja, banco ni recibos.
--
-- Orden común de bloqueo de las operaciones de dinero: pagos (por id), cargos
-- (por id), movimientos del pago y cuentas (por id). Registrar o validar un
-- pago bloquean antes la familia, como en T020.

-- ─── Estado anulado del pago ───────────────────────────────────────────────

alter table public.pagos
  add column anulado_en timestamptz,
  add column anulado_por uuid references auth.users (id),
  add column motivo_anulacion text check (motivo_anulacion is null or length(motivo_anulacion) between 1 and 300),
  add column clave_anulacion uuid unique;

alter table public.pagos drop constraint pagos_estado_check;
alter table public.pagos add constraint pagos_estado_check
  check (estado in ('en_revision', 'validado', 'observado', 'anulado'));

-- Un pago anulado conserva el importe validado y el número de recibo.
alter table public.pagos drop constraint pagos_check2;
alter table public.pagos add constraint pagos_validado_check check (
  (estado in ('validado', 'anulado')) = (importe_centavos is not null)
  and (estado in ('validado', 'anulado')) = (recibo_numero is not null)
);
alter table public.pagos add constraint pagos_anulado_check check (
  (estado = 'anulado') = (anulado_en is not null)
  and (anulado_en is null) = (anulado_por is null)
  and (anulado_en is null) = (motivo_anulacion is null)
  and (anulado_en is null) = (clave_anulacion is null)
);

create index pagos_familia_validados_idx on public.pagos (familia_id, fecha_pago, id) where estado = 'validado';

-- ─── Origen de las aplicaciones ────────────────────────────────────────────

-- manual: la administración eligió pago, cargo e importe.
-- automatica: saldo a favor aplicado por la base al emitir un cargo.
-- anulacion: corrección compensatoria generada al anular el pago.
alter table public.aplicaciones_pago
  add column origen text not null default 'manual' check (origen in ('manual', 'automatica', 'anulacion'));
alter table public.aplicaciones_pago add constraint aplicaciones_pago_origen_check2 check (
  (origen = 'automatica' and importe_centavos > 0)
  or (origen = 'anulacion' and importe_centavos < 0)
  or origen = 'manual'
);

-- Una aplicación positiva solo sale de un pago validado. Las funciones ya lo
-- comprueban; el disparador lo garantiza aunque alguien escriba directamente.
create function privado.exigir_pago_validado_aplicacion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.importe_centavos > 0 and not exists (
    select 1 from public.pagos where id = new.pago_id and estado = 'validado'
  ) then
    raise exception 'Solo se aplica un pago validado.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger aplicaciones_pago_validado
  before insert on public.aplicaciones_pago
  for each row execute function privado.exigir_pago_validado_aplicacion();

-- Un ingreso de pago en caja o banco (original o reemplazo) solo para un pago
-- validado. La reversión de un pago anulado sí se permite.
create function privado.exigir_pago_validado_caja()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.pago_id is not null and new.revierte_id is null and not exists (
    select 1 from public.pagos where id = new.pago_id and estado = 'validado'
  ) then
    raise exception 'Solo un pago validado entra en caja o banco.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger movimientos_financieros_pago_validado
  before insert on public.movimientos_financieros
  for each row execute function privado.exigir_pago_validado_caja();

revoke all on function privado.exigir_pago_validado_aplicacion(), privado.exigir_pago_validado_caja()
  from public, anon, authenticated;

-- ─── Operaciones de saldo ──────────────────────────────────────────────────

-- Resultado de cada intento de aplicar saldo a un cargo: lo aplicado, lo que
-- queda pendiente o el motivo de revisión. La clave hace idempotente el
-- reintento: dos intentos con la misma clave devuelven el mismo resultado.
create table public.operaciones_saldo (
  clave_operacion uuid primary key,
  cargo_id uuid not null references public.cargos (id),
  familia_id uuid references public.familias (id),
  -- aplicado: cubrió todo; parcial: quedó pendiente; sin_saldo: nada que
  -- aplicar; pagado: el cargo ya estaba cubierto; revision: cuenta ambigua o
  -- sin familia.
  estado text not null check (estado in ('aplicado', 'parcial', 'sin_saldo', 'pagado', 'revision')),
  aplicado_centavos integer not null check (aplicado_centavos >= 0),
  pendiente_centavos integer not null check (pendiente_centavos >= 0),
  motivo text check (motivo is null or length(motivo) between 1 and 300),
  detalle jsonb not null default '[]' check (jsonb_typeof(detalle) = 'array'),
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  check ((estado = 'revision') = (motivo is not null)),
  check ((estado = 'revision') = (familia_id is null))
);

create index operaciones_saldo_cargo_idx on public.operaciones_saldo (cargo_id, creado_en desc);

create trigger operaciones_saldo_inmutables
  before update or delete on public.operaciones_saldo
  for each row execute function privado.impedir_cambio_movimiento();

alter table public.operaciones_saldo enable row level security;
revoke all on public.operaciones_saldo from anon, authenticated;
grant select on public.operaciones_saldo to authenticated;
create policy "administración lee operaciones de saldo" on public.operaciones_saldo for select to authenticated
  using ((select privado.es_administrador()));

-- Familia responsable de un cargo: la única familia vigente del alumno. Con
-- ninguna o varias devuelve null y el motivo; nunca elige por orden de filas.
create function privado.familia_responsable_de_cargo(p_cargo uuid, out familia_id uuid, out motivo text)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_familias uuid[];
begin
  select array_agg(distinct fa.familia_id) into v_familias
  from public.cargos c
  join public.familia_alumnos fa on fa.alumno_id = c.alumno_id
  join public.familias f on f.id = fa.familia_id
  where c.id = p_cargo
    and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    and f.archivado_en is null;
  if coalesce(cardinality(v_familias), 0) = 0 then
    motivo := 'El alumno no tiene una familia vigente: no hay saldo a favor que aplicar.';
  elsif cardinality(v_familias) > 1 then
    motivo := 'El alumno pertenece a más de una familia: elige a mano qué pago aplicar.';
  else
    familia_id := v_familias[1];
  end if;
end;
$$;

-- Aplica al cargo el saldo libre de la familia responsable. Debe llamarse
-- dentro de una transacción que ya validó al actor. Bloquea los pagos
-- validados de la familia (por id) y después el cargo, el mismo orden que
-- aplicar, corregir y anular; así dos operaciones simultáneas no consumen dos
-- veces el mismo crédito. Cada aplicación lleva una clave derivada de la
-- operación.
create function privado.aplicar_saldo(p_cargo uuid, p_actor uuid, p_clave uuid)
returns public.operaciones_saldo
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultado public.operaciones_saldo;
  v_responsable record;
  v_cargo public.cargos;
  v_pago record;
  v_pendiente integer;
  v_aplicado integer := 0;
  v_monto integer;
  v_detalle jsonb := '[]';
  v_aplicacion uuid;
begin
  select * into v_resultado from public.operaciones_saldo where clave_operacion = p_clave;
  if found then
    if v_resultado.cargo_id <> p_cargo then
      perform privado.clave_reutilizada();
    end if;
    return v_resultado;
  end if;

  select * into v_responsable from privado.familia_responsable_de_cargo(p_cargo);
  if v_responsable.familia_id is not null then
    perform 1 from public.pagos
    where familia_id = v_responsable.familia_id and estado = 'validado'
    order by id
    for update;
  end if;
  select * into v_cargo from public.cargos where id = p_cargo for update;
  if not found then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  if v_cargo.anulado_en is not null then
    raise exception 'El cargo está anulado.' using errcode = 'P0001';
  end if;
  -- Otro intento con la misma clave pudo confirmar mientras esperábamos.
  select * into v_resultado from public.operaciones_saldo where clave_operacion = p_clave;
  if found then
    if v_resultado.cargo_id <> p_cargo then
      perform privado.clave_reutilizada();
    end if;
    return v_resultado;
  end if;

  v_pendiente := v_cargo.importe_centavos - privado.aplicado_a_cargo(p_cargo);

  if v_responsable.familia_id is null then
    insert into public.operaciones_saldo (clave_operacion, cargo_id, estado, aplicado_centavos, pendiente_centavos, motivo, creado_por)
    values (p_clave, p_cargo, 'revision', 0, v_pendiente, v_responsable.motivo, p_actor)
    returning * into v_resultado;
    perform privado.registrar('cargo', p_cargo, v_cargo.alumno_id, 'saldo_en_revision',
      jsonb_build_object('motivo', v_responsable.motivo, 'pendiente_centavos', v_pendiente), p_actor);
    return v_resultado;
  end if;

  if v_pendiente > 0 then
    for v_pago in
      select p.id from public.pagos p
      where p.familia_id = v_responsable.familia_id and p.estado = 'validado'
      order by p.fecha_pago, p.id
    loop
      exit when v_pendiente = 0;
      -- Un pago validado después del primer bloqueo se bloquea aquí; el saldo
      -- se calcula ya con el pago bloqueado.
      select p.id, p.recibo_numero, p.importe_centavos - privado.aplicado_de_pago(p.id) as disponible into v_pago
      from public.pagos p where p.id = v_pago.id and p.estado = 'validado' for update;
      continue when not found or v_pago.disponible <= 0;
      v_monto := least(v_pago.disponible, v_pendiente);
      insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, origen, creado_por, clave_operacion)
      values (v_pago.id, p_cargo, v_monto, 'automatica', p_actor, md5(p_clave::text || ':' || v_pago.id::text)::uuid)
      returning id into v_aplicacion;
      perform privado.registrar('aplicacion_pago', v_aplicacion, v_cargo.alumno_id, 'aplicar_saldo',
        jsonb_build_object('pago_id', v_pago.id, 'cargo_id', p_cargo, 'recibo', v_pago.recibo_numero, 'plan_id', v_cargo.plan_id,
          'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta, 'importe_centavos', v_monto,
          'familia_id', v_responsable.familia_id), p_actor);
      v_detalle := v_detalle || jsonb_build_object('aplicacion_id', v_aplicacion, 'pago_id', v_pago.id,
        'recibo_numero', v_pago.recibo_numero, 'importe_centavos', v_monto);
      v_aplicado := v_aplicado + v_monto;
      v_pendiente := v_pendiente - v_monto;
    end loop;
  end if;

  insert into public.operaciones_saldo (clave_operacion, cargo_id, familia_id, estado, aplicado_centavos, pendiente_centavos, detalle, creado_por)
  values (p_clave, p_cargo, v_responsable.familia_id,
    case
      when v_aplicado = 0 and v_pendiente = 0 then 'pagado'
      when v_aplicado = 0 then 'sin_saldo'
      when v_pendiente = 0 then 'aplicado'
      else 'parcial'
    end,
    v_aplicado, v_pendiente, v_detalle, p_actor)
  returning * into v_resultado;
  return v_resultado;
end;
$$;

revoke all on function privado.familia_responsable_de_cargo(uuid), privado.aplicar_saldo(uuid, uuid, uuid)
  from public, anon, authenticated;

-- Reintento explícito desde la administración, por ejemplo tras resolver la
-- familia de un alumno o validar un pago nuevo. Repetir la clave devuelve el
-- mismo resultado.
create function public.admin_aplicar_saldo(p_cargo uuid, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_resultado public.operaciones_saldo;
begin
  perform privado.exigir_clave(p_clave);
  v_resultado := privado.aplicar_saldo(p_cargo, v_actor, p_clave);
  return jsonb_build_object('estado', v_resultado.estado, 'aplicado_centavos', v_resultado.aplicado_centavos,
    'pendiente_centavos', v_resultado.pendiente_centavos, 'motivo', v_resultado.motivo, 'detalle', v_resultado.detalle);
end;
$$;

-- ─── Emisión con aplicación de saldo ───────────────────────────────────────

-- Igual que en T006 y, al final, aplica el saldo a favor en la misma
-- transacción. El reintento con la misma clave devuelve el cargo sin volver a
-- aplicar nada.
create or replace function public.admin_emitir_cargo(
  p_asignacion uuid, p_desde date, p_hasta date, p_vence date,
  p_importe_centavos integer, p_motivo text, p_clave uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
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

-- ─── Anulación ─────────────────────────────────────────────────────────────

-- Efectos de anular un pago, calculados sin cambiar nada. La administración
-- los ve antes de confirmar; la anulación los vuelve a calcular bajo bloqueo.
create function privado.efectos_anulacion(p_pago uuid)
returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  with vigentes as (
    select a.id, a.cargo_id, a.importe_centavos, a.origen, c.plan_nombre, c.periodo_desde, c.periodo_hasta,
      c.importe_centavos as cargo_importe, privado.aplicado_a_cargo(c.id) as cargo_aplicado,
      al.nombres || ' ' || al.apellidos as alumno
    from public.aplicaciones_pago a
    join public.cargos c on c.id = a.cargo_id
    join public.alumnos al on al.id = c.alumno_id
    where a.pago_id = p_pago and a.corrige_id is null
      and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
  ),
  caja as (
    select m.id, m.cuenta_id, cf.nombre as cuenta, cf.archivado_en is not null as archivada, m.fecha, m.importe_centavos
    from public.movimientos_financieros m
    join public.cuentas_financieras cf on cf.id = m.cuenta_id
    where m.pago_id = p_pago and m.revierte_id is null
      and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id)
  )
  select jsonb_build_object(
    'aplicaciones', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'cargo_id', cargo_id, 'importe_centavos', importe_centavos, 'origen', origen, 'alumno', alumno,
        'plan', plan_nombre, 'periodo_desde', periodo_desde, 'periodo_hasta', periodo_hasta,
        'cargo_pendiente_despues', cargo_importe - cargo_aplicado + importe_centavos)
        order by periodo_desde, id) from vigentes), '[]'),
    'reabierto_centavos', (select coalesce(sum(importe_centavos), 0) from vigentes),
    'caja', (select jsonb_build_object('movimiento_id', id, 'cuenta_id', cuenta_id, 'cuenta', cuenta, 'archivada', archivada,
        'fecha', fecha, 'importe_centavos', importe_centavos) from caja limit 1),
    'caja_estado', case
      when exists (select 1 from caja) then 'vigente'
      when exists (select 1 from public.movimientos_financieros m where m.pago_id = p_pago) then 'revertido'
      else 'sin_registrar'
    end,
    'saldo_a_favor_centavos', (select p.importe_centavos - privado.aplicado_de_pago(p.id) from public.pagos p where p.id = p_pago)
  )
$$;

revoke all on function privado.efectos_anulacion(uuid) from public, anon, authenticated;

create function public.admin_vista_anulacion_pago(p_pago uuid)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_pago public.pagos;
begin
  perform privado.exigir_administrador();
  select * into v_pago from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo se anula un pago validado.' using errcode = 'P0001';
  end if;
  return privado.efectos_anulacion(p_pago);
end;
$$;

-- Anula un pago validado por error. Una sola transacción: compensa cada
-- aplicación vigente, revierte el ingreso vigente en caja o banco y marca el
-- pago. Si algo falla, no cambia nada. Repetir la misma clave y motivo
-- devuelve el mismo resultado.
create function public.admin_anular_pago(p_pago uuid, p_motivo text, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la anulación', 300);
  v_pago public.pagos;
  v_efectos jsonb;
  v_aplicacion record;
  v_correccion uuid;
  v_movimiento public.movimientos_financieros;
  v_reversion uuid;
  v_concepto_motivo text;
begin
  perform privado.exigir_clave(p_clave);
  -- Orden común: pago, cargos, movimientos y cuentas.
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  if v_pago.clave_anulacion = p_clave then
    if v_pago.motivo_anulacion is distinct from v_motivo then
      perform privado.clave_reutilizada();
    end if;
    return (select detalle from public.registro_cambios
      where entidad = 'pago' and entidad_id = p_pago and accion = 'anular_pago'
      order by id desc limit 1);
  end if;
  if exists (select 1 from public.pagos where clave_anulacion = p_clave) then
    perform privado.clave_reutilizada();
  end if;
  if v_pago.estado = 'anulado' then
    raise exception 'El pago ya está anulado. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo se anula un pago validado. Un comprobante en revisión se observa.' using errcode = 'P0001';
  end if;

  perform 1 from public.cargos
  where id in (select cargo_id from public.aplicaciones_pago where pago_id = p_pago)
  order by id
  for update;
  perform 1 from public.movimientos_financieros where pago_id = p_pago order by id for update;
  v_efectos := privado.efectos_anulacion(p_pago);

  for v_aplicacion in
    select a.id, a.cargo_id, a.importe_centavos, c.alumno_id, c.plan_id, c.periodo_desde, c.periodo_hasta
    from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id
    where a.pago_id = p_pago and a.corrige_id is null
      and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
    order by a.creado_en, a.id
  loop
    insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, origen, creado_por, clave_operacion)
    values (p_pago, v_aplicacion.cargo_id, -v_aplicacion.importe_centavos, v_aplicacion.id,
      left('Pago anulado: ' || v_motivo, 300), 'anulacion', v_actor, md5(p_clave::text || ':' || v_aplicacion.id::text)::uuid)
    returning id into v_correccion;
    perform privado.registrar('aplicacion_pago', v_correccion, v_aplicacion.alumno_id, 'corregir_aplicacion',
      jsonb_build_object('pago_id', p_pago, 'cargo_id', v_aplicacion.cargo_id, 'corrige_id', v_aplicacion.id,
        'plan_id', v_aplicacion.plan_id, 'periodo_desde', v_aplicacion.periodo_desde, 'periodo_hasta', v_aplicacion.periodo_hasta,
        'importe_centavos', v_aplicacion.importe_centavos, 'motivo', v_motivo, 'origen', 'anulacion'), v_actor);
  end loop;

  select m.* into v_movimiento from public.movimientos_financieros m
  where m.pago_id = p_pago and m.revierte_id is null
    and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id);
  if found then
    perform 1 from public.cuentas_financieras where id = v_movimiento.cuenta_id for share;
    if exists (select 1 from public.cuentas_financieras where id = v_movimiento.cuenta_id and archivado_en is not null) then
      raise exception 'El ingreso del pago está en una cuenta archivada. Restáurala antes de anular el pago.' using errcode = 'P0001';
    end if;
    v_concepto_motivo := left(format('Pago %s anulado: %s', 'R-' || lpad(v_pago.recibo_numero::text, 6, '0'), v_motivo), 300);
    insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id,
      revierte_id, motivo, registrado_por, clave_operacion)
    values (v_movimiento.cuenta_id, v_movimiento.tipo, v_movimiento.fecha, v_movimiento.concepto, v_movimiento.referencia,
      -v_movimiento.importe_centavos, p_pago, v_movimiento.id, v_concepto_motivo, v_actor, md5(p_clave::text || ':caja')::uuid)
    returning id into v_reversion;
    perform privado.registrar('movimiento_financiero', v_movimiento.id, null, 'corregir_movimiento',
      jsonb_build_object('reversion_id', v_reversion, 'reemplazo_id', null, 'motivo', v_concepto_motivo,
        'antes', jsonb_build_object('cuenta_id', v_movimiento.cuenta_id, 'tipo', v_movimiento.tipo, 'fecha', v_movimiento.fecha,
          'concepto', v_movimiento.concepto, 'importe_centavos', v_movimiento.importe_centavos),
        'despues', null, 'pago_id', p_pago, 'origen', 'anulacion'), v_actor);
  end if;

  update public.pagos
  set estado = 'anulado', anulado_en = now(), anulado_por = v_actor, motivo_anulacion = v_motivo, clave_anulacion = p_clave
  where id = p_pago;

  v_efectos := v_efectos || jsonb_build_object('pago_id', p_pago, 'recibo_numero', v_pago.recibo_numero,
    'importe_centavos', v_pago.importe_centavos, 'familia_id', v_pago.familia_id, 'motivo', v_motivo,
    'reversion_id', v_reversion);
  perform privado.registrar('pago', p_pago, null, 'anular_pago', v_efectos, v_actor);
  return v_efectos;
end;
$$;

-- ─── Reporte al corte ──────────────────────────────────────────────────────

-- Igual que en T011, con la lista de pagos anulados hasta el corte. Los pagos
-- anulados no entran en pagos_corte (solo los validados), así que tampoco en
-- saldos ni en pendientes por registrar.
create or replace function public.admin_reporte_financiero(p_corte date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_resultado jsonb;
begin
  if p_corte is null then
    raise exception 'Indica la fecha de corte.' using errcode = 'P0001';
  end if;
  if p_corte > privado.hoy() then
    raise exception 'La fecha de corte no puede ser futura.' using errcode = 'P0001';
  end if;
  with
  movs as (
    select m.*, c.nombre as cuenta, c.tipo as cuenta_tipo,
      p.recibo_numero, f.nombre as familia, u.email as registrado_por_correo,
      case
        when m.revierte_id is not null then 'reversion'
        when exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id) then 'revertido'
        when m.reemplaza_id is not null then 'reemplazo'
        else 'vigente'
      end as estado
    from public.movimientos_financieros m
    join public.cuentas_financieras c on c.id = m.cuenta_id
    left join public.pagos p on p.id = m.pago_id
    left join public.familias f on f.id = p.familia_id
    left join auth.users u on u.id = m.registrado_por
    where m.fecha <= p_corte
  ),
  cuentas as (
    select c.id, c.nombre, c.tipo, c.archivado_en is not null as archivada,
      coalesce(sum(m.importe_centavos) filter (where m.tipo = 'ingreso' and m.pago_id is not null), 0)::integer as ingresos_pagos,
      coalesce(sum(m.importe_centavos) filter (where m.tipo = 'ingreso' and m.pago_id is null), 0)::integer as otros_ingresos,
      coalesce(-sum(m.importe_centavos) filter (where m.tipo = 'gasto'), 0)::integer as gastos,
      coalesce(sum(m.importe_centavos), 0)::integer as saldo,
      count(m.id)::integer as movimientos
    from public.cuentas_financieras c
    left join public.movimientos_financieros m on m.cuenta_id = c.id and m.fecha <= p_corte
    group by c.id
  ),
  pagos_corte as (
    select p.*, f.nombre as familia
    from public.pagos p join public.familias f on f.id = p.familia_id
    where p.estado = 'validado' and p.fecha_pago <= p_corte
  ),
  cargos_corte as (
    select c.*, a.nombres || ' ' || a.apellidos as alumno
    from public.cargos c join public.alumnos a on a.id = c.alumno_id
    where c.periodo_desde <= p_corte and c.anulado_en is null
  ),
  aplic as (
    select ap.*
    from public.aplicaciones_pago ap
    where ap.pago_id in (select id from pagos_corte)
      and ap.cargo_id in (select id from cargos_corte)
  ),
  cargos_saldo as (
    select c.*, coalesce((select sum(ap.importe_centavos) from aplic ap where ap.cargo_id = c.id), 0)::integer as aplicado,
      (select string_agg(f.nombre, ', ' order by f.nombre)
        from public.familia_alumnos fa join public.familias f on f.id = fa.familia_id
        where fa.alumno_id = c.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)) as familias
    from cargos_corte c
  ),
  pago_caja as (
    select p.id, coalesce(sum(m.importe_centavos), 0)::integer as en_caja
    from pagos_corte p
    left join public.movimientos_financieros m on m.pago_id = p.id and m.fecha <= p_corte
    group by p.id
  ),
  pagos_saldo as (
    select p.*, coalesce((select sum(ap.importe_centavos) from aplic ap where ap.pago_id = p.id), 0)::integer as aplicado,
      pc.en_caja
    from pagos_corte p join pago_caja pc on pc.id = p.id
  ),
  familias_saldo as (
    select f.id, f.nombre,
      coalesce((select sum(p.importe_centavos) from pagos_saldo p where p.familia_id = f.id), 0)::integer as pagado,
      coalesce((select sum(p.aplicado) from pagos_saldo p where p.familia_id = f.id), 0)::integer as aplicado,
      coalesce((select sum(c.importe_centavos - c.aplicado) from cargos_saldo c
        where c.alumno_id in (select fa.alumno_id from public.familia_alumnos fa
          where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))), 0)::integer as pendiente_alumnos
    from public.familias f
    where exists (select 1 from pagos_saldo p where p.familia_id = f.id)
      or exists (select 1 from cargos_saldo c join public.familia_alumnos fa on fa.alumno_id = c.alumno_id
        where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))
  )
  select jsonb_build_object(
    'corte', p_corte,
    'generado_en', now(),
    'cuentas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'nombre', nombre, 'tipo', tipo, 'archivada', archivada, 'ingresos_pagos', ingresos_pagos,
        'otros_ingresos', otros_ingresos, 'gastos', gastos, 'saldo', saldo, 'movimientos', movimientos)
        order by archivada, tipo, nombre) from cuentas), '[]'),
    'movimientos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'cuenta_id', cuenta_id, 'cuenta', cuenta, 'tipo', tipo, 'fecha', fecha, 'concepto', concepto,
        'referencia', referencia, 'importe_centavos', importe_centavos, 'pago_id', pago_id, 'recibo_numero', recibo_numero,
        'familia', familia, 'estado', estado, 'motivo', motivo, 'revierte_id', revierte_id, 'reemplaza_id', reemplaza_id,
        'registrado_en', registrado_en, 'registrado_por', registrado_por_correo)
        order by fecha, registrado_en, id) from movs), '[]'),
    'cargos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'alumno', alumno, 'familias', familias, 'plan', plan_nombre, 'periodo_desde', periodo_desde,
        'periodo_hasta', periodo_hasta, 'vence_el', vence_el, 'importe_centavos', importe_centavos, 'aplicado', aplicado,
        'pendiente', importe_centavos - aplicado)
        order by alumno, periodo_desde, plan_nombre) from cargos_saldo), '[]'),
    'familias', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'nombre', nombre, 'pagado', pagado, 'aplicado', aplicado, 'a_favor', pagado - aplicado,
        'pendiente_alumnos', pendiente_alumnos)
        order by nombre) from familias_saldo), '[]'),
    -- Pagos con fecha hasta el corte que se anularon por error de validación.
    -- No suman en ningún total; se listan para explicar el cambio de un corte
    -- ya exportado.
    'pagos_anulados', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'familia', f.nombre, 'recibo_numero', p.recibo_numero, 'medio', p.medio, 'fecha_pago', p.fecha_pago,
        'importe_centavos', p.importe_centavos, 'anulado_en', p.anulado_en, 'motivo', p.motivo_anulacion,
        'anulado_por', u.email)
        order by p.fecha_pago, p.recibo_numero)
      from public.pagos p
      join public.familias f on f.id = p.familia_id
      left join auth.users u on u.id = p.anulado_por
      where p.estado = 'anulado' and p.fecha_pago <= p_corte), '[]'),
    'pagos_sin_registrar', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'familia', familia, 'recibo_numero', recibo_numero, 'medio', medio, 'fecha_pago', fecha_pago,
        'importe_centavos', importe_centavos)
        order by fecha_pago, recibo_numero) from pagos_saldo where en_caja = 0), '[]'),
    'totales', jsonb_build_object(
      'saldo_cuentas', (select coalesce(sum(saldo), 0) from cuentas),
      'ingresos_pagos', (select coalesce(sum(ingresos_pagos), 0) from cuentas),
      'otros_ingresos', (select coalesce(sum(otros_ingresos), 0) from cuentas),
      'gastos', (select coalesce(sum(gastos), 0) from cuentas),
      'cargos', (select coalesce(sum(importe_centavos), 0) from cargos_saldo),
      'cargos_aplicado', (select coalesce(sum(aplicado), 0) from cargos_saldo),
      'cargos_pendiente', (select coalesce(sum(importe_centavos - aplicado), 0) from cargos_saldo),
      'pagos_validados', (select coalesce(sum(importe_centavos), 0) from pagos_saldo),
      'pagos_validados_cantidad', (select count(*) from pagos_saldo),
      'pagos_aplicado', (select coalesce(sum(aplicado), 0) from pagos_saldo),
      'saldo_a_favor', (select coalesce(sum(importe_centavos - aplicado), 0) from pagos_saldo),
      'pagos_en_caja', (select coalesce(sum(en_caja), 0) from pagos_saldo),
      'pagos_en_caja_cantidad', (select count(*) from pagos_saldo where en_caja = importe_centavos),
      'pagos_sin_registrar', (select coalesce(sum(importe_centavos), 0) from pagos_saldo where en_caja = 0),
      'pagos_sin_registrar_cantidad', (select count(*) from pagos_saldo where en_caja = 0),
      -- Debe ser 0: un pago contado más de una vez o por otro importe.
      'pagos_descuadrados', (select count(*) from pagos_saldo where en_caja not in (0, importe_centavos)),
      'pagos_anulados', (select coalesce(sum(importe_centavos), 0) from public.pagos where estado = 'anulado' and fecha_pago <= p_corte),
      'pagos_anulados_cantidad', (select count(*) from public.pagos where estado = 'anulado' and fecha_pago <= p_corte)
    )
  ) into v_resultado;

  return v_resultado;
end;
$$;

revoke all on function
  public.admin_aplicar_saldo(uuid, uuid),
  public.admin_vista_anulacion_pago(uuid),
  public.admin_anular_pago(uuid, text, uuid)
from public, anon;
grant execute on function
  public.admin_aplicar_saldo(uuid, uuid),
  public.admin_vista_anulacion_pago(uuid),
  public.admin_anular_pago(uuid, text, uuid)
to authenticated;
