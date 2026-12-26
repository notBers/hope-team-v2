-- T027 (PR A): propuesta de distribución de un comprobante y cierre único.
--
-- La fuente del dinero no cambia: pagos, cargos, aplicaciones_pago y
-- movimientos_financieros. Esta migración añade dos registros alrededor:
--
-- · propuestas_pago: lo que la familia pidió al enviar el comprobante (destinos,
--   anticipo o ayuda). Es inmutable. No reserva dinero, no baja una deuda ni
--   reserva existencias. Un pago sin propuesta es anterior a T027 y se
--   distingue de «ayuda» y de «anticipo».
-- · operaciones_cobro: lo que la administración confirmó, en una sola
--   transacción. Guarda actor, clave, diferencias, explicación para la familia
--   y las aplicaciones que produjo. Es inmutable.
--
-- Cada operación nueva compone las funciones que ya existían (validar,
-- registrar, aplicar, corregir, registrar en cuenta); no repite sus reglas. Si
-- cualquier paso falla, PostgreSQL deshace la operación completa.
--
-- Orden común de bloqueo de las operaciones de dinero (amplía el de D029):
--   alumno → matrícula → familia → variantes → pedido → pagos (por id) →
--   cargos (por id) → archivo del comprobante (candado consultivo) → numeración de
--   recibos → movimientos del pago → cuentas (por id).
-- La cancelación de un pedido no bloquea la familia; empieza en variantes. El
-- cierre no bloquea el pedido: la cancelación anula el cargo en la misma
-- transacción, así que el bloqueo del cargo basta para ordenarlas.
--
-- Códigos de error propios:
--   LFC01  hay un pago parecido: falta el motivo (T020).
--   LFC02  algo cambió desde que se revisó: el detalle es JSON con antes y
--          ahora de cada destino. No se confirmó nada.

-- ─── Orden de bloqueo con la emisión ───────────────────────────────────────

-- FOR NO KEY UPDATE se excluye con otra operación sobre el alumno igual que
-- FOR UPDATE, pero no con la clave foránea del registro de cambios. Sin esto,
-- un cierre que ya tiene la familia esperaría al alumno que tiene la emisión,
-- y la emisión a la familia.
create or replace function privado.alumno_activo_para_cambio(p_alumno uuid)
returns public.alumnos
language plpgsql
security definer
set search_path = ''
as $$
declare
  fila public.alumnos;
begin
  select * into fila from public.alumnos where id = p_alumno for no key update;
  if not found then
    raise exception 'No existe ese alumno.' using errcode = 'P0001';
  end if;
  if fila.archivado_en is not null then
    raise exception 'El alumno está archivado. Restáuralo antes de modificarlo.' using errcode = 'P0001';
  end if;
  return fila;
end;
$$;

-- Igual que en T021, con el mismo bloqueo del alumno que la emisión manual.
create or replace function privado.procesar_emisiones(p_lote uuid, p_limite integer, p_actor uuid)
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
      perform 1 from public.alumnos where id = v_item.alumno_id for no key update;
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

-- Igual que en T023, sin la ventana en la que un pago aplicado mientras se
-- esperaba el cargo quedaba sin bloquear.
create or replace function privado.cancelar_pedido(p_pedido uuid, p_motivo text, p_actor uuid, p_clave uuid, p_solo_vencido boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido public.pedidos;
  v_cargo public.cargos;
  v_aplicacion record;
  v_correccion uuid;
  v_pagos uuid[];
begin
  select * into v_pedido from public.pedidos where clave_cancelacion = p_clave;
  if found then
    if v_pedido.id <> p_pedido then
      perform privado.clave_reutilizada();
    end if;
    return privado.resumen_pedido(v_pedido.id) || jsonb_build_object('repetido', true);
  end if;
  perform 1 from public.variantes where id in (select variante_id from public.pedido_lineas where pedido_id = p_pedido) order by id for update;
  select * into v_pedido from public.pedidos where id = p_pedido for update;
  if not found then
    raise exception 'No existe ese pedido.' using errcode = 'P0001';
  end if;
  if v_pedido.estado = 'entregado' then
    raise exception 'El pedido ya se entregó: no se puede cancelar.' using errcode = 'P0001';
  end if;
  if v_pedido.estado = 'cancelado' then
    raise exception 'El pedido ya está cancelado.' using errcode = 'P0001';
  end if;
  if p_solo_vencido and privado.reserva_vigente(p_pedido) then
    return null;
  end if;
  -- Pagos y después el cargo. Si mientras se esperaba el cargo otro pago llegó
  -- a aplicarse, se sueltan los dos bloqueos y se empieza de nuevo: pedir ese
  -- pago con el cargo en la mano invierte el orden y se interbloquea.
  loop
    begin
      select coalesce(array_agg(x.id), '{}') into v_pagos from (
        select p.id from public.pagos p where p.id in (
          select a.pago_id from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id where c.pedido_id = p_pedido)
        order by p.id for update) x;
      select * into v_cargo from public.cargos where pedido_id = p_pedido for update;
      if exists (select 1 from public.aplicaciones_pago a where a.cargo_id = v_cargo.id and a.pago_id <> all (v_pagos)) then
        raise exception 'otro pago' using errcode = 'LFC03';
      end if;
      exit;
    exception when sqlstate 'LFC03' then null;
    end;
  end loop;

  for v_aplicacion in
    select a.id, a.pago_id, a.importe_centavos from public.aplicaciones_pago a
    where a.cargo_id = v_cargo.id and a.corrige_id is null and a.importe_centavos > 0
      and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
    order by a.creado_en, a.id
  loop
    insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, corrige_id, motivo, origen, creado_por, clave_operacion)
    values (v_aplicacion.pago_id, v_cargo.id, -v_aplicacion.importe_centavos, v_aplicacion.id,
      left('Pedido cancelado: ' || p_motivo, 300), 'cancelacion', p_actor, md5(p_clave::text || ':' || v_aplicacion.id::text)::uuid)
    returning id into v_correccion;
    perform privado.registrar('aplicacion_pago', v_correccion, null, 'corregir_aplicacion',
      jsonb_build_object('pago_id', v_aplicacion.pago_id, 'cargo_id', v_cargo.id, 'corrige_id', v_aplicacion.id,
        'importe_centavos', -v_aplicacion.importe_centavos, 'pedido_id', p_pedido), p_actor);
  end loop;

  update public.pedidos
  set estado = 'cancelado', reserva = 'liberada', cancelado_en = now(), cancelado_por = p_actor,
      motivo_cancelacion = p_motivo, clave_cancelacion = p_clave, cancelado_por_vencimiento = p_solo_vencido
  where id = p_pedido;
  update public.cargos set anulado_en = now(), anulado_por = p_actor, motivo_anulacion = left('Pedido cancelado: ' || p_motivo, 300)
  where id = v_cargo.id;
  insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, pedido_id, creado_por)
  select l.variante_id, 'liberacion', -l.cantidad, v.existencias, p_pedido, p_actor
  from public.pedido_lineas l join public.variantes v on v.id = l.variante_id where l.pedido_id = p_pedido;
  perform privado.registrar('pedido', p_pedido, null, case when p_solo_vencido then 'vencer_reserva' else 'cancelar_pedido' end,
    jsonb_build_object('motivo', p_motivo, 'cargo_id', v_cargo.id), p_actor);
  return privado.resumen_pedido(p_pedido) || jsonb_build_object('repetido', false);
end;
$$;

-- Igual que en T021, con la familia bloqueada antes que sus pagos y sin tomar
-- pagos nuevos cuando el cargo ya está bloqueado.
create or replace function privado.aplicar_saldo(p_cargo uuid, p_actor uuid, p_clave uuid)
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
  v_pagos uuid[] := '{}';
begin
  select * into v_resultado from public.operaciones_saldo where clave_operacion = p_clave;
  if found then
    if v_resultado.cargo_id <> p_cargo then
      perform privado.clave_reutilizada();
    end if;
    return v_resultado;
  end if;

  select * into v_responsable from privado.familia_responsable_de_cargo(p_cargo);
  if v_responsable.familia_id is not null
    and exists (select 1 from public.pagos where familia_id = v_responsable.familia_id and estado = 'validado') then
    -- La familia va antes que sus pagos, como al registrar, validar o cerrar.
    perform 1 from public.familias where id = v_responsable.familia_id for no key update;
    with bloqueados as (
      select id from public.pagos
      where familia_id = v_responsable.familia_id and estado = 'validado'
      order by id
      for update
    )
    select coalesce(array_agg(id), '{}') into v_pagos from bloqueados;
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
      where p.id = any (v_pagos)
      order by p.fecha_pago, p.id
    loop
      exit when v_pendiente = 0;
      -- Solo los pagos ya bloqueados: uno validado mientras se esperaba el
      -- cargo queda como saldo a favor, igual que si se validara después.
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

-- ─── Comprobante vinculado a un pago de oficina ────────────────────────────

