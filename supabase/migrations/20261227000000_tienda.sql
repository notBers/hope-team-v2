-- T023 (D033): tienda con cargo automático en la cuenta familiar y pago por
-- transferencia con el flujo de comprobantes de Pagos.
--
-- Una familia confirma un pedido a nombre de una cuenta propia. En una sola
-- transacción la base reserva las existencias, crea un cargo de origen
-- «tienda» vinculado al pedido y aplica el saldo a favor con el motor de T021.
-- Lo que falte se paga por transferencia: el comprobante pasa por la revisión
-- de Pagos y la administración lo aplica al cargo como cualquier otro.
--
-- Estados separados:
--   pedido:  confirmado → entregado | cancelado
--   reserva: reservada → entregada | liberada
--   pago:    se deriva del cargo (pendiente, parcial, pagado, anulado)
--
-- Una reserva sigue vigente mientras no venza o si el cargo quedó cubierto
-- antes del vencimiento. Las existencias son las físicas; lo disponible es
-- existencias menos reservas vigentes. Al vencer o cancelar, el cargo se anula
-- después de compensar sus aplicaciones (origen «cancelacion»): el crédito
-- vuelve a quedar a favor del pago y nunca se devuelve dinero automáticamente.
--
-- Orden de bloqueo: familia → variantes (por id) → pedido → pagos (por id) →
-- cargo. Mantiene el de D029 (pagos → cargos → movimientos → cuentas).

-- ─── Configuración ─────────────────────────────────────────────────────────

create table public.tienda_configuracion (
  id boolean primary key default true check (id),
  dias_reserva integer not null default 3 check (dias_reserva between 1 and 30),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id)
);
insert into public.tienda_configuracion (id) values (true);

-- ─── Catálogo ──────────────────────────────────────────────────────────────

create table public.productos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 1 and 120),
  descripcion text check (descripcion is null or length(descripcion) between 1 and 600),
  imagen_ruta text unique,
  creado_en timestamptz not null default now(),
  creado_por uuid not null references auth.users (id),
  archivado_en timestamptz,
  archivado_por uuid references auth.users (id),
  check ((archivado_en is null) = (archivado_por is null))
);

create table public.variantes (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references public.productos (id),
  nombre text not null check (length(nombre) between 1 and 80),
  precio_centavos integer not null check (precio_centavos between 1 and 1000000),
  existencias integer not null default 0 check (existencias >= 0),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz,
  unique (producto_id, nombre)
);
create index variantes_producto_idx on public.variantes (producto_id);

-- ─── Pedidos ───────────────────────────────────────────────────────────────

create table public.pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  familia_id uuid not null references public.familias (id),
  total_centavos integer not null check (total_centavos between 1 and 10000000),
  estado text not null default 'confirmado' check (estado in ('confirmado', 'entregado', 'cancelado')),
  reserva text not null default 'reservada' check (reserva in ('reservada', 'entregada', 'liberada')),
  reserva_vence_en timestamptz not null,
  confirmado_en timestamptz not null default now(),
  confirmado_por uuid not null references auth.users (id),
  clave_operacion uuid not null unique,
  entregado_en timestamptz,
  entregado_por uuid references auth.users (id),
  cancelado_en timestamptz,
  cancelado_por uuid references auth.users (id),
  motivo_cancelacion text check (motivo_cancelacion is null or length(motivo_cancelacion) between 1 and 300),
  clave_cancelacion uuid unique,
  -- La reserva se liberó por vencimiento y no por decisión de alguien.
  cancelado_por_vencimiento boolean not null default false,
  check (not cancelado_por_vencimiento or estado = 'cancelado'),
  check ((estado = 'entregado') = (reserva = 'entregada')),
  check ((estado = 'cancelado') = (reserva = 'liberada')),
  check ((estado = 'entregado') = (entregado_en is not null) and (entregado_en is null) = (entregado_por is null)),
  check ((estado = 'cancelado') = (cancelado_en is not null)
    and (cancelado_en is null) = (cancelado_por is null)
    and (cancelado_en is null) = (motivo_cancelacion is null)
    and (cancelado_en is null) = (clave_cancelacion is null))
);
create index pedidos_familia_idx on public.pedidos (familia_id, confirmado_en desc);
create index pedidos_reservas_idx on public.pedidos (reserva_vence_en) where reserva = 'reservada';

-- Copia de producto, variante, precio y cantidad del momento de la compra.
create table public.pedido_lineas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos (id),
  variante_id uuid not null references public.variantes (id),
  producto_nombre text not null,
  variante_nombre text not null,
  precio_centavos integer not null check (precio_centavos > 0),
  cantidad integer not null check (cantidad between 1 and 20),
  subtotal_centavos integer not null check (subtotal_centavos = precio_centavos * cantidad),
  unique (pedido_id, variante_id)
);
create index pedido_lineas_variante_idx on public.pedido_lineas (variante_id);

-- Registro de cambios de inventario. Una reserva o su liberación no cambian
-- las existencias físicas; la entrega y los ajustes sí.
create table public.inventario_movimientos (
  id uuid primary key default gen_random_uuid(),
  variante_id uuid not null references public.variantes (id),
  tipo text not null check (tipo in ('alta', 'ajuste', 'reserva', 'liberacion', 'entrega')),
  cantidad integer not null check (cantidad <> 0 or tipo = 'alta'),
  existencias_despues integer not null check (existencias_despues >= 0),
  pedido_id uuid references public.pedidos (id),
  motivo text check (motivo is null or length(motivo) between 1 and 300),
  clave_operacion uuid unique,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  check ((tipo in ('reserva', 'liberacion', 'entrega')) = (pedido_id is not null)),
  check (tipo <> 'ajuste' or motivo is not null)
);
create index inventario_movimientos_variante_idx on public.inventario_movimientos (variante_id, creado_en desc);

-- Imágenes de producto en un bucket privado: el servidor las normaliza a
-- JPEG sin metadatos y las entrega a quien puede ver la tienda.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tienda', 'tienda', false, 1048576, array['image/jpeg']);
create policy "tienda solo a través del servidor"
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'tienda')
  with check (bucket_id <> 'tienda');