-- «vinculado»: el comprobante es la evidencia de un abono que la
-- administración ya había registrado. No tiene importe validado ni recibo
-- propios, no se aplica y no entra en caja: el dinero es el del otro pago.
alter table public.pagos add column vinculado_a uuid unique references public.pagos (id);
alter table public.pagos drop constraint pagos_estado_check;
alter table public.pagos add constraint pagos_estado_check
  check (estado in ('en_revision', 'validado', 'observado', 'anulado', 'vinculado'));
alter table public.pagos add constraint pagos_vinculado_check check (
  (estado = 'vinculado') = (vinculado_a is not null) and vinculado_a is distinct from id
);

create index pagos_huella_idx on public.pagos (huella_archivo) where huella_archivo is not null;

-- ─── Propuestas ────────────────────────────────────────────────────────────

create table public.propuestas_pago (
  id uuid primary key default gen_random_uuid(),
  pago_id uuid not null unique references public.pagos (id),
  -- cargos: destinos elegidos, con excedente marcado como crédito si lo hay.
  -- anticipo: todo como saldo a favor, confirmado por la familia.
  -- ayuda: sin reparto; la administración decide antes de validar.
  modo text not null check (modo in ('cargos', 'anticipo', 'ayuda')),
  declarado_centavos integer not null check (declarado_centavos between 1 and 10000000),
  lineas_centavos integer not null check (lineas_centavos >= 0),
  credito_centavos integer not null check (credito_centavos >= 0),
  por_asignar_centavos integer not null check (por_asignar_centavos >= 0),
  -- Comprobante observado al que responde este envío. El anterior se conserva.
  sustituye_pago_id uuid unique references public.pagos (id),
  -- Huella de lo pedido: un reintento con la misma clave debe pedir lo mismo.
  huella text not null check (huella ~ '^[0-9a-f]{32}$'),
  enviada_por uuid not null references auth.users (id),
  enviada_en timestamptz not null default now(),
  check (lineas_centavos + credito_centavos + por_asignar_centavos = declarado_centavos),
  check (modo <> 'cargos' or (lineas_centavos > 0 and por_asignar_centavos = 0)),
  check (modo <> 'anticipo' or (credito_centavos = declarado_centavos)),
  check (modo <> 'ayuda' or (por_asignar_centavos = declarado_centavos)),
  check (sustituye_pago_id is distinct from pago_id)
);

create table public.propuesta_lineas (
  propuesta_id uuid not null references public.propuestas_pago (id),
  cargo_id uuid not null references public.cargos (id),
  importe_centavos integer not null check (importe_centavos between 1 and 10000000),
  -- Cómo estaba el cargo al enviar. La revisión compara con el estado actual.
  cargo_importe_centavos integer not null check (cargo_importe_centavos > 0),
  pendiente_centavos integer not null check (pendiente_centavos >= importe_centavos),
  primary key (propuesta_id, cargo_id)
);
create index propuesta_lineas_cargo_idx on public.propuesta_lineas (cargo_id);

create trigger propuestas_pago_inmutables before update or delete on public.propuestas_pago
  for each row execute function privado.impedir_cambio_movimiento();
create trigger propuesta_lineas_inmutables before update or delete on public.propuesta_lineas
  for each row execute function privado.impedir_cambio_movimiento();

-- ─── Operaciones confirmadas ───────────────────────────────────────────────

create table public.operaciones_cobro (
  id uuid primary key default gen_random_uuid(),
  clave_operacion uuid not null unique,
  huella text not null check (huella ~ '^[0-9a-f]{32}$'),
  -- comprobante: cierre de un comprobante de la familia.
  -- oficina: pago registrado por la administración, ya distribuido.
  -- credito: saldo a favor aplicado a cargos elegidos. Sin dinero nuevo.
  -- reasignacion: aplicaciones de un pago movidas a otros cargos o a crédito.
  -- evidencia / reapertura: un comprobante se vincula a un pago de oficina que
  --   ya registró ese dinero, o deja de estarlo.
  tipo text not null check (tipo in ('comprobante', 'oficina', 'credito', 'reasignacion', 'evidencia', 'reapertura')),
  familia_id uuid not null references public.familias (id),
  pago_id uuid references public.pagos (id),
  propuesta_id uuid references public.propuestas_pago (id),
  pago_vinculado_id uuid references public.pagos (id),
  -- Solo cuando entra dinero: lo recibido es lo aplicado más el crédito.
  recibido_centavos integer check (recibido_centavos between 1 and 10000000),
  credito_centavos integer check (credito_centavos >= 0),
  aplicado_centavos integer not null default 0 check (aplicado_centavos >= 0),
  liberado_centavos integer not null default 0 check (liberado_centavos >= 0),
  movimiento_id uuid unique references public.movimientos_financieros (id),
  motivo_sin_asiento text check (length(motivo_sin_asiento) between 1 and 300),
  -- La familia lee la explicación. La nota es interna.
  explicacion text check (length(explicacion) between 1 and 300),
  nota text check (length(nota) between 1 and 300),
  resultado jsonb not null check (jsonb_typeof(resultado) = 'object'),
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  check ((tipo = 'credito') = (pago_id is null)),
  check (propuesta_id is null or tipo = 'comprobante'),
  check ((tipo in ('evidencia', 'reapertura')) = (pago_vinculado_id is not null)),
  check ((tipo in ('comprobante', 'oficina')) = (recibido_centavos is not null)),
  check ((recibido_centavos is null) = (credito_centavos is null)),
  check (recibido_centavos is null or aplicado_centavos + credito_centavos = recibido_centavos),
  -- Con dinero nuevo, o hay asiento o hay un motivo de por qué falta.
  check ((recibido_centavos is not null) = ((movimiento_id is null) <> (motivo_sin_asiento is null))),
  check (tipo = 'reasignacion' or liberado_centavos = 0)
);
-- Un pago se cierra una sola vez.
create unique index operaciones_cobro_cierre_idx on public.operaciones_cobro (pago_id) where tipo in ('comprobante', 'oficina');
create index operaciones_cobro_pago_idx on public.operaciones_cobro (pago_id, creado_en);
create index operaciones_cobro_familia_idx on public.operaciones_cobro (familia_id, creado_en desc);

-- Movimientos de aplicaciones_pago que produjo cada operación.
create table public.operacion_cobro_aplicaciones (
  aplicacion_id uuid primary key references public.aplicaciones_pago (id),
  operacion_id uuid not null references public.operaciones_cobro (id)
);
create index operacion_cobro_aplicaciones_operacion_idx on public.operacion_cobro_aplicaciones (operacion_id);

create trigger operaciones_cobro_inmutables before update or delete on public.operaciones_cobro
  for each row execute function privado.impedir_cambio_movimiento();
create trigger operacion_cobro_aplicaciones_inmutables before update or delete on public.operacion_cobro_aplicaciones
  for each row execute function privado.impedir_cambio_movimiento();

-- ─── Garantías al confirmar la transacción ─────────────────────────────────

-- La propuesta coincide con su comprobante y con la suma de sus líneas.
create function privado.comprobar_propuesta()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.lineas_centavos <> (select coalesce(sum(importe_centavos), 0) from public.propuesta_lineas where propuesta_id = new.id)
    or not exists (select 1 from public.pagos where id = new.pago_id and origen = 'familia'
      and importe_declarado_centavos = new.declarado_centavos) then
    raise exception 'La distribución propuesta no coincide con el comprobante.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger propuestas_pago_coherentes after insert on public.propuestas_pago
  deferrable initially deferred for each row execute function privado.comprobar_propuesta();

-- La operación coincide con las aplicaciones que dice haber producido.
create function privado.comprobar_operacion_cobro()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aplicado bigint;
  v_liberado bigint;
begin
  select coalesce(sum(a.importe_centavos) filter (where a.importe_centavos > 0), 0),
    coalesce(-sum(a.importe_centavos) filter (where a.importe_centavos < 0), 0)
  into v_aplicado, v_liberado
  from public.operacion_cobro_aplicaciones o join public.aplicaciones_pago a on a.id = o.aplicacion_id
  where o.operacion_id = new.id;
  if (v_aplicado, v_liberado) is distinct from (new.aplicado_centavos::bigint, new.liberado_centavos::bigint) then
    raise exception 'La operación no coincide con sus aplicaciones.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger operaciones_cobro_coherentes after insert on public.operaciones_cobro
  deferrable initially deferred for each row execute function privado.comprobar_operacion_cobro();

-- Un comprobante con propuesta solo se valida con el cierre. Una versión
-- anterior de la aplicación que llame a admin_validar_pago no puede saltarse
-- la distribución: la transacción se rechaza entera al confirmar.
create function privado.exigir_cierre_propuesta()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.propuestas_pago where pago_id = new.id)
    and not exists (select 1 from public.operaciones_cobro where pago_id = new.id and tipo = 'comprobante') then
    raise exception 'Este comprobante tiene una distribución propuesta. Revísala y confirma todo junto.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger pagos_cierre_propuesta after update of estado on public.pagos
  deferrable initially deferred for each row
  when (new.estado = 'validado' and old.estado is distinct from 'validado')
  execute function privado.exigir_cierre_propuesta();

revoke all on function privado.comprobar_propuesta(), privado.comprobar_operacion_cobro(), privado.exigir_cierre_propuesta()
  from public, anon, authenticated;