-- ─── Cargos de tienda ──────────────────────────────────────────────────────

alter table public.cargos
  add column origen text not null default 'academia' check (origen in ('academia', 'tienda')),
  add column familia_id uuid references public.familias (id),
  add column pedido_id uuid unique references public.pedidos (id);
alter table public.cargos
  alter column matricula_id drop not null,
  alter column alumno_id drop not null,
  alter column asignacion_id drop not null,
  alter column plan_id drop not null;
-- Un cargo de academia es de un alumno y su plan; uno de tienda, de la
-- familia y su pedido. No hay cargos mixtos.
alter table public.cargos add constraint cargos_origen_datos_check check (
  (origen = 'academia' and matricula_id is not null and alumno_id is not null and asignacion_id is not null
    and plan_id is not null and familia_id is null and pedido_id is null)
  or (origen = 'tienda' and matricula_id is null and alumno_id is null and asignacion_id is null
    and plan_id is null and familia_id is not null and pedido_id is not null and modo = 'manual')
);
create index cargos_familia_idx on public.cargos (familia_id) where familia_id is not null;

create policy "familia ve cargos de tienda de su cuenta" on public.cargos for select to authenticated
  using (familia_id in (select privado.familias_vigentes_del_usuario()));

-- La cancelación de un pedido compensa sus aplicaciones con su propio origen.
alter table public.aplicaciones_pago drop constraint aplicaciones_pago_origen_check;
alter table public.aplicaciones_pago drop constraint aplicaciones_pago_origen_check2;
alter table public.aplicaciones_pago add constraint aplicaciones_pago_origen_check
  check (origen in ('manual', 'automatica', 'anulacion', 'cancelacion'));
alter table public.aplicaciones_pago add constraint aplicaciones_pago_origen_check2 check (
  (origen = 'automatica' and importe_centavos > 0)
  or (origen in ('anulacion', 'cancelacion') and importe_centavos < 0)
  or origen = 'manual'
);

-- ─── Permisos de lectura ───────────────────────────────────────────────────

alter table public.tienda_configuracion enable row level security;
alter table public.productos enable row level security;
alter table public.variantes enable row level security;
alter table public.pedidos enable row level security;
alter table public.pedido_lineas enable row level security;
alter table public.inventario_movimientos enable row level security;
revoke all on public.tienda_configuracion, public.productos, public.variantes, public.pedidos, public.pedido_lineas,
  public.inventario_movimientos from anon, authenticated;
grant select on public.tienda_configuracion, public.productos, public.variantes, public.pedidos, public.pedido_lineas,
  public.inventario_movimientos to authenticated;

-- El catálogo lo ven la administración y quien tiene una cuenta familiar
-- vigente; un entrenador sin familia no compra.
create function privado.puede_ver_tienda()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select privado.es_administrador() or exists (select 1 from privado.familias_vigentes_del_usuario())
$$;
revoke all on function privado.puede_ver_tienda() from public, anon;
grant execute on function privado.puede_ver_tienda() to authenticated;

create policy "tienda: configuración" on public.tienda_configuracion for select to authenticated
  using ((select privado.puede_ver_tienda()));
create policy "tienda: productos" on public.productos for select to authenticated
  using ((select privado.es_administrador()) or (archivado_en is null and (select privado.puede_ver_tienda())));
create policy "tienda: variantes" on public.variantes for select to authenticated
  using ((select privado.es_administrador()) or (archivado_en is null and (select privado.puede_ver_tienda())));
create policy "tienda: pedidos de la familia" on public.pedidos for select to authenticated
  using ((select privado.es_administrador()) or familia_id in (select privado.familias_vigentes_del_usuario()));
create policy "tienda: líneas de pedidos visibles" on public.pedido_lineas for select to authenticated
  using (pedido_id in (select p.id from public.pedidos p));
create policy "tienda: inventario" on public.inventario_movimientos for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Adaptación de funciones existentes al origen «tienda» ──────────────────

create or replace function privado.familia_responsable_de_cargo(p_cargo uuid, out familia_id uuid, out motivo text)
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_familias uuid[];
begin
  -- Un cargo de tienda pertenece a la familia del pedido.
  select array[c.familia_id] into v_familias
  from public.cargos c join public.familias f on f.id = c.familia_id
  where c.id = p_cargo and c.origen = 'tienda' and f.archivado_en is null;
  if found then
    familia_id := v_familias[1];
    return;
  end if;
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

create or replace function public.admin_aplicar_pago(p_pago uuid, p_cargo uuid, p_importe_centavos integer, p_clave uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_pago public.pagos;
  v_cargo public.cargos;
  v_existente public.aplicaciones_pago;
  v_disponible integer;
  v_pendiente integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  -- Orden de bloqueo: pago y luego cargo.
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_existente from public.aplicaciones_pago where clave_operacion = p_clave;
  if found then
    if (v_existente.pago_id, v_existente.cargo_id, v_existente.importe_centavos) is distinct from (p_pago, p_cargo, p_importe_centavos) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Valida el pago antes de aplicarlo.' using errcode = 'P0001';
  end if;
  select * into v_cargo from public.cargos where id = p_cargo for update;
  if not found then
    raise exception 'No existe ese cargo.' using errcode = 'P0001';
  end if;
  if v_cargo.anulado_en is not null then
    raise exception 'El cargo está anulado.' using errcode = 'P0001';
  end if;
  if v_cargo.origen = 'tienda' then
    if v_cargo.familia_id <> v_pago.familia_id then
      raise exception 'El pedido es de otra familia.' using errcode = 'P0001';
    end if;
  elsif not exists (
    select 1 from public.familia_alumnos
    where familia_id = v_pago.familia_id and alumno_id = v_cargo.alumno_id
      and public.vinculo_vigente(vigente_desde, revocado_en)
  ) then
    raise exception 'El cargo es de un alumno que no está vinculado a la familia que pagó.' using errcode = 'P0001';
  end if;
  if p_importe_centavos is null or p_importe_centavos <= 0 then
    raise exception 'El importe a aplicar debe ser mayor que cero.' using errcode = 'P0001';
  end if;
  v_disponible := v_pago.importe_centavos - privado.aplicado_de_pago(p_pago);
  if v_disponible = 0 then
    raise exception 'El pago ya está aplicado por completo.' using errcode = 'P0001';
  end if;
  if p_importe_centavos > v_disponible then
    raise exception 'El pago solo tiene % disponibles.', privado.usd(v_disponible) using errcode = 'P0001';
  end if;
  v_pendiente := v_cargo.importe_centavos - privado.aplicado_a_cargo(p_cargo);
  if v_pendiente = 0 then
    raise exception 'El cargo ya está pagado.' using errcode = 'P0001';
  end if;
  if p_importe_centavos > v_pendiente then
    raise exception 'El cargo solo tiene % pendientes.', privado.usd(v_pendiente) using errcode = 'P0001';
  end if;
  insert into public.aplicaciones_pago (pago_id, cargo_id, importe_centavos, creado_por, clave_operacion)
  values (p_pago, p_cargo, p_importe_centavos, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('aplicacion_pago', v_id, v_cargo.alumno_id, 'aplicar_pago',
    jsonb_build_object('pago_id', p_pago, 'cargo_id', p_cargo, 'recibo', v_pago.recibo_numero, 'plan_id', v_cargo.plan_id,
      'periodo_desde', v_cargo.periodo_desde, 'periodo_hasta', v_cargo.periodo_hasta, 'importe_centavos', p_importe_centavos), v_actor);
  return v_id;
end;
$$;

create or replace function privado.cargo_en_corte(p_cargo uuid, p_corte date)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.cargos c
    where c.id = p_cargo and (
      (select privado.es_administrador())
      or c.alumno_id in (select privado.alumnos_vigentes_del_usuario())
      or c.familia_id in (select privado.familias_vigentes_del_usuario())
      or exists (
        select 1 from public.aplicaciones_pago a
        join public.pagos p on p.id = a.pago_id
        where a.cargo_id = c.id and p.familia_id in (select privado.familias_vigentes_del_usuario())
      )
    ) and c.anulado_en is null and (p_corte is null or c.periodo_desde <= p_corte))
$$;

create or replace function public.saldos_familias(p_corte date default null)
returns table (familia_id uuid, pagado bigint, aplicado bigint, a_favor bigint, pendiente_alumnos bigint, pagos bigint)
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_corte date := privado.validar_corte(p_corte);
begin
  return query
    with corte as (select v_corte as dia),
    p as (
      select p.id, p.familia_id, p.importe_centavos
      from public.pagos p, corte
      where p.estado = 'validado' and (corte.dia is null or p.fecha_pago <= corte.dia)
    ),
    ap_pago as (
      select a.pago_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.pago_id in (select id from p) and privado.cargo_en_corte(a.cargo_id, corte.dia)
      group by a.pago_id
    ),
    c as (
      select c.id, c.alumno_id, c.familia_id, c.importe_centavos
      from public.cargos c, corte
      where c.anulado_en is null and (corte.dia is null or c.periodo_desde <= corte.dia)
    ),
    ap_cargo as (
      select a.cargo_id, sum(a.importe_centavos) as aplicado
      from public.aplicaciones_pago a, corte
      where a.cargo_id in (select id from c) and privado.pago_en_corte(a.pago_id, corte.dia)
      group by a.cargo_id
    ),
    -- Cargos de academia por los alumnos vinculados; de tienda, por el pedido.
    deuda as (
      select x.familia_id, sum(c.importe_centavos - coalesce(ap.aplicado, 0)) as pendiente
      from c
      left join ap_cargo ap on ap.cargo_id = c.id
      cross join lateral (
        select fa.familia_id from public.familia_alumnos fa
        where fa.alumno_id = c.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
        union all
        select c.familia_id where c.familia_id is not null
      ) x
      group by x.familia_id
    ),
    pagos_familia as (
      select p.familia_id, sum(p.importe_centavos) as pagado, sum(coalesce(ap.aplicado, 0)) as aplicado, count(*) as pagos
      from p left join ap_pago ap on ap.pago_id = p.id
      group by p.familia_id
    )
    select f.id,
      coalesce(pf.pagado, 0)::bigint,
      coalesce(pf.aplicado, 0)::bigint,
      coalesce(pf.pagado - pf.aplicado, 0)::bigint,
      coalesce(d.pendiente, 0)::bigint,
      coalesce(pf.pagos, 0)::bigint
    from public.familias f
    left join pagos_familia pf on pf.familia_id = f.id
    left join deuda d on d.familia_id = f.id;
end;
$$;

create or replace function privado.efectos_anulacion(p_pago uuid)
returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  with vigentes as (
    select a.id, a.cargo_id, a.importe_centavos, a.origen, c.plan_nombre, c.periodo_desde, c.periodo_hasta,
      c.importe_centavos as cargo_importe, privado.aplicado_a_cargo(c.id) as cargo_aplicado,
      coalesce(al.nombres || ' ' || al.apellidos, 'Tienda') as alumno
    from public.aplicaciones_pago a
    join public.cargos c on c.id = a.cargo_id
    left join public.alumnos al on al.id = c.alumno_id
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
    select c.*, coalesce(a.nombres || ' ' || a.apellidos, 'Tienda') as alumno
    from public.cargos c left join public.alumnos a on a.id = c.alumno_id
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
      coalesce((select f.nombre from public.familias f where f.id = c.familia_id),
        (select string_agg(f.nombre, ', ' order by f.nombre)
          from public.familia_alumnos fa join public.familias f on f.id = fa.familia_id
          where fa.alumno_id = c.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))) as familias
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
        where c.familia_id = f.id or c.alumno_id in (select fa.alumno_id from public.familia_alumnos fa
          where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))), 0)::integer as pendiente_alumnos
    from public.familias f
    where exists (select 1 from pagos_saldo p where p.familia_id = f.id)
      or exists (select 1 from cargos_saldo c join public.familia_alumnos fa on fa.alumno_id = c.alumno_id
        where fa.familia_id = f.id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en))
      or exists (select 1 from cargos_saldo c where c.familia_id = f.id)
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
        'id', id, 'origen', origen, 'alumno', alumno, 'familias', familias, 'plan', plan_nombre, 'periodo_desde', periodo_desde,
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