-- ─── Lectura ───────────────────────────────────────────────────────────────

alter table public.propuestas_pago enable row level security;
alter table public.propuesta_lineas enable row level security;
alter table public.operaciones_cobro enable row level security;
alter table public.operacion_cobro_aplicaciones enable row level security;
revoke all on public.propuestas_pago, public.propuesta_lineas, public.operaciones_cobro, public.operacion_cobro_aplicaciones
  from anon, authenticated;
grant select on public.propuestas_pago, public.propuesta_lineas, public.operaciones_cobro, public.operacion_cobro_aplicaciones
  to authenticated;

-- La propuesta se ve con su pago. Una línea exige además ver hoy el cargo: si
-- se pierde el vínculo con el alumno, deja de leerse.
create policy "propuestas de pagos visibles" on public.propuestas_pago for select to authenticated
  using (pago_id in (select p.id from public.pagos p));
create policy "líneas de propuestas y cargos visibles" on public.propuesta_lineas for select to authenticated
  using (propuesta_id in (select p.id from public.propuestas_pago p) and cargo_id in (select c.id from public.cargos c));
-- Las operaciones llevan notas, cuentas y coincidencias internas. La familia
-- lee su resultado con resultado_pago.
create policy "administración lee operaciones de cobro" on public.operaciones_cobro for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee aplicaciones de operaciones" on public.operacion_cobro_aplicaciones for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Políticas pendientes del propietario ──────────────────────────────────

-- D037 deja dos decisiones abiertas. Se trabaja con la recomendación de la
-- ficha y se cambian aquí sin tocar las funciones:
-- · asiento_pendiente: confirmar un pago sin cuenta, con motivo y tarea visible.
--   En falso, no se confirma hasta conocer la cuenta.
-- · pausar_reclamos: no reclamar lo que tiene un comprobante en revisión.
create table privado.politicas_cobro (
  unica boolean primary key default true check (unica),
  asiento_pendiente boolean not null default true,
  pausar_reclamos boolean not null default true
);
insert into privado.politicas_cobro default values;
revoke all on privado.politicas_cobro from public, anon, authenticated;

-- ─── Identidad del pago ────────────────────────────────────────────────────

-- Igual que en T020 y, además, el mismo archivo se detecta también en otra
-- familia, y un archivo ya vinculado a un pago de oficina cuenta como ese pago.
-- La referencia sigue comparándose solo dentro de la familia (T020).
drop function privado.coincidencias_pago(uuid, text, integer, date, text, text, uuid);
create function privado.coincidencias_pago(
  p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid
)
returns table (pago_id uuid, motivo text, estado text, origen text, medio text, importe_centavos integer,
  fecha_pago date, referencia text, recibo_numero integer, otra_familia boolean)
language sql stable
set search_path = ''
as $$
  with dato as (select privado.normalizar_referencia(p_referencia) as referencia),
  mismo_archivo as (
    select p.id from public.pagos p where p_huella is not null and p.huella_archivo = p_huella
      and p.estado in ('en_revision', 'validado')
    union
    select p.vinculado_a from public.pagos p where p_huella is not null and p.huella_archivo = p_huella
      and p.estado = 'vinculado'
  ),
  candidatos as (
    select a.id, 1 as prioridad, 'archivo' as motivo from mismo_archivo a
    union all
    select p.id, 2, 'referencia' from public.pagos p, dato d
    where p.familia_id = p_familia and p.referencia_normalizada = d.referencia and p.medio = p_medio
      and coalesce(p.importe_centavos, p.importe_declarado_centavos) = p_importe
    union all
    select p.id, 3, 'fecha_importe' from public.pagos p, dato d
    where p.familia_id = p_familia and p.medio = 'transferencia' and p_medio = 'transferencia' and p.fecha_pago = p_fecha
      and coalesce(p.importe_centavos, p.importe_declarado_centavos) = p_importe
      and (p.referencia_normalizada is null or d.referencia is null)
  ),
  unicos as (select distinct on (id) id, motivo from candidatos order by id, prioridad)
  select p.id, u.motivo, p.estado, p.origen, p.medio, coalesce(p.importe_centavos, p.importe_declarado_centavos),
    p.fecha_pago, p.referencia, p.recibo_numero, p.familia_id <> p_familia
  from unicos u join public.pagos p on p.id = u.id
  where p.estado in ('en_revision', 'validado') and p.id is distinct from p_excluir
  order by p.registrado_en, p.id
$$;

create function privado.consultar_coincidencias(
  p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid
)
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.pago_id, 'motivo', c.motivo, 'estado', c.estado, 'origen', c.origen, 'medio', c.medio,
    'importe_centavos', c.importe_centavos, 'fecha_pago', c.fecha_pago, 'referencia', c.referencia,
    'recibo_numero', c.recibo_numero, 'otra_familia', c.otra_familia)), '[]'::jsonb)
  from privado.coincidencias_pago(p_familia, p_medio, p_importe, p_fecha, p_referencia, p_huella, p_excluir) c
$$;

-- Dos familias distintas no comparten bloqueo: el candado del archivo ordena
-- dos operaciones con el mismo comprobante para que la segunda vea a la
-- primera. Dura hasta el fin de la transacción.
create function privado.bloquear_archivo(p_huella text)
returns void
language sql
set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended(p_huella, 27)) where p_huella is not null $$;

-- La usan el registro y la validación, antiguos y nuevos, justo antes de
-- confirmar: primero el candado y después la consulta.
create or replace function privado.coincidencias_json(
  p_familia uuid, p_medio text, p_importe integer, p_fecha date, p_referencia text, p_huella text, p_excluir uuid
)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
begin
  perform privado.bloquear_archivo(p_huella);
  return privado.consultar_coincidencias(p_familia, p_medio, p_importe, p_fecha, p_referencia, p_huella, p_excluir);
end;
$$;

revoke all on function privado.coincidencias_pago(uuid, text, integer, date, text, text, uuid),
  privado.consultar_coincidencias(uuid, text, integer, date, text, text, uuid), privado.bloquear_archivo(text)
  from public, anon, authenticated;

-- ─── Destinos ──────────────────────────────────────────────────────────────

-- Líneas de una distribución: [{cargo_id, importe_centavos, pendiente_centavos,
-- en_revision_otros_centavos}]. Los dos últimos son lo que se veía en pantalla.
create function privado.leer_destinos(p_lineas jsonb)
returns table (orden integer, cargo_id uuid, importe integer, pendiente integer, en_revision_otros integer)
language plpgsql immutable
set search_path = ''
as $$
declare
  v_linea jsonb;
  v_vistos uuid[] := '{}';
begin
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then
    raise exception 'La distribución no es válida. Recarga la página.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 100 then
    raise exception 'Una distribución admite hasta 100 cargos.' using errcode = 'P0001';
  end if;
  orden := 0;
  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    orden := orden + 1;
    begin
      if jsonb_typeof(v_linea -> 'importe_centavos') is distinct from 'number'
        or coalesce(jsonb_typeof(v_linea -> 'pendiente_centavos'), 'null') not in ('number', 'null')
        or coalesce(jsonb_typeof(v_linea -> 'en_revision_otros_centavos'), 'null') not in ('number', 'null') then
        raise exception 'tipo';
      end if;
      cargo_id := (v_linea ->> 'cargo_id')::uuid;
      importe := (v_linea ->> 'importe_centavos')::integer;
      pendiente := (v_linea ->> 'pendiente_centavos')::integer;
      en_revision_otros := coalesce((v_linea ->> 'en_revision_otros_centavos')::integer, 0);
      if cargo_id is null then
        raise exception 'cargo';
      end if;
    exception when others then
      raise exception 'La distribución no es válida. Recarga la página.' using errcode = 'P0001';
    end;
    if importe < 1 or importe > 10000000 then
      raise exception 'Cada importe debe ser mayor que cero y como máximo USD 100.000.' using errcode = 'P0001';
    end if;
    if cargo_id = any (v_vistos) then
      raise exception 'La distribución repite un cargo.' using errcode = 'P0001';
    end if;
    v_vistos := v_vistos || cargo_id;
    return next;
  end loop;
end;
$$;

-- Estado actual de los cargos indicados o, sin lista, de los que la familia
-- puede pagar hoy. en_revision_otros es lo que otros comprobantes en revisión
-- proponen para el mismo cargo; es información de la administración.
create function privado.estado_destinos(p_familia uuid, p_cargos uuid[], p_excluir_pago uuid)
returns table (cargo_id uuid, importe_centavos integer, aplicado_centavos integer, pendiente_centavos integer,
  en_revision_otros_centavos integer, estado text)