-- ─── Reservas y disponibilidad ─────────────────────────────────────────────

-- Momento en que el cargo quedó cubierto por primera vez (suma acumulada de
-- sus aplicaciones). Una anulación posterior no lo borra: sirve para saber si
-- se pagó antes de que venciera la reserva. A igual instante, las
-- compensaciones van después de lo que compensan.
create function privado.cubierto_en(p_cargo uuid)
returns timestamptz
language sql stable security definer
set search_path = ''
as $$
  select min(x.creado_en) from (
    select a.creado_en, c.importe_centavos,
      sum(a.importe_centavos) over (order by a.creado_en, a.importe_centavos < 0, a.id) as acumulado
    from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id
    where a.cargo_id = p_cargo
  ) x
  where x.acumulado >= x.importe_centavos
$$;

create function privado.reserva_vigente(p_pedido uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pedidos p join public.cargos c on c.pedido_id = p.id
    where p.id = p_pedido and p.reserva = 'reservada'
      and (p.reserva_vence_en > now() or privado.cubierto_en(c.id) <= p.reserva_vence_en)
  )
$$;

-- Unidades comprometidas por reservas vigentes.
create function privado.reservado(p_variante uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(l.cantidad), 0)::integer
  from public.pedido_lineas l join public.pedidos p on p.id = l.pedido_id
  where l.variante_id = p_variante and p.reserva = 'reservada' and privado.reserva_vigente(p.id)
$$;

create function public.disponible_variante(p_variante uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select case when privado.puede_ver_tienda() then
    (select v.existencias - privado.reservado(v.id) from public.variantes v where v.id = p_variante) end
$$;

-- Saldo a favor libre de una familia: lo validado aún sin aplicar.
create function privado.saldo_libre(p_familia uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(p.importe_centavos - privado.aplicado_de_pago(p.id)), 0)::integer
  from public.pagos p where p.familia_id = p_familia and p.estado = 'validado'
$$;

-- Líneas pedidas: [{variante, cantidad}], sin repetir variante.
create function privado.leer_lineas(p_lineas jsonb)
returns table (variante_id uuid, cantidad integer)
language plpgsql immutable
set search_path = ''
as $$
declare
  v_linea jsonb;
  v_vistas uuid[] := '{}';
  v_variante uuid;
  v_cantidad integer;
begin
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'Elige al menos un producto.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 20 then
    raise exception 'Un pedido admite hasta 20 productos distintos.' using errcode = 'P0001';
  end if;
  for v_linea in select * from jsonb_array_elements(p_lineas) loop
    begin
      v_variante := (v_linea ->> 'variante')::uuid;
      v_cantidad := (v_linea ->> 'cantidad')::integer;
    exception when others then
      raise exception 'El pedido no es válido.' using errcode = 'P0001';
    end;
    if v_variante is null or v_cantidad is null then
      raise exception 'El pedido no es válido.' using errcode = 'P0001';
    end if;
    if v_cantidad < 1 or v_cantidad > 20 then
      raise exception 'Elige entre 1 y 20 unidades de cada producto.' using errcode = 'P0001';
    end if;
    if v_variante = any (v_vistas) then
      raise exception 'El pedido repite un producto.' using errcode = 'P0001';
    end if;
    v_vistas := v_vistas || v_variante;
    variante_id := v_variante;
    cantidad := v_cantidad;
    return next;
  end loop;
end;
$$;

create function privado.numero_pedido(p_numero bigint)
returns text
language sql immutable
set search_path = ''
as $$ select 'P-' || lpad(p_numero::text, 6, '0') $$;

create function privado.exigir_familia_propia(p_familia uuid)
returns uuid
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or p_familia is null or p_familia not in (select privado.familias_vigentes_del_usuario())
    or not exists (select 1 from public.familias where id = p_familia and archivado_en is null) then
    raise exception 'Esa cuenta familiar no es tuya.' using errcode = '42501';
  end if;
  return v_actor;
end;
$$;

revoke all on function privado.cubierto_en(uuid), privado.reserva_vigente(uuid), privado.reservado(uuid),
  privado.saldo_libre(uuid), privado.leer_lineas(jsonb), privado.numero_pedido(bigint), privado.exigir_familia_propia(uuid)
  from public, anon;
grant execute on function privado.cubierto_en(uuid), privado.reserva_vigente(uuid), privado.reservado(uuid),
  privado.saldo_libre(uuid), privado.leer_lineas(jsonb), privado.numero_pedido(bigint), privado.exigir_familia_propia(uuid)
  to authenticated;
revoke all on function public.disponible_variante(uuid) from public, anon;
grant execute on function public.disponible_variante(uuid) to authenticated;

-- ─── Garantías sobre los cargos de tienda ──────────────────────────────────

-- Un pago solo se aplica a un pedido vigente: cancelado o con la reserva
-- vencida sin cubrir, la transferencia queda como saldo a favor y el pedido
-- pasa a revisión. Las compensaciones (importes negativos) siempre se admiten.
create function privado.exigir_pedido_vigente_aplicacion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido public.pedidos;
begin
  if new.importe_centavos <= 0 then
    return new;
  end if;
  select p.* into v_pedido from public.pedidos p join public.cargos c on c.pedido_id = p.id where c.id = new.cargo_id;
  if not found then
    return new;
  end if;
  if v_pedido.estado = 'cancelado' then
    raise exception 'El pedido % está cancelado: el pago queda como saldo a favor.', privado.numero_pedido(v_pedido.numero) using errcode = 'P0001';
  end if;
  if v_pedido.estado = 'confirmado' and not privado.reserva_vigente(v_pedido.id) then
    raise exception 'La reserva del pedido % venció: el pago queda como saldo a favor y el pedido pasa a revisión.',
      privado.numero_pedido(v_pedido.numero) using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger aplicaciones_pedido_vigente before insert on public.aplicaciones_pago
  for each row execute function privado.exigir_pedido_vigente_aplicacion();

-- Un cargo de tienda solo se anula al cancelar su pedido, que se marca antes.
create function privado.exigir_cancelacion_pedido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.origen = 'tienda' and new.anulado_en is not null and old.anulado_en is null
    and not exists (select 1 from public.pedidos where id = new.pedido_id and estado = 'cancelado') then
    raise exception 'Un cargo de tienda se anula al cancelar su pedido.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger cargos_tienda_anulacion before update of anulado_en on public.cargos
  for each row execute function privado.exigir_cancelacion_pedido();

revoke all on function privado.exigir_pedido_vigente_aplicacion(), privado.exigir_cancelacion_pedido() from public, anon, authenticated;

-- ─── Catálogo: administración ──────────────────────────────────────────────

create function public.admin_guardar_producto(p_id uuid, p_nombre text, p_descripcion text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre del producto', 120);
  v_descripcion text := nullif(btrim(coalesce(p_descripcion, '')), '');
  v_id uuid;
begin
  if v_descripcion is not null and length(v_descripcion) > 600 then
    raise exception 'La descripción admite hasta 600 caracteres.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.productos (nombre, descripcion, creado_por) values (v_nombre, v_descripcion, v_actor) returning id into v_id;
    perform privado.registrar('producto', v_id, null, 'crear_producto', jsonb_build_object('nombre', v_nombre), v_actor);
  else
    update public.productos set nombre = v_nombre, descripcion = v_descripcion where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'No existe ese producto.' using errcode = 'P0001';
    end if;
    perform privado.registrar('producto', v_id, null, 'editar_producto', jsonb_build_object('nombre', v_nombre), v_actor);
  end if;
  return v_id;
end;
$$;

create function public.admin_archivar_producto(p_id uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  update public.productos
  set archivado_en = case when p_archivar then coalesce(archivado_en, now()) end,
      archivado_por = case when p_archivar then coalesce(archivado_por, v_actor) end
  where id = p_id;
  if not found then
    raise exception 'No existe ese producto.' using errcode = 'P0001';
  end if;
  perform privado.registrar('producto', p_id, null, case when p_archivar then 'archivar_producto' else 'restaurar_producto' end, '{}', v_actor);
end;
$$;

create function public.admin_guardar_imagen_producto(p_id uuid, p_ruta text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_anterior text;
begin
  if p_ruta is not null and p_ruta !~ ('^productos/' || p_id::text || '/[0-9a-f-]{36}\.jpg$') then
    raise exception 'La ruta de la imagen no es válida.' using errcode = 'P0001';
  end if;
  select imagen_ruta into v_anterior from public.productos where id = p_id for update;
  if not found then
    raise exception 'No existe ese producto.' using errcode = 'P0001';
  end if;
  update public.productos set imagen_ruta = p_ruta where id = p_id;
  perform privado.registrar('producto', p_id, null, case when p_ruta is null then 'retirar_imagen' else 'cambiar_imagen' end,
    jsonb_build_object('anterior', v_anterior), v_actor);
  -- Devuelve la ruta anterior para que el servidor borre ese objeto.
  return v_anterior;
end;
$$;

create function public.admin_guardar_variante(p_id uuid, p_producto uuid, p_nombre text, p_precio_centavos integer, p_existencias integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la variante', 80);
  v_id uuid;
begin
  if p_precio_centavos is null or p_precio_centavos < 1 or p_precio_centavos > 1000000 then
    raise exception 'Indica un precio entre $0.01 y $10,000.00.' using errcode = 'P0001';
  end if;
  begin
    if p_id is null then
      if not exists (select 1 from public.productos where id = p_producto) then
        raise exception 'No existe ese producto.' using errcode = 'P0001';
      end if;
      if p_existencias is null or p_existencias < 0 or p_existencias > 100000 then
        raise exception 'Indica las existencias iniciales.' using errcode = 'P0001';
      end if;
      insert into public.variantes (producto_id, nombre, precio_centavos, existencias)
      values (p_producto, v_nombre, p_precio_centavos, p_existencias) returning id into v_id;
      insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, creado_por)
      values (v_id, 'alta', p_existencias, p_existencias, v_actor);
      perform privado.registrar('variante', v_id, null, 'crear_variante',
        jsonb_build_object('producto_id', p_producto, 'nombre', v_nombre, 'precio_centavos', p_precio_centavos, 'existencias', p_existencias), v_actor);
    else
      -- El precio nuevo vale para los pedidos siguientes; los confirmados
      -- conservan su copia.
      update public.variantes set nombre = v_nombre, precio_centavos = p_precio_centavos where id = p_id returning id into v_id;
      if v_id is null then
        raise exception 'No existe esa variante.' using errcode = 'P0001';
      end if;
      perform privado.registrar('variante', v_id, null, 'editar_variante',
        jsonb_build_object('nombre', v_nombre, 'precio_centavos', p_precio_centavos), v_actor);
    end if;
  exception when unique_violation then
    raise exception 'El producto ya tiene una variante con ese nombre.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

create function public.admin_archivar_variante(p_id uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  update public.variantes set archivado_en = case when p_archivar then coalesce(archivado_en, now()) end where id = p_id;
  if not found then
    raise exception 'No existe esa variante.' using errcode = 'P0001';
  end if;
  perform privado.registrar('variante', p_id, null, case when p_archivar then 'archivar_variante' else 'restaurar_variante' end, '{}', v_actor);
end;
$$;

-- Corrige las existencias físicas (recuento, mercadería nueva o dañada). No
-- puede dejar menos unidades que las reservadas.
create function public.admin_ajustar_existencias(p_variante uuid, p_cantidad integer, p_motivo text, p_clave uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo del ajuste', 300);
  v_previo public.inventario_movimientos;
  v_variante public.variantes;
  v_nuevas integer;
  v_reservado integer;
begin
  perform privado.exigir_clave(p_clave);
  select * into v_variante from public.variantes where id = p_variante for update;
  if not found then
    raise exception 'No existe esa variante.' using errcode = 'P0001';
  end if;
  select * into v_previo from public.inventario_movimientos where clave_operacion = p_clave;
  if found then
    if (v_previo.variante_id, v_previo.cantidad) is distinct from (p_variante, p_cantidad) then
      perform privado.clave_reutilizada();
    end if;
    return v_previo.existencias_despues;
  end if;
  if p_cantidad is null or p_cantidad = 0 or abs(p_cantidad) > 100000 then
    raise exception 'Indica cuántas unidades entran o salen.' using errcode = 'P0001';
  end if;
  v_nuevas := v_variante.existencias + p_cantidad;
  v_reservado := privado.reservado(p_variante);
  if v_nuevas < v_reservado then
    raise exception 'Hay % unidades reservadas: las existencias no pueden quedar por debajo.', v_reservado using errcode = 'P0001';
  end if;
  update public.variantes set existencias = v_nuevas where id = p_variante;
  insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, motivo, clave_operacion, creado_por)
  values (p_variante, 'ajuste', p_cantidad, v_nuevas, v_motivo, p_clave, v_actor);
  return v_nuevas;
end;
$$;

create function public.admin_configurar_tienda(p_dias_reserva integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if p_dias_reserva is null or p_dias_reserva < 1 or p_dias_reserva > 30 then
    raise exception 'La reserva dura entre 1 y 30 días.' using errcode = 'P0001';
  end if;
  update public.tienda_configuracion set dias_reserva = p_dias_reserva, actualizado_en = now(), actualizado_por = v_actor where id;
  perform privado.registrar('tienda', '00000000-0000-0000-0000-000000000000', null, 'configurar_reserva',
    jsonb_build_object('dias_reserva', p_dias_reserva), v_actor);
end;
$$;

-- ─── Compra ────────────────────────────────────────────────────────────────

-- Detalle de cálculo antes de confirmar: precio vigente, disponibilidad,
-- saldo a favor que se aplicaría y lo que quedaría por transferir. No reserva
-- nada; la confirmación vuelve a comprobarlo todo con bloqueo.
create function public.familia_vista_pedido(p_familia uuid, p_lineas jsonb)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_total integer;
  v_saldo integer;
  v_lineas jsonb;
begin
  perform privado.exigir_familia_propia(p_familia);
  select coalesce(jsonb_agg(jsonb_build_object(
      'variante', v.id, 'producto', pr.nombre, 'variante_nombre', v.nombre, 'precio_centavos', v.precio_centavos,
      'cantidad', l.cantidad, 'subtotal_centavos', v.precio_centavos * l.cantidad,
      'disponible', v.existencias - privado.reservado(v.id))
      order by pr.nombre, v.nombre), '[]'),
    coalesce(sum(v.precio_centavos * l.cantidad), 0)::integer
  into v_lineas, v_total
  from privado.leer_lineas(p_lineas) l
  join public.variantes v on v.id = l.variante_id and v.archivado_en is null
  join public.productos pr on pr.id = v.producto_id and pr.archivado_en is null;
  if jsonb_array_length(v_lineas) <> jsonb_array_length(p_lineas) then
    raise exception 'Uno de los productos ya no está disponible.' using errcode = 'P0001';
  end if;
  v_saldo := privado.saldo_libre(p_familia);
  return jsonb_build_object(
    'lineas', v_lineas, 'total_centavos', v_total, 'saldo_a_favor_centavos', v_saldo,
    'a_aplicar_centavos', least(v_saldo, v_total), 'pendiente_centavos', v_total - least(v_saldo, v_total),
    'dias_reserva', (select dias_reserva from public.tienda_configuracion where id));
end;
$$;

create function privado.resumen_pedido(p_pedido uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pedido_id', p.id, 'numero', privado.numero_pedido(p.numero), 'estado', p.estado, 'reserva', p.reserva,
    'reserva_vence_en', p.reserva_vence_en, 'total_centavos', p.total_centavos, 'cargo_id', c.id,
    'aplicado_centavos', privado.aplicado_a_cargo(c.id),
    'pendiente_centavos', case when c.anulado_en is null then c.importe_centavos - privado.aplicado_a_cargo(c.id) else 0 end)
  from public.pedidos p join public.cargos c on c.pedido_id = p.id
  where p.id = p_pedido
$$;

-- Confirma el pedido: reserva, crea un solo cargo y aplica el saldo a favor
-- en la misma transacción. Repetir con la misma clave devuelve el mismo
-- pedido. Si el precio cambió desde la vista previa, no confirma.
create function public.familia_confirmar_pedido(p_familia uuid, p_lineas jsonb, p_total_centavos integer, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_familia_propia(p_familia);
  v_previo public.pedidos;
  v_linea record;
  v_total integer := 0;
  v_pedido public.pedidos;
  v_cargo uuid;
  v_dias integer;
  v_hoy date := privado.hoy();
  v_saldo public.operaciones_saldo;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = p_familia for update;
  select * into v_previo from public.pedidos where clave_operacion = p_clave;
  if found then
    if v_previo.familia_id <> p_familia then
      perform privado.clave_reutilizada();
    end if;
    return privado.resumen_pedido(v_previo.id) || jsonb_build_object('repetido', true);
  end if;

  -- Bloqueo de las variantes en orden de id: dos compras de la última unidad
  -- se ordenan aquí y la segunda ve la reserva de la primera.
  perform 1 from public.variantes where id in (select variante_id from privado.leer_lineas(p_lineas)) order by id for update;
  for v_linea in
    select l.variante_id, l.cantidad, v.precio_centavos, v.existencias, v.nombre as variante, pr.nombre as producto,
      v.archivado_en is null and pr.archivado_en is null as activa
    from privado.leer_lineas(p_lineas) l
    left join public.variantes v on v.id = l.variante_id
    left join public.productos pr on pr.id = v.producto_id
  loop
    if v_linea.activa is not true then
      raise exception 'Uno de los productos ya no está disponible.' using errcode = 'P0001';
    end if;
    if v_linea.existencias - privado.reservado(v_linea.variante_id) < v_linea.cantidad then
      raise exception 'No quedan suficientes unidades de % (%).', v_linea.producto, v_linea.variante using errcode = 'P0001';
    end if;
    v_total := v_total + v_linea.precio_centavos * v_linea.cantidad;
  end loop;
  if p_total_centavos is distinct from v_total then
    raise exception 'El precio cambió desde que revisaste el pedido. Revísalo de nuevo.' using errcode = 'P0001';
  end if;

  select dias_reserva into v_dias from public.tienda_configuracion where id;
  insert into public.pedidos (familia_id, total_centavos, reserva_vence_en, confirmado_por, clave_operacion)
  values (p_familia, v_total, now() + make_interval(days => v_dias), v_actor, p_clave)
  returning * into v_pedido;
  insert into public.pedido_lineas (pedido_id, variante_id, producto_nombre, variante_nombre, precio_centavos, cantidad, subtotal_centavos)
  select v_pedido.id, v.id, pr.nombre, v.nombre, v.precio_centavos, l.cantidad, v.precio_centavos * l.cantidad
  from privado.leer_lineas(p_lineas) l join public.variantes v on v.id = l.variante_id join public.productos pr on pr.id = v.producto_id;
  insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, pedido_id, creado_por)
  select l.variante_id, 'reserva', l.cantidad, v.existencias, v_pedido.id, v_actor
  from public.pedido_lineas l join public.variantes v on v.id = l.variante_id where l.pedido_id = v_pedido.id;

  insert into public.cargos (origen, familia_id, pedido_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
    modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
  values ('tienda', p_familia, v_pedido.id, 'Tienda · Pedido ' || privado.numero_pedido(v_pedido.numero), v_hoy, v_hoy,
    greatest(v_hoy, (v_pedido.reserva_vence_en at time zone 'America/Guayaquil')::date),
    'manual', 'Pedido de tienda', v_total, v_actor, md5(p_clave::text || ':cargo')::uuid)
  returning id into v_cargo;
  perform privado.registrar('pedido', v_pedido.id, null, 'confirmar_pedido',
    jsonb_build_object('numero', v_pedido.numero, 'familia_id', p_familia, 'total_centavos', v_total, 'cargo_id', v_cargo), v_actor);

  v_saldo := privado.aplicar_saldo(v_cargo, v_actor, md5(p_clave::text || ':saldo')::uuid);
  return privado.resumen_pedido(v_pedido.id) || jsonb_build_object('repetido', false, 'saldo_estado', v_saldo.estado);
end;
$$;

-- ─── Cancelación, vencimiento y entrega ────────────────────────────────────

-- Cancela un pedido no entregado en una sola operación: compensa cada
-- aplicación vigente de su cargo (el crédito vuelve al pago de origen), anula
-- el cargo y libera la reserva una sola vez. Las transferencias recibidas
-- conservan su recibo y su ingreso en caja; no se devuelve dinero.
create function privado.cancelar_pedido(p_pedido uuid, p_motivo text, p_actor uuid, p_clave uuid, p_solo_vencido boolean)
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
  perform 1 from public.pagos where id in (
    select a.pago_id from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id where c.pedido_id = p_pedido)
  order by id for update;
  select * into v_cargo from public.cargos where pedido_id = p_pedido for update;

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

create function public.admin_cancelar_pedido(p_pedido uuid, p_motivo text, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la cancelación', 300);
begin
  perform privado.exigir_clave(p_clave);
  return privado.cancelar_pedido(p_pedido, v_motivo, v_actor, p_clave, false);
end;
$$;

create function public.familia_cancelar_pedido(p_pedido uuid, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_familia uuid;
  v_actor uuid;
begin
  perform privado.exigir_clave(p_clave);
  select familia_id into v_familia from public.pedidos where id = p_pedido;
  v_actor := privado.exigir_familia_propia(v_familia);
  return privado.cancelar_pedido(p_pedido, 'Cancelado por la familia.', v_actor, p_clave, false);
end;
$$;

-- Libera las reservas vencidas sin pago completo. Cada pedido se resuelve en
-- su propia subtransacción; uno bloqueado por otra operación espera a la
-- siguiente ejecución.
create function privado.vencer_reservas(p_actor uuid, p_limite integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_hechos integer := 0;
begin
  for v_id in
    select p.id from public.pedidos p
    where p.estado = 'confirmado' and p.reserva = 'reservada' and p.reserva_vence_en <= now()
      and not privado.reserva_vigente(p.id)
    order by p.reserva_vence_en, p.id
    limit p_limite
  loop
    begin
      if privado.cancelar_pedido(v_id, 'La reserva venció sin el pago completo.', p_actor,
        md5(v_id::text || ':vencimiento')::uuid, true) is not null then
        v_hechos := v_hechos + 1;
      end if;
    exception when others then
      raise warning 'No se pudo liberar la reserva del pedido %: %', v_id, sqlerrm;
    end;
  end loop;
  return v_hechos;
end;
$$;

create function public.admin_vencer_reservas()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return privado.vencer_reservas(privado.exigir_administrador(), 200);
end;
$$;

create function public.servicio_vencer_reservas()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return privado.vencer_reservas(privado.actor_programador(), 200);
end;
$$;

-- Entrega en oficina: solo con el cargo cubierto. Descuenta las existencias.
create function public.admin_entregar_pedido(p_pedido uuid, p_clave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_pedido public.pedidos;
  v_cargo public.cargos;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.variantes where id in (select variante_id from public.pedido_lineas where pedido_id = p_pedido) order by id for update;
  select * into v_pedido from public.pedidos where id = p_pedido for update;
  if not found then
    raise exception 'No existe ese pedido.' using errcode = 'P0001';
  end if;
  if v_pedido.estado = 'entregado' then
    if exists (select 1 from public.inventario_movimientos where pedido_id = p_pedido and tipo = 'entrega' and clave_operacion = md5(p_clave::text || ':' || variante_id::text)::uuid) then
      return privado.resumen_pedido(p_pedido) || jsonb_build_object('repetido', true);
    end if;
    raise exception 'El pedido ya se entregó.' using errcode = 'P0001';
  end if;
  if v_pedido.estado = 'cancelado' then
    raise exception 'El pedido está cancelado.' using errcode = 'P0001';
  end if;
  select * into v_cargo from public.cargos where pedido_id = p_pedido;
  if v_cargo.importe_centavos > privado.aplicado_a_cargo(v_cargo.id) then
    raise exception 'El pedido no está pagado por completo.' using errcode = 'P0001';
  end if;
  update public.variantes v set existencias = v.existencias - l.cantidad
  from public.pedido_lineas l where l.pedido_id = p_pedido and l.variante_id = v.id;
  update public.pedidos set estado = 'entregado', reserva = 'entregada', entregado_en = now(), entregado_por = v_actor where id = p_pedido;
  insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, pedido_id, clave_operacion, creado_por)
  select l.variante_id, 'entrega', -l.cantidad, v.existencias, p_pedido, md5(p_clave::text || ':' || l.variante_id::text)::uuid, v_actor
  from public.pedido_lineas l join public.variantes v on v.id = l.variante_id where l.pedido_id = p_pedido;
  perform privado.registrar('pedido', p_pedido, null, 'entregar_pedido', '{}', v_actor);
  return privado.resumen_pedido(p_pedido) || jsonb_build_object('repetido', false);
end;
$$;

-- ─── Resumen de pedidos ────────────────────────────────────────────────────

-- Estado de pago derivado del cargo y avisos para revisión: entregado sin el
-- pago cubierto (p. ej., pago anulado después) o transferencia recibida
-- después de liberar la reserva.
create view public.pedidos_resumen with (security_invoker = true) as
select p.id, p.numero, privado.numero_pedido(p.numero) as numero_texto, p.familia_id, f.nombre as familia,
  p.estado, p.reserva, p.reserva_vence_en, p.total_centavos, p.confirmado_en, p.entregado_en, p.cancelado_en, p.motivo_cancelacion,
  p.cancelado_por_vencimiento, c.id as cargo_id, a.aplicado as aplicado_centavos,
  case when c.anulado_en is null then c.importe_centavos - a.aplicado else 0 end as pendiente_centavos,
  case
    when c.anulado_en is not null then 'anulado'
    when a.aplicado >= c.importe_centavos then 'pagado'
    when a.aplicado > 0 then 'parcial'
    else 'pendiente'
  end as pago,
  p.estado = 'confirmado' and p.reserva = 'reservada' and privado.reserva_vigente(p.id) as reserva_vigente,
  case
    when p.estado = 'entregado' and a.aplicado < c.importe_centavos then
      'Se entregó y el pago ya no lo cubre: revisa el pago anulado.'
    when p.estado = 'confirmado' and privado.cubierto_en(c.id) is not null and a.aplicado < c.importe_centavos then
      'El pago que lo cubría se anuló: confirma la transferencia antes de entregar.'
    -- Solo reservas liberadas por vencimiento, con una transferencia validada
    -- en la semana siguiente que todavía conserva saldo sin aplicar. Al
    -- aplicarla (al pedido repuesto o a otro cargo) el aviso desaparece.
    when p.estado = 'cancelado' and p.cancelado_por_vencimiento and exists (
      select 1 from public.pagos x where x.familia_id = p.familia_id and x.estado = 'validado' and x.revisado_en > p.cancelado_en
        and x.revisado_en <= p.cancelado_en + interval '7 days'
        and (select coalesce(sum(y.importe_centavos), 0) from public.aplicaciones_pago y where y.pago_id = x.id) < x.importe_centavos) then
      'Llegó una transferencia después de liberar la reserva: decide con la familia si se repone el pedido o queda como saldo a favor.'
  end as revision
from public.pedidos p
join public.familias f on f.id = p.familia_id
join public.cargos c on c.pedido_id = p.id
cross join lateral (select coalesce(sum(ap.importe_centavos), 0)::integer as aplicado from public.aplicaciones_pago ap where ap.cargo_id = c.id) a;

revoke all on public.pedidos_resumen from anon;
grant select on public.pedidos_resumen to authenticated;

revoke all on function privado.resumen_pedido(uuid), privado.cancelar_pedido(uuid, text, uuid, uuid, boolean),
  privado.vencer_reservas(uuid, integer) from public, anon, authenticated;
revoke all on function
  public.admin_guardar_producto(uuid, text, text), public.admin_archivar_producto(uuid, boolean),
  public.admin_guardar_imagen_producto(uuid, text),
  public.admin_guardar_variante(uuid, uuid, text, integer, integer), public.admin_archivar_variante(uuid, boolean),
  public.admin_ajustar_existencias(uuid, integer, text, uuid), public.admin_configurar_tienda(integer),
  public.familia_vista_pedido(uuid, jsonb), public.familia_confirmar_pedido(uuid, jsonb, integer, uuid),
  public.admin_cancelar_pedido(uuid, text, uuid), public.familia_cancelar_pedido(uuid, uuid),
  public.admin_vencer_reservas(), public.servicio_vencer_reservas(), public.admin_entregar_pedido(uuid, uuid)
  from public, anon;
grant execute on function
  public.admin_guardar_producto(uuid, text, text), public.admin_archivar_producto(uuid, boolean),
  public.admin_guardar_imagen_producto(uuid, text),
  public.admin_guardar_variante(uuid, uuid, text, integer, integer), public.admin_archivar_variante(uuid, boolean),
  public.admin_ajustar_existencias(uuid, integer, text, uuid), public.admin_configurar_tienda(integer),
  public.familia_vista_pedido(uuid, jsonb), public.familia_confirmar_pedido(uuid, jsonb, integer, uuid),
  public.admin_cancelar_pedido(uuid, text, uuid), public.familia_cancelar_pedido(uuid, uuid),
  public.admin_vencer_reservas(), public.admin_entregar_pedido(uuid, uuid)
  to authenticated;
revoke all on function public.servicio_vencer_reservas() from authenticated;
grant execute on function public.servicio_vencer_reservas() to service_role;