language sql stable
security definer
set search_path = ''
as $$
  with alcance as (
    select c.id from public.cargos c where c.id = any (p_cargos)
    union
    select c.id from public.familia_alumnos fa join public.cargos c on c.alumno_id = fa.alumno_id
    where p_cargos is null and fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
      and c.anulado_en is null
    union
    select c.id from public.cargos c where p_cargos is null and c.familia_id = p_familia and c.anulado_en is null
  )
  select c.id, c.importe_centavos, s.aplicado, c.importe_centavos - s.aplicado, r.total,
    case
      when not (case when c.origen = 'tienda' then c.familia_id = p_familia
        else exists (select 1 from public.familia_alumnos fa where fa.familia_id = p_familia and fa.alumno_id = c.alumno_id
          and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)) end) then 'sin_vinculo'
      when c.anulado_en is not null then 'anulado'
      when p.estado = 'confirmado' and not privado.reserva_vigente(p.id) then 'reserva_vencida'
      when c.importe_centavos <= s.aplicado then 'pagado'
      else 'vigente'
    end
  from alcance x
  join public.cargos c on c.id = x.id
  left join public.pedidos p on p.id = c.pedido_id
  cross join lateral (select coalesce(sum(a.importe_centavos), 0)::integer as aplicado
    from public.aplicaciones_pago a where a.cargo_id = c.id) s
  cross join lateral (select least(coalesce(sum(l.importe_centavos), 0), 2147483647)::integer as total
    from public.propuesta_lineas l join public.propuestas_pago pr on pr.id = l.propuesta_id
    join public.pagos g on g.id = pr.pago_id
    where l.cargo_id = c.id and g.estado = 'en_revision' and g.id is distinct from p_excluir_pago) r
  where p_cargos is not null or c.importe_centavos > s.aplicado
$$;

-- Bloquea los cargos por id y compara cada destino con lo que vio quien
-- confirma. Cualquier diferencia detiene la operación con LFC02 y el detalle.
-- p_liberadas: aplicaciones que la misma operación va a compensar.
create function privado.exigir_destinos(p_familia uuid, p_lineas jsonb, p_excluir_pago uuid, p_liberadas uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cargos uuid[];
  v_cambios jsonb;
begin
  select coalesce(array_agg(l.cargo_id), '{}') into v_cargos from privado.leer_destinos(p_lineas) l;
  perform 1 from public.cargos
  where id = any (v_cargos) or id in (select a.cargo_id from public.aplicaciones_pago a where a.id = any (p_liberadas))
  order by id for update;
  if exists (select 1 from privado.leer_destinos(p_lineas) l where l.pendiente is null) then
    raise exception 'Falta el saldo revisado de cada cargo. Recarga la página.' using errcode = 'P0001';
  end if;
  -- Consulta posterior al bloqueo: ve lo que confirmó quien iba delante.
  select jsonb_agg(jsonb_build_object('cargo_id', l.cargo_id, 'importe_centavos', l.importe,
    'motivo', case
      when e.cargo_id is null then 'inexistente'
      when e.estado not in ('vigente', 'pagado') then e.estado
      when e.pendiente_centavos <> l.pendiente then 'saldo'
      when e.en_revision_otros_centavos <> l.en_revision_otros then 'otro_comprobante'
      else 'excede'
    end,
    'antes', jsonb_build_object('pendiente_centavos', l.pendiente, 'en_revision_otros_centavos', l.en_revision_otros),
    'ahora', jsonb_build_object('pendiente_centavos', case when e.estado in ('vigente', 'pagado') then e.pendiente_centavos else 0 end,
      'en_revision_otros_centavos', coalesce(e.en_revision_otros_centavos, 0), 'estado', coalesce(e.estado, 'inexistente')))
    order by l.orden)
  into v_cambios
  from privado.leer_destinos(p_lineas) l
  left join privado.estado_destinos(p_familia, v_cargos, p_excluir_pago) e on e.cargo_id = l.cargo_id
  left join lateral (select coalesce(sum(a.importe_centavos), 0)::integer as total from public.aplicaciones_pago a
    where a.id = any (p_liberadas) and a.cargo_id = l.cargo_id) lib on true
  where e.cargo_id is null
    or e.estado not in ('vigente', 'pagado')
    or e.pendiente_centavos <> l.pendiente
    or e.en_revision_otros_centavos <> l.en_revision_otros
    or l.importe > e.pendiente_centavos + lib.total;
  if v_cambios is not null then
    raise exception 'La cuenta cambió desde que la revisaste. No se confirmó nada: revisa los cargos señalados.'
      using errcode = 'LFC02', detail = v_cambios::text;
  end if;
end;
$$;

revoke all on function privado.leer_destinos(jsonb), privado.estado_destinos(uuid, uuid[], uuid),
  privado.exigir_destinos(uuid, jsonb, uuid, uuid[]) from public, anon, authenticated;

-- ─── Envío de la familia ───────────────────────────────────────────────────

-- Registra el comprobante ya subido y su propuesta en la misma transacción.
-- Solo el servidor la llama, después de validar la sesión y el archivo. No
-- cambia deudas, créditos, reservas ni caja. Repetir la clave con los mismos
-- datos devuelve lo registrado, aunque la cuenta haya cambiado mientras tanto.
create function public.familia_enviar_comprobante(
  p_usuario uuid, p_familia uuid, p_ruta text, p_nombre text, p_importe_centavos integer, p_fecha date,
  p_referencia text, p_huella text, p_modo text, p_credito_centavos integer, p_lineas jsonb, p_sustituye uuid, p_clave uuid
)
returns table (pago_id uuid, propuesta_id uuid, nuevo boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_registro record;
  v_huella text;
  v_lineas bigint;
  v_credito integer := coalesce(p_credito_centavos, 0);
  v_previa public.propuestas_pago;
  v_propuesta uuid;
  v_cambios jsonb;
  v_repetido public.pagos;
begin
  if p_modo is null or p_modo not in ('cargos', 'anticipo', 'ayuda') then
    raise exception 'Elige qué estás pagando, déjalo como anticipo o pide ayuda.' using errcode = 'P0001';
  end if;
  select coalesce(sum(l.importe), 0) into v_lineas from privado.leer_destinos(p_lineas) l;
  v_huella := md5(jsonb_build_object('modo', p_modo, 'credito', v_credito, 'sustituye', p_sustituye,
    'lineas', (select coalesce(jsonb_agg(jsonb_build_array(l.cargo_id, l.importe) order by l.cargo_id), '[]')
      from privado.leer_destinos(p_lineas) l))::text);

  -- Comprueba familia, archivo, datos y clave como en T006.
  select * into v_registro from public.familia_registrar_comprobante(p_usuario, p_familia, p_ruta, p_nombre,
    p_importe_centavos, p_fecha, p_referencia, p_clave, p_huella);
  if not v_registro.nuevo then
    select * into v_previa from public.propuestas_pago pr where pr.pago_id = v_registro.pago_id;
    if v_previa.id is null or v_previa.huella <> v_huella then
      perform privado.clave_reutilizada();
    end if;
    return query select v_registro.pago_id, v_previa.id, false;
    return;
  end if;

  if v_credito < 0 then
    raise exception 'El saldo a favor no puede ser negativo.' using errcode = 'P0001';
  end if;
  if p_modo = 'cargos' and v_lineas = 0 then
    raise exception 'Elige al menos un cargo.' using errcode = 'P0001';
  end if;
  if p_modo <> 'cargos' and v_lineas > 0 then
    raise exception 'Un anticipo o una ayuda no llevan cargos elegidos.' using errcode = 'P0001';
  end if;
  if p_modo = 'ayuda' and v_credito <> 0 then
    raise exception 'Al pedir ayuda, el importe queda por asignar.' using errcode = 'P0001';
  end if;
  if p_modo <> 'ayuda' and v_lineas + v_credito <> p_importe_centavos then
    raise exception 'La distribución suma % y transferiste %. Ajusta los importes o marca el resto como saldo a favor.',
      privado.usd(least(v_lineas + v_credito, 2147483647)::integer), privado.usd(p_importe_centavos) using errcode = 'P0001';
  end if;
  if p_sustituye is not null and not exists (select 1 from public.pagos p
    where p.id = p_sustituye and p.familia_id = p_familia and p.origen = 'familia' and p.estado = 'observado') then
    raise exception 'El comprobante que corriges no está esperando corrección.' using errcode = 'P0001';
  end if;

  -- Cargos por id y después el archivo, en el orden común.
  perform 1 from public.cargos c where c.id in (select l.cargo_id from privado.leer_destinos(p_lineas) l) order by c.id for key share;
  perform privado.bloquear_archivo(p_huella);
  select p.* into v_repetido from public.pagos p
  where p.familia_id = p_familia and p.huella_archivo = p_huella and p.id <> v_registro.pago_id
    and p.estado in ('en_revision', 'validado', 'vinculado')
  order by p.registrado_en limit 1;
  if found then
    raise exception 'Ya enviaste este mismo archivo el %. Si es otra transferencia, adjunta su propio comprobante.',
      to_char(v_repetido.registrado_en at time zone 'America/Guayaquil', 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  -- Un cargo ajeno o inexistente se rechaza sin decir cuál de los dos es.
  if exists (
    select 1 from privado.leer_destinos(p_lineas) l
    left join privado.estado_destinos(p_familia, (select array_agg(x.cargo_id) from privado.leer_destinos(p_lineas) x), null) e
      on e.cargo_id = l.cargo_id
    left join public.cargos c on c.id = l.cargo_id
    left join public.alumnos a on a.id = c.alumno_id
    where e.cargo_id is null or e.estado = 'sin_vinculo' or a.archivado_en is not null
  ) then
    raise exception 'Uno de los cargos no pertenece a esa cuenta familiar.' using errcode = '42501';
  end if;
  select jsonb_agg(jsonb_build_object('cargo_id', l.cargo_id, 'importe_centavos', l.importe,
    'motivo', case when e.estado = 'vigente' then 'excede' else e.estado end,
    'ahora', jsonb_build_object('pendiente_centavos', case when e.estado in ('vigente', 'pagado') then e.pendiente_centavos else 0 end,
      'estado', e.estado)) order by l.orden)
  into v_cambios
  from privado.leer_destinos(p_lineas) l
  join privado.estado_destinos(p_familia, (select array_agg(x.cargo_id) from privado.leer_destinos(p_lineas) x), null) e
    on e.cargo_id = l.cargo_id
  where e.estado <> 'vigente' or l.importe > e.pendiente_centavos;
  if v_cambios is not null then
    raise exception 'Uno de los cargos cambió. Revisa los importes antes de enviar.' using errcode = 'LFC02', detail = v_cambios::text;
  end if;

  begin
    insert into public.propuestas_pago (pago_id, modo, declarado_centavos, lineas_centavos, credito_centavos,
      por_asignar_centavos, sustituye_pago_id, huella, enviada_por)
    values (v_registro.pago_id, p_modo, p_importe_centavos, v_lineas, v_credito,
      case when p_modo = 'ayuda' then p_importe_centavos else 0 end, p_sustituye, v_huella, p_usuario)
    returning id into v_propuesta;
  exception when unique_violation then
    raise exception 'Ya enviaste otro comprobante para esa corrección.' using errcode = 'P0001';
  end;
  insert into public.propuesta_lineas (propuesta_id, cargo_id, importe_centavos, cargo_importe_centavos, pendiente_centavos)
  select v_propuesta, l.cargo_id, l.importe, e.importe_centavos, e.pendiente_centavos
  from privado.leer_destinos(p_lineas) l
  join privado.estado_destinos(p_familia, (select array_agg(x.cargo_id) from privado.leer_destinos(p_lineas) x), null) e
    on e.cargo_id = l.cargo_id
  order by l.cargo_id;
  perform privado.registrar('pago', v_registro.pago_id, null, 'proponer_distribucion',
    jsonb_build_object('familia_id', p_familia, 'propuesta_id', v_propuesta, 'modo', p_modo, 'aplicar_centavos', v_lineas,
      'credito_centavos', v_credito, 'sustituye', p_sustituye), p_usuario);
  return query select v_registro.pago_id, v_propuesta, true;
end;
$$;

revoke all on function public.familia_enviar_comprobante(uuid, uuid, text, text, integer, date, text, text, text, integer, jsonb, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.familia_enviar_comprobante(uuid, uuid, text, text, integer, date, text, text, text, integer, jsonb, uuid, uuid)
  to service_role;

-- Archivos subidos hace más de p_horas que ningún pago registró. El envío no
-- borra ante un error porque la respuesta pudo perderse; la limpieza parte de
-- esta lista. El mínimo de un día deja terminar cualquier reintento.
create function public.servicio_comprobantes_huerfanos(p_horas integer default 24)
returns table (ruta text, creado_en timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select o.name, o.created_at from storage.objects o
  where o.bucket_id = 'comprobantes-pagos'
    and o.created_at < now() - make_interval(hours => greatest(coalesce(p_horas, 24), 24))
    and not exists (select 1 from public.pagos p where p.ruta = o.name)
  order by o.created_at, o.name
$$;
revoke all on function public.servicio_comprobantes_huerfanos(integer) from public, anon, authenticated;
grant execute on function public.servicio_comprobantes_huerfanos(integer) to service_role;
-- ─── Piezas del cierre ─────────────────────────────────────────────────────

-- Resultado de una clave ya usada. Con otros datos, se rechaza.
create function privado.cobro_repetido(p_clave uuid, p_huella text)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_previa public.operaciones_cobro;
begin
  select * into v_previa from public.operaciones_cobro where clave_operacion = p_clave;
  if not found then
    return null;
  end if;
  if v_previa.huella <> p_huella then
    perform privado.clave_reutilizada();
  end if;
  return v_previa.resultado || jsonb_build_object('operacion_id', v_previa.id, 'repetido', true);
end;
$$;

-- Aplica las líneas de un pago ya validado con la función de siempre.
create function privado.aplicar_destinos(p_pago uuid, p_lineas jsonb, p_clave uuid)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_linea record;
  v_hechas uuid[] := '{}';
begin
  for v_linea in select * from privado.leer_destinos(p_lineas) order by orden loop
    v_hechas := v_hechas || public.admin_aplicar_pago(p_pago, v_linea.cargo_id, v_linea.importe,
      md5(p_clave::text || ':' || p_pago::text || ':' || v_linea.cargo_id::text)::uuid);
  end loop;
  return v_hechas;
end;
$$;

-- Registra el ingreso del pago o, si se pidió expresamente y la política lo
-- admite, deja constancia de que falta. Nunca elige por su cuenta.
create function privado.asentar_cobro(p_pago uuid, p_cuenta uuid, p_fecha date, p_motivo text, p_clave uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_cuenta is not null then
    if p_motivo is not null then
      raise exception 'Elige una cuenta o deja el registro pendiente, no las dos cosas.' using errcode = 'P0001';
    end if;
    return public.admin_registrar_pago_en_cuenta(p_pago, p_cuenta, p_fecha, md5(p_clave::text || ':caja')::uuid);
  end if;
  if not (select asiento_pendiente from privado.politicas_cobro) then
    raise exception 'Elige la cuenta donde entró el dinero.' using errcode = 'P0001';
  end if;
  if p_motivo is null then
    raise exception 'Elige la cuenta donde entró el dinero o explica por qué queda pendiente.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

-- Guarda la operación, enlaza sus aplicaciones y devuelve su resultado.
create function privado.guardar_cobro(p_operacion public.operaciones_cobro, p_aplicaciones uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_pago public.pagos;
  v_resultado jsonb;
begin
  select * into v_pago from public.pagos where id = p_operacion.pago_id;
  v_resultado := jsonb_strip_nulls(jsonb_build_object(
    'tipo', p_operacion.tipo, 'familia_id', p_operacion.familia_id, 'pago_id', p_operacion.pago_id,
    'recibo_numero', v_pago.recibo_numero, 'pago_vinculado_id', p_operacion.pago_vinculado_id,
    'recibido_centavos', p_operacion.recibido_centavos, 'aplicado_centavos', p_operacion.aplicado_centavos,
    'liberado_centavos', p_operacion.liberado_centavos, 'credito_centavos', p_operacion.credito_centavos,
    'movimiento_id', p_operacion.movimiento_id, 'asiento_pendiente', p_operacion.motivo_sin_asiento is not null))
    || jsonb_build_object('aplicaciones', (select coalesce(jsonb_agg(jsonb_build_object('aplicacion_id', a.id, 'pago_id', a.pago_id,
      'recibo_numero', p.recibo_numero, 'cargo_id', a.cargo_id, 'importe_centavos', a.importe_centavos,
      'pendiente_despues_centavos', c.importe_centavos - privado.aplicado_a_cargo(c.id)) order by x.n), '[]')
      from unnest(p_aplicaciones) with ordinality x (id, n)
      join public.aplicaciones_pago a on a.id = x.id join public.pagos p on p.id = a.pago_id join public.cargos c on c.id = a.cargo_id));
  begin
    insert into public.operaciones_cobro (id, clave_operacion, huella, tipo, familia_id, pago_id, propuesta_id, pago_vinculado_id,
      recibido_centavos, credito_centavos, aplicado_centavos, liberado_centavos, movimiento_id, motivo_sin_asiento, explicacion,
      nota, resultado, creado_por)
    values (v_id, p_operacion.clave_operacion, p_operacion.huella, p_operacion.tipo, p_operacion.familia_id, p_operacion.pago_id,
      p_operacion.propuesta_id, p_operacion.pago_vinculado_id, p_operacion.recibido_centavos, p_operacion.credito_centavos,
      p_operacion.aplicado_centavos, coalesce(p_operacion.liberado_centavos, 0), p_operacion.movimiento_id,
      p_operacion.motivo_sin_asiento, p_operacion.explicacion, p_operacion.nota, v_resultado, p_operacion.creado_por);
  exception when unique_violation then
    -- La misma clave se usó a la vez en otra cuenta: esta operación se deshace.
    perform privado.clave_reutilizada();
  end;
  insert into public.operacion_cobro_aplicaciones (aplicacion_id, operacion_id) select x, v_id from unnest(p_aplicaciones) x;
  perform privado.registrar('operacion_cobro', v_id, null, 'cobro_' || p_operacion.tipo,
    v_resultado || jsonb_strip_nulls(jsonb_build_object('explicacion', p_operacion.explicacion, 'nota', p_operacion.nota,
      'motivo_sin_asiento', p_operacion.motivo_sin_asiento)), p_operacion.creado_por);
  return v_resultado || jsonb_build_object('operacion_id', v_id, 'repetido', false);
end;
$$;

-- Lo recibido se reparte entero y por escrito: cargos más saldo a favor.
create function privado.exigir_reparto(p_recibido integer, p_credito integer, p_lineas jsonb)
returns integer
language plpgsql stable
set search_path = ''
as $$
declare
  v_aplicar bigint;
begin
  perform privado.importe_movimiento(p_recibido);
  if p_credito is null or p_credito < 0 then
    raise exception 'Indica cuánto queda como saldo a favor, aunque sea cero.' using errcode = 'P0001';
  end if;
  select coalesce(sum(l.importe), 0) into v_aplicar from privado.leer_destinos(p_lineas) l;
  if v_aplicar + p_credito <> p_recibido then
    raise exception 'La distribución suma % y se recibieron %. Ajusta los importes o el saldo a favor.',
      privado.usd(least(v_aplicar + p_credito, 2147483647)::integer), privado.usd(p_recibido) using errcode = 'P0001';
  end if;
  return v_aplicar;
end;
$$;

revoke all on function privado.cobro_repetido(uuid, text), privado.aplicar_destinos(uuid, jsonb, uuid),
  privado.asentar_cobro(uuid, uuid, date, text, uuid), privado.guardar_cobro(public.operaciones_cobro, uuid[]),
  privado.exigir_reparto(integer, integer, jsonb) from public, anon, authenticated;

-- ─── Cierre de un comprobante ──────────────────────────────────────────────

-- Una confirmación: valida el pago, emite su recibo, aplica cada línea, deja el
-- resto declarado como saldo a favor y registra un solo ingreso. O todo o nada.
create function public.admin_cerrar_comprobante(
  p_pago uuid, p_recibido_centavos integer, p_credito_centavos integer, p_lineas jsonb,
  p_cuenta uuid, p_fecha_ingreso date, p_motivo_sin_asiento text,
  p_explicacion text, p_nota text, p_motivo_coincidencia text, p_clave uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_sin_asiento text := privado.texto_opcional(p_motivo_sin_asiento, 'el motivo', 300);
  v_aplicar integer;
  v_huella text;
  v_previo jsonb;
  v_familia uuid;
  v_pago public.pagos;
  v_propuesta public.propuestas_pago;
  v_operacion public.operaciones_cobro;
  v_hechas uuid[];
begin
  perform privado.exigir_clave(p_clave);
  v_aplicar := privado.exigir_reparto(p_recibido_centavos, p_credito_centavos, p_lineas);
  v_huella := md5(jsonb_build_array('comprobante', p_pago, p_recibido_centavos, p_credito_centavos, p_lineas, p_cuenta,
    p_fecha_ingreso, v_sin_asiento, v_explicacion, v_nota)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  select familia_id into v_familia from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia for update;
  select * into v_pago from public.pagos where id = p_pago for update;
  -- Otro envío de la misma confirmación pudo terminar mientras esperábamos.
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  if v_pago.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;

  select * into v_propuesta from public.propuestas_pago where pago_id = p_pago;
  -- Con el mismo total y las mismas líneas, el saldo a favor también es el mismo.
  if v_explicacion is null and (p_recibido_centavos <> v_pago.importe_declarado_centavos
    or (v_propuesta.modo in ('cargos', 'anticipo') and exists (
      select 1 from privado.leer_destinos(p_lineas) l
      full join (select * from public.propuesta_lineas where propuesta_id = v_propuesta.id) s on s.cargo_id = l.cargo_id
      where s.importe_centavos is distinct from l.importe))) then
    raise exception 'Lo aprobado es distinto de lo que pidió la familia. Explícale el cambio.' using errcode = 'P0001';
  end if;
  perform privado.exigir_destinos(v_familia, p_lineas, p_pago);

  perform public.admin_validar_pago(p_pago, p_recibido_centavos, p_motivo_coincidencia);
  v_hechas := privado.aplicar_destinos(p_pago, p_lineas, p_clave);
  v_operacion.movimiento_id := privado.asentar_cobro(p_pago, p_cuenta, p_fecha_ingreso, v_sin_asiento, p_clave);

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'comprobante';
  v_operacion.familia_id := v_familia;
  v_operacion.pago_id := p_pago;
  v_operacion.propuesta_id := v_propuesta.id;
  v_operacion.recibido_centavos := p_recibido_centavos;
  v_operacion.credito_centavos := p_credito_centavos;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.motivo_sin_asiento := v_sin_asiento;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

-- ─── Pago de oficina ───────────────────────────────────────────────────────

-- Registra un pago recibido por la administración ya distribuido, con el mismo
-- contrato que el cierre de un comprobante.
create function public.admin_cobrar(
  p_familia uuid, p_medio text, p_fecha date, p_referencia text,
  p_recibido_centavos integer, p_credito_centavos integer, p_lineas jsonb,
  p_cuenta uuid, p_fecha_ingreso date, p_motivo_sin_asiento text,
  p_explicacion text, p_nota text, p_motivo_coincidencia text, p_clave uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_sin_asiento text := privado.texto_opcional(p_motivo_sin_asiento, 'el motivo', 300);
  v_referencia text;
  v_aplicar integer;
  v_huella text;
  v_previo jsonb;
  v_operacion public.operaciones_cobro;
  v_hechas uuid[];
begin
  perform privado.exigir_clave(p_clave);
  v_aplicar := privado.exigir_reparto(p_recibido_centavos, p_credito_centavos, p_lineas);
  v_referencia := privado.validar_datos_pago(p_recibido_centavos, p_fecha, p_referencia);
  v_huella := md5(jsonb_build_array('oficina', p_familia, p_medio, p_fecha, v_referencia, p_recibido_centavos, p_credito_centavos,
    p_lineas, p_cuenta, p_fecha_ingreso, v_sin_asiento, v_explicacion, v_nota)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  perform 1 from public.familias where id = p_familia for update;
  if not found then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  perform privado.exigir_destinos(p_familia, p_lineas, null);

  -- La clave del pago se deriva: una clave usada con el registro anterior no
  -- puede confundirse con esta operación.
  v_operacion.pago_id := public.admin_registrar_pago(p_familia, p_recibido_centavos, p_fecha, p_medio, v_referencia,
    md5(p_clave::text || ':pago')::uuid, p_motivo_coincidencia);
  v_hechas := privado.aplicar_destinos(v_operacion.pago_id, p_lineas, p_clave);
  v_operacion.movimiento_id := privado.asentar_cobro(v_operacion.pago_id, p_cuenta, p_fecha_ingreso, v_sin_asiento, p_clave);

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'oficina';
  v_operacion.familia_id := p_familia;
  v_operacion.recibido_centavos := p_recibido_centavos;
  v_operacion.credito_centavos := p_credito_centavos;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.motivo_sin_asiento := v_sin_asiento;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

-- ─── Saldo a favor ─────────────────────────────────────────────────────────

-- Aplica saldo ya validado a los cargos elegidos. No crea ingresos ni recibos.
-- Consume primero el pago más antiguo, como la aplicación automática. Si el
-- saldo ya no es el que se revisó, no aplica nada.
create function public.admin_aplicar_credito(p_familia uuid, p_disponible_centavos integer, p_lineas jsonb, p_nota text, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_huella text;
  v_previo jsonb;
  v_aplicar bigint;
  v_disponible integer;
  v_linea record;
  v_pago record;
  v_falta integer;
  v_monto integer;
  v_hechas uuid[] := '{}';
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  select coalesce(sum(l.importe), 0) into v_aplicar from privado.leer_destinos(p_lineas) l;
  if v_aplicar = 0 then
    raise exception 'Elige al menos un cargo.' using errcode = 'P0001';
  end if;
  v_huella := md5(jsonb_build_array('credito', p_familia, p_disponible_centavos, p_lineas, v_nota)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  perform 1 from public.familias where id = p_familia for update;
  if not found then
    raise exception 'No existe esa familia.' using errcode = 'P0001';
  end if;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  perform 1 from public.pagos where familia_id = p_familia and estado = 'validado' order by id for update;
  v_disponible := privado.saldo_libre(p_familia);
  if v_disponible is distinct from p_disponible_centavos then
    raise exception 'El saldo a favor cambió desde que lo revisaste. No se aplicó nada.' using errcode = 'LFC02',
      detail = jsonb_build_array(jsonb_build_object('motivo', 'credito',
        'antes', jsonb_build_object('disponible_centavos', p_disponible_centavos),
        'ahora', jsonb_build_object('disponible_centavos', v_disponible)))::text;
  end if;
  if v_aplicar > v_disponible then
    raise exception 'La cuenta solo tiene % a favor.', privado.usd(v_disponible) using errcode = 'P0001';
  end if;
  perform privado.exigir_destinos(p_familia, p_lineas, null);

  for v_linea in select * from privado.leer_destinos(p_lineas) order by orden loop
    v_falta := v_linea.importe;
    for v_pago in
      select p.id, p.importe_centavos - privado.aplicado_de_pago(p.id) as libre from public.pagos p
      where p.familia_id = p_familia and p.estado = 'validado'
        and p.importe_centavos > privado.aplicado_de_pago(p.id)
      order by p.fecha_pago, p.id
    loop
      exit when v_falta = 0;
      v_monto := least(v_pago.libre, v_falta);
      v_hechas := v_hechas || public.admin_aplicar_pago(v_pago.id, v_linea.cargo_id, v_monto,
        md5(p_clave::text || ':' || v_pago.id::text || ':' || v_linea.cargo_id::text)::uuid);
      v_falta := v_falta - v_monto;
    end loop;
  end loop;

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'credito';
  v_operacion.familia_id := p_familia;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

-- ─── Corrección posterior ──────────────────────────────────────────────────

-- Compensa las aplicaciones indicadas de un pago y, en la misma transacción,
-- aplica las líneas nuevas con el saldo del mismo pago. Lo que no se reasigna
-- queda como saldo a favor. Ni la propuesta, ni el recibo, ni el ingreso
-- cambian. Sin líneas, solo libera.
create function public.admin_reasignar_pago(
  p_pago uuid, p_aplicaciones uuid[], p_lineas jsonb, p_motivo text, p_explicacion text, p_clave uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_quitar uuid[];
  v_huella text;
  v_previo jsonb;
  v_familia uuid;
  v_pago public.pagos;
  v_aplicar bigint;
  v_liberar bigint;
  v_id uuid;
  v_hechas uuid[] := '{}';
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  select coalesce(array_agg(distinct x order by x), '{}') into v_quitar from unnest(p_aplicaciones) x where x is not null;
  if cardinality(v_quitar) = 0 then
    raise exception 'Elige qué aplicación corriges.' using errcode = 'P0001';
  end if;
  select coalesce(sum(l.importe), 0) into v_aplicar from privado.leer_destinos(p_lineas) l;
  v_huella := md5(jsonb_build_array('reasignacion', p_pago, v_quitar, p_lineas, v_motivo, v_explicacion)::text);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;

  select familia_id into v_familia from public.pagos where id = p_pago;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia for update;
  select * into v_pago from public.pagos where id = p_pago for update;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo se corrige la distribución de un pago validado.' using errcode = 'P0001';
  end if;
  select sum(a.importe_centavos) into v_liberar from public.aplicaciones_pago a
  where a.id = any (v_quitar) and a.pago_id = p_pago and a.corrige_id is null
    and not exists (select 1 from public.aplicaciones_pago k where k.corrige_id = a.id)
  having count(*) = cardinality(v_quitar);
  if v_liberar is null then
    raise exception 'Una de las aplicaciones ya se corrigió o es de otro pago. Recarga la página.' using errcode = 'P0001';
  end if;
  perform privado.exigir_destinos(v_familia, p_lineas, null, v_quitar);

  foreach v_id in array v_quitar loop
    v_hechas := v_hechas || public.admin_corregir_aplicacion(v_id, v_motivo, md5(p_clave::text || ':corrige:' || v_id::text)::uuid);
  end loop;
  v_hechas := v_hechas || privado.aplicar_destinos(p_pago, p_lineas, p_clave);

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'reasignacion';
  v_operacion.familia_id := v_familia;
  v_operacion.pago_id := p_pago;
  v_operacion.aplicado_centavos := v_aplicar;
  v_operacion.liberado_centavos := v_liberar;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_motivo;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, v_hechas);
end;
$$;

-- ─── Comprobante de un pago ya registrado ──────────────────────────────────

-- La administración ya había registrado este dinero: el comprobante queda como
-- evidencia de ese pago. No hay otro recibo, otro ingreso ni otra aplicación.
create function public.admin_vincular_comprobante(p_comprobante uuid, p_pago uuid, p_explicacion text, p_nota text, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_explicacion text := privado.texto_opcional(p_explicacion, 'la explicación', 300);
  v_nota text := privado.texto_opcional(p_nota, 'la nota interna', 300);
  v_huella text := md5(jsonb_build_array('evidencia', p_comprobante, p_pago, v_explicacion, v_nota)::text);
  v_previo jsonb;
  v_familia uuid;
  v_comprobante public.pagos;
  v_pago public.pagos;
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  select familia_id into v_familia from public.pagos where id = p_comprobante;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = v_familia for update;
  perform 1 from public.pagos where id in (p_comprobante, p_pago) order by id for update;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  select * into v_comprobante from public.pagos where id = p_comprobante;
  select * into v_pago from public.pagos where id = p_pago;
  if v_comprobante.estado <> 'en_revision' then
    raise exception 'El pago ya fue revisado. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_pago.id is null or v_pago.familia_id <> v_familia or v_pago.origen <> 'administracion' or v_pago.estado <> 'validado' then
    raise exception 'Elige un pago vigente que la administración registró para esta misma familia.' using errcode = 'P0001';
  end if;
  if v_pago.medio <> v_comprobante.medio then
    raise exception 'El comprobante es de una transferencia y ese pago se recibió en efectivo.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pagos where vinculado_a = p_pago) then
    raise exception 'Ese pago ya tiene otro comprobante vinculado.' using errcode = 'P0001';
  end if;
  if v_explicacion is null and v_pago.importe_centavos <> v_comprobante.importe_declarado_centavos then
    raise exception 'El comprobante declara % y el pago registrado es de %. Explica la diferencia a la familia.',
      privado.usd(v_comprobante.importe_declarado_centavos), privado.usd(v_pago.importe_centavos) using errcode = 'P0001';
  end if;
  update public.pagos set estado = 'vinculado', vinculado_a = p_pago, revisado_por = v_actor, revisado_en = now()
  where id = p_comprobante;

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'evidencia';
  v_operacion.familia_id := v_familia;
  v_operacion.pago_id := p_comprobante;
  v_operacion.pago_vinculado_id := p_pago;
  v_operacion.aplicado_centavos := 0;
  v_operacion.explicacion := v_explicacion;
  v_operacion.nota := v_nota;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, '{}');
end;
$$;

-- Deshace un vínculo equivocado, o el de un pago que después se anuló: el
-- comprobante vuelve a revisión con su archivo y su propuesta.
create function public.admin_reabrir_comprobante(p_comprobante uuid, p_motivo text, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_huella text := md5(jsonb_build_array('reapertura', p_comprobante, v_motivo)::text);
  v_previo jsonb;
  v_comprobante public.pagos;
  v_operacion public.operaciones_cobro;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = (select familia_id from public.pagos where id = p_comprobante) for update;
  select * into v_comprobante from public.pagos where id = p_comprobante for update;
  v_previo := privado.cobro_repetido(p_clave, v_huella);
  if v_previo is not null then
    return v_previo;
  end if;
  if v_comprobante.estado is distinct from 'vinculado' then
    raise exception 'Solo se reabre un comprobante vinculado a otro pago.' using errcode = 'P0001';
  end if;
  update public.pagos set estado = 'en_revision', vinculado_a = null, revisado_por = null, revisado_en = null
  where id = p_comprobante;

  v_operacion.clave_operacion := p_clave;
  v_operacion.huella := v_huella;
  v_operacion.tipo := 'reapertura';
  v_operacion.familia_id := v_comprobante.familia_id;
  v_operacion.pago_id := p_comprobante;
  v_operacion.pago_vinculado_id := v_comprobante.vinculado_a;
  v_operacion.aplicado_centavos := 0;
  v_operacion.nota := v_motivo;
  v_operacion.creado_por := v_actor;
  return privado.guardar_cobro(v_operacion, '{}');
end;
$$;

-- ─── Consultas ─────────────────────────────────────────────────────────────

-- Todo lo que la administración necesita para confirmar de una vez, en una sola
-- lectura: la cuenta, los cargos que se pueden pagar con lo que hoy les falta,
-- el crédito y, si se abre un comprobante, su propuesta y sus coincidencias.
-- Los valores de cada cargo son los que después se devuelven al confirmar.
create function public.admin_vista_cobro(p_familia uuid, p_pago uuid default null)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_familia uuid := p_familia;
  v_pago public.pagos;
  v_propuesta public.propuestas_pago;
  v_cargos uuid[];
begin
  perform privado.exigir_administrador();
  if p_pago is not null then
    select * into v_pago from public.pagos where id = p_pago;
    if not found or (p_familia is not null and p_familia <> v_pago.familia_id) then
      raise exception 'No existe ese pago.' using errcode = 'P0001';
    end if;
    v_familia := v_pago.familia_id;
    select * into v_propuesta from public.propuestas_pago where pago_id = p_pago;
  end if;
  if not exists (select 1 from public.familias where id = v_familia) then
    raise exception 'No existe esa familia.' using errcode = 'P0001';
  end if;
  -- Los pagables y, además, los que pidió la familia aunque ya no lo sean.
  select array_agg(x.id) into v_cargos from (
    select e.cargo_id as id from privado.estado_destinos(v_familia, null, p_pago) e
    union select l.cargo_id from public.propuesta_lineas l where l.propuesta_id = v_propuesta.id) x;
  return jsonb_build_object(
    'familia', (select jsonb_build_object('id', f.id, 'nombre', f.nombre) from public.familias f where f.id = v_familia),
    'credito_centavos', privado.saldo_libre(v_familia),
    'en_revision_centavos', (select coalesce(sum(p.importe_declarado_centavos), 0) from public.pagos p
      where p.familia_id = v_familia and p.estado = 'en_revision'),
    'asiento_pendiente_permitido', (select asiento_pendiente from privado.politicas_cobro),
    'cargos', (select coalesce(jsonb_agg(jsonb_build_object('cargo_id', c.id, 'origen', c.origen, 'concepto', c.plan_nombre,
        'alumno_id', c.alumno_id, 'alumno', a.nombres || ' ' || a.apellidos, 'pedido_id', c.pedido_id,
        'periodo_desde', c.periodo_desde, 'periodo_hasta', c.periodo_hasta, 'vence_el', c.vence_el,
        'importe_centavos', e.importe_centavos, 'aplicado_centavos', e.aplicado_centavos, 'pendiente_centavos', e.pendiente_centavos,
        'en_revision_otros_centavos', e.en_revision_otros_centavos, 'estado', e.estado,
        'propuesto_centavos', l.importe_centavos, 'pendiente_al_enviar_centavos', l.pendiente_centavos)
        order by c.vence_el, c.emitido_en, c.id), '[]')
      from privado.estado_destinos(v_familia, coalesce(v_cargos, '{}'), p_pago) e
      join public.cargos c on c.id = e.cargo_id
      left join public.alumnos a on a.id = c.alumno_id
      left join public.propuesta_lineas l on l.propuesta_id = v_propuesta.id and l.cargo_id = c.id),
    'pago', case when p_pago is null then null else jsonb_build_object('id', v_pago.id, 'estado', v_pago.estado, 'origen', v_pago.origen,
      'medio', v_pago.medio, 'fecha_pago', v_pago.fecha_pago, 'referencia', v_pago.referencia,
      'declarado_centavos', v_pago.importe_declarado_centavos, 'recibido_centavos', v_pago.importe_centavos) end,
    -- Nulo: el comprobante es anterior a las propuestas.
    'propuesta', case when v_propuesta.id is null then null else jsonb_build_object('id', v_propuesta.id, 'modo', v_propuesta.modo,
      'credito_centavos', v_propuesta.credito_centavos, 'por_asignar_centavos', v_propuesta.por_asignar_centavos,
      'sustituye_pago_id', v_propuesta.sustituye_pago_id, 'enviada_en', v_propuesta.enviada_en) end,
    'coincidencias', case when p_pago is null then '[]'::jsonb else privado.consultar_coincidencias(v_familia, v_pago.medio,
      coalesce(v_pago.importe_centavos, v_pago.importe_declarado_centavos), v_pago.fecha_pago, v_pago.referencia,
      v_pago.huella_archivo, v_pago.id) end);
end;
$$;

-- Lo pedido frente a lo aprobado, para la familia que envió el pago y para la
-- administración. Sin notas, cuentas ni datos de otras familias. Un cargo que
-- la familia ya no puede ver conserva su importe, sin identificarlo.
create function public.resultado_pago(p_pago uuid)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_pago public.pagos;
  v_propuesta public.propuestas_pago;
  v_admin boolean := privado.es_administrador();
begin
  select * into v_pago from public.pagos p
  where p.id = p_pago and (v_admin or p.familia_id in (select privado.familias_vigentes_del_usuario()));
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_propuesta from public.propuestas_pago where pago_id = p_pago;
  return jsonb_build_object(
    'pago_id', v_pago.id, 'estado', v_pago.estado, 'recibo_numero', v_pago.recibo_numero,
    'declarado_centavos', v_pago.importe_declarado_centavos, 'recibido_centavos', v_pago.importe_centavos,
    'modo', v_propuesta.modo, 'credito_pedido_centavos', v_propuesta.credito_centavos,
    'credito_aprobado_centavos', (select o.credito_centavos from public.operaciones_cobro o
      where o.pago_id = p_pago and o.tipo in ('comprobante', 'oficina')),
    'vinculado_a_recibo', (select x.recibo_numero from public.pagos x where x.id = v_pago.vinculado_a),
    'explicaciones', (select coalesce(jsonb_agg(jsonb_build_object('tipo', o.tipo, 'texto', o.explicacion, 'fecha', o.creado_en)
        order by o.creado_en, o.id), '[]')
      from public.operaciones_cobro o where o.pago_id = p_pago and o.explicacion is not null),
    'lineas', (select coalesce(jsonb_agg(jsonb_build_object(
        'cargo_id', case when v.visible then c.id end, 'concepto', case when v.visible then c.plan_nombre end,
        'pedido_centavos', l.importe_centavos, 'aprobado_centavos', coalesce(ap.total, 0)) order by c.vence_el, c.id), '[]')
      from (select importe_centavos, cargo_id from public.propuesta_lineas where propuesta_id = v_propuesta.id) l
      full join (select a.cargo_id, sum(a.importe_centavos)::integer as total
        from public.operaciones_cobro o join public.operacion_cobro_aplicaciones oa on oa.operacion_id = o.id
        join public.aplicaciones_pago a on a.id = oa.aplicacion_id
        where o.pago_id = p_pago and o.tipo in ('comprobante', 'oficina') group by a.cargo_id) ap on ap.cargo_id = l.cargo_id
      join public.cargos c on c.id = coalesce(l.cargo_id, ap.cargo_id)
      cross join lateral (select v_admin or c.familia_id in (select privado.familias_vigentes_del_usuario())
        or c.alumno_id in (select privado.alumnos_vigentes_del_usuario()) as visible) v));
end;
$$;

-- Tarea de Caja y bancos: igual que en T022, con el motivo, el responsable y la
-- antigüedad de los pagos confirmados sin cuenta.
create or replace function public.admin_pagos_por_registrar(p_limite integer default 25, p_desplazamiento integer default 0)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  perform privado.exigir_administrador();
  with filtrados as (
    select p.id, p.familia_id, f.nombre as familia, p.recibo_numero, p.medio, p.fecha_pago, p.importe_centavos,
      p.revisado_en as pendiente_desde, o.motivo_sin_asiento as motivo_pendiente, u.email as responsable
    from public.pagos p
    join public.familias f on f.id = p.familia_id
    left join public.operaciones_cobro o on o.pago_id = p.id and o.tipo in ('comprobante', 'oficina')
    left join auth.users u on u.id = p.revisado_por
    where p.estado = 'validado'
      and coalesce((select sum(m.importe_centavos) from public.movimientos_financieros m where m.pago_id = p.id), 0) = 0
  ),
  pagina as (
    select *, row_number() over (order by fecha_pago desc, recibo_numero desc, id desc) as n from filtrados
    order by n limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'importe_centavos', (select coalesce(sum(importe_centavos), 0) from filtrados),
    'filas', coalesce((select jsonb_agg(to_jsonb(g) - 'n' order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

-- ¿Se debe callar el reclamo de este cargo a esta familia? Sí mientras un
-- comprobante en revisión lo incluya, o mientras la familia tenga uno sin
-- destino (ayuda o anterior a T027). Un anticipo no señala cargos. Al observar,
-- confirmar o anular deja de aplicarse sin más. Los avisos y WhatsApp la
-- usarán en la PR D; hoy no cambia ningún mensaje.
create function privado.reclamo_en_pausa(p_familia uuid, p_cargo uuid)
returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select (select pausar_reclamos from privado.politicas_cobro) and (
    exists (select 1 from public.propuesta_lineas l join public.propuestas_pago pr on pr.id = l.propuesta_id
      join public.pagos p on p.id = pr.pago_id where l.cargo_id = p_cargo and p.estado = 'en_revision')
    or exists (select 1 from public.pagos p left join public.propuestas_pago pr on pr.pago_id = p.id
      where p.familia_id = p_familia and p.estado = 'en_revision' and (pr.id is null or pr.modo = 'ayuda')))
$$;
revoke all on function privado.reclamo_en_pausa(uuid, uuid) from public, anon, authenticated;

revoke all on function
  public.admin_cerrar_comprobante(uuid, integer, integer, jsonb, uuid, date, text, text, text, text, uuid),
  public.admin_cobrar(uuid, text, date, text, integer, integer, jsonb, uuid, date, text, text, text, text, uuid),
  public.admin_aplicar_credito(uuid, integer, jsonb, text, uuid),
  public.admin_reasignar_pago(uuid, uuid[], jsonb, text, text, uuid),
  public.admin_vincular_comprobante(uuid, uuid, text, text, uuid),
  public.admin_reabrir_comprobante(uuid, text, uuid),
  public.admin_vista_cobro(uuid, uuid),
  public.resultado_pago(uuid)
from public, anon;
grant execute on function
  public.admin_cerrar_comprobante(uuid, integer, integer, jsonb, uuid, date, text, text, text, text, uuid),
  public.admin_cobrar(uuid, text, date, text, integer, integer, jsonb, uuid, date, text, text, text, text, uuid),
  public.admin_aplicar_credito(uuid, integer, jsonb, text, uuid),
  public.admin_reasignar_pago(uuid, uuid[], jsonb, text, text, uuid),
  public.admin_vincular_comprobante(uuid, uuid, text, text, uuid),
  public.admin_reabrir_comprobante(uuid, text, uuid),
  public.admin_vista_cobro(uuid, uuid),
  public.resultado_pago(uuid)
to authenticated;
