-- T011: caja, banco y reporte financiero al corte.
--
-- Cuenta financiera: una caja (efectivo en oficina) o una cuenta bancaria del
-- club. Se crea, se archiva con saldo cero y se restaura; nunca se borra.
--
-- Movimiento: entrada o salida de dinero de una cuenta, con fecha, concepto e
-- importe en centavos de USD. El importe lleva el signo de su efecto en la
-- cuenta: un ingreso suma y un gasto resta. Un pago validado de T006 entra en
-- caja o banco como un único ingreso enlazado al pago, por su importe validado,
-- aunque se aplique a varios cargos: las aplicaciones no mueven dinero.
--
-- Corrección: un movimiento no se edita ni se borra. Se revierte con otro de
-- signo contrario, en la misma cuenta y fecha, y opcionalmente se registra uno
-- de reemplazo con los datos correctos. Los tres quedan enlazados y con motivo.
--
-- Cada escritura pasa por una función que verifica el rol en la base, bloquea
-- las filas afectadas (pago, luego movimiento, luego cuentas), registra el
-- cambio y acepta una clave de operación: repetirla devuelve lo ya registrado.

-- ─── Cuentas ───────────────────────────────────────────────────────────────

create table public.cuentas_financieras (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  tipo text not null check (tipo in ('caja', 'banco')),
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  archivado_en timestamptz
);

create unique index cuentas_financieras_nombre_idx on public.cuentas_financieras (lower(nombre));

-- ─── Movimientos ───────────────────────────────────────────────────────────

create table public.movimientos_financieros (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references public.cuentas_financieras (id),
  tipo text not null check (tipo in ('ingreso', 'gasto')),
  fecha date not null,
  concepto text not null check (length(concepto) between 1 and 120),
  referencia text check (referencia is null or length(referencia) between 1 and 80),
  -- Efecto en la cuenta: positivo entra, negativo sale.
  importe_centavos integer not null check (importe_centavos <> 0 and abs(importe_centavos) <= 10000000),
  moneda text not null default 'USD' check (moneda = 'USD'),
  pago_id uuid references public.pagos (id),
  revierte_id uuid unique references public.movimientos_financieros (id),
  reemplaza_id uuid unique references public.movimientos_financieros (id),
  motivo text check (motivo is null or length(motivo) between 1 and 300),
  registrado_por uuid not null references auth.users (id),
  registrado_en timestamptz not null default now(),
  clave_operacion uuid not null unique,
  -- Un ingreso suma y un gasto resta; su reversión, al revés.
  check ((importe_centavos > 0) = ((tipo = 'ingreso') = (revierte_id is null))),
  check (pago_id is null or tipo = 'ingreso'),
  check (revierte_id is null or reemplaza_id is null),
  check ((revierte_id is null and reemplaza_id is null) = (motivo is null))
);

create index movimientos_financieros_cuenta_idx on public.movimientos_financieros (cuenta_id, fecha);
create index movimientos_financieros_pago_idx on public.movimientos_financieros (pago_id) where pago_id is not null;

create function privado.impedir_cambio_caja()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Los movimientos de caja y banco no se modifican ni se borran. Registra una corrección.' using errcode = 'P0001';
end;
$$;

create trigger movimientos_financieros_inmutables
  before update or delete on public.movimientos_financieros
  for each row execute function privado.impedir_cambio_caja();

create trigger cuentas_financieras_sin_borrado before delete on public.cuentas_financieras
  for each row execute function privado.impedir_cambio_caja();

-- Un pago validado cuenta una sola vez en caja o banco: como mucho un
-- movimiento sin revertir, y la suma de sus movimientos es cero o su importe.
-- Se comprueba al confirmar, después de la reversión y el reemplazo.
create function privado.comprobar_pago_en_caja()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vigentes integer;
  v_neto integer;
  v_importe integer;
begin
  select count(*) filter (
      where m.revierte_id is null
        and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id)
    )::integer,
    coalesce(sum(m.importe_centavos), 0)::integer
  into v_vigentes, v_neto
  from public.movimientos_financieros m
  where m.pago_id = new.pago_id;
  select importe_centavos into v_importe from public.pagos where id = new.pago_id;
  if v_vigentes > 1 or v_neto not in (0, coalesce(v_importe, 0)) then
    raise exception 'Este pago ya está registrado en caja o banco.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

create constraint trigger movimientos_financieros_pago_unico
  after insert on public.movimientos_financieros
  deferrable initially deferred
  for each row when (new.pago_id is not null)
  execute function privado.comprobar_pago_en_caja();

-- ─── Lectura: solo administración ──────────────────────────────────────────

alter table public.cuentas_financieras enable row level security;
alter table public.movimientos_financieros enable row level security;

revoke all on public.cuentas_financieras, public.movimientos_financieros from anon, authenticated;
grant select on public.cuentas_financieras, public.movimientos_financieros to authenticated;

create policy "administración lee cuentas" on public.cuentas_financieras for select to authenticated
  using ((select privado.es_administrador()));
create policy "administración lee movimientos" on public.movimientos_financieros for select to authenticated
  using ((select privado.es_administrador()));

-- ─── Utilidades internas ───────────────────────────────────────────────────

-- Fecha de un movimiento: hasta hoy en Quito.
create function privado.validar_fecha_movimiento(p_fecha date)
returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if p_fecha is null then
    raise exception 'Indica la fecha del movimiento.' using errcode = 'P0001';
  end if;
  if p_fecha > privado.hoy() then
    raise exception 'La fecha del movimiento no puede ser futura.' using errcode = 'P0001';
  end if;
  if p_fecha < date '2020-01-01' then
    raise exception 'La fecha del movimiento es demasiado antigua.' using errcode = 'P0001';
  end if;
end;
$$;

-- Bloquea la cuenta (compartido) y exige que esté activa. Un archivo
-- simultáneo espera a que el movimiento termine y entonces ve su saldo.
create function privado.cuenta_activa(p_cuenta uuid)
returns public.cuentas_financieras
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cuenta public.cuentas_financieras;
begin
  select * into v_cuenta from public.cuentas_financieras where id = p_cuenta for share;
  if not found or v_cuenta.archivado_en is not null then
    raise exception 'Elige una cuenta activa.' using errcode = 'P0001';
  end if;
  return v_cuenta;
end;
$$;

-- Un pago en efectivo entra en una caja y una transferencia en un banco.
create function privado.exigir_cuenta_para_pago(p_cuenta public.cuentas_financieras, p_pago public.pagos)
returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_pago.medio = 'efectivo' and p_cuenta.tipo <> 'caja' then
    raise exception 'Un pago en efectivo se registra en una caja.' using errcode = 'P0001';
  end if;
  if p_pago.medio = 'transferencia' and p_cuenta.tipo <> 'banco' then
    raise exception 'Una transferencia se registra en una cuenta bancaria.' using errcode = 'P0001';
  end if;
end;
$$;

create function privado.concepto_pago(p_pago public.pagos)
returns text
language sql stable
security definer
set search_path = ''
as $$
  select left(format('Pago %s · %s', 'R-' || lpad(p_pago.recibo_numero::text, 6, '0'), f.nombre), 120)
  from public.familias f where f.id = p_pago.familia_id
$$;

create function privado.importe_movimiento(p_importe integer)
returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_importe is null or p_importe <= 0 or p_importe > 10000000 then
    raise exception 'El importe debe ser mayor que cero y como máximo USD 100.000.' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function privado.impedir_cambio_caja(), privado.comprobar_pago_en_caja(),
  privado.validar_fecha_movimiento(date), privado.cuenta_activa(uuid),
  privado.exigir_cuenta_para_pago(public.cuentas_financieras, public.pagos), privado.concepto_pago(public.pagos),
  privado.importe_movimiento(integer)
  from public, anon, authenticated;

-- ─── Cuentas: alta, archivo y restauración ────────────────────────────────

create function public.admin_crear_cuenta_financiera(p_nombre text, p_tipo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la cuenta', 80);
  v_id uuid;
begin
  if p_tipo is null or p_tipo not in ('caja', 'banco') then
    raise exception 'Elige si es una caja o una cuenta bancaria.' using errcode = 'P0001';
  end if;
  begin
    insert into public.cuentas_financieras (nombre, tipo, creado_por) values (v_nombre, p_tipo, v_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Ya existe una cuenta con ese nombre.' using errcode = 'P0001';
  end;
  perform privado.registrar('cuenta_financiera', v_id, null, 'crear_cuenta',
    jsonb_build_object('nombre', v_nombre, 'tipo', p_tipo), v_actor);
  return v_id;
end;
$$;

-- Solo se archiva una cuenta con saldo cero: el dinero no desaparece de los
-- reportes. Sus movimientos se conservan y siguen en el historial.
create function public.admin_archivar_cuenta_financiera(p_cuenta uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_cuenta public.cuentas_financieras;
  v_saldo integer;
begin
  select * into v_cuenta from public.cuentas_financieras where id = p_cuenta for update;
  if not found then
    raise exception 'No existe esa cuenta.' using errcode = 'P0001';
  end if;
  if v_cuenta.archivado_en is not null then
    raise exception 'La cuenta ya está archivada.' using errcode = 'P0001';
  end if;
  select coalesce(sum(importe_centavos), 0)::integer into v_saldo from public.movimientos_financieros where cuenta_id = p_cuenta;
  if v_saldo <> 0 then
    raise exception 'La cuenta tiene un saldo de %. Solo se archiva con saldo cero.', privado.usd(v_saldo) using errcode = 'P0001';
  end if;
  update public.cuentas_financieras set archivado_en = now() where id = p_cuenta;
  perform privado.registrar('cuenta_financiera', p_cuenta, null, 'archivar_cuenta', jsonb_build_object('nombre', v_cuenta.nombre), v_actor);
end;
$$;

create function public.admin_restaurar_cuenta_financiera(p_cuenta uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_cuenta public.cuentas_financieras;
begin
  select * into v_cuenta from public.cuentas_financieras where id = p_cuenta for update;
  if not found then
    raise exception 'No existe esa cuenta.' using errcode = 'P0001';
  end if;
  if v_cuenta.archivado_en is null then
    raise exception 'La cuenta ya está activa.' using errcode = 'P0001';
  end if;
  update public.cuentas_financieras set archivado_en = null where id = p_cuenta;
  perform privado.registrar('cuenta_financiera', p_cuenta, null, 'restaurar_cuenta', jsonb_build_object('nombre', v_cuenta.nombre), v_actor);
end;
$$;

-- ─── Movimientos ───────────────────────────────────────────────────────────

-- Ingreso o gasto manual (sin pago de familia): material, arbitraje, una
-- aportación. El importe se indica positivo; el tipo decide el signo.
create function public.admin_registrar_movimiento(
  p_cuenta uuid, p_tipo text, p_fecha date, p_concepto text, p_referencia text, p_importe_centavos integer, p_clave uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_concepto text := privado.texto_requerido(p_concepto, 'el concepto', 120);
  v_referencia text := privado.texto_opcional(p_referencia, 'la referencia', 80);
  v_existente public.movimientos_financieros;
  v_efecto integer;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  if p_tipo is null or p_tipo not in ('ingreso', 'gasto') then
    raise exception 'Elige si es un ingreso o un gasto.' using errcode = 'P0001';
  end if;
  perform privado.importe_movimiento(p_importe_centavos);
  v_efecto := case p_tipo when 'ingreso' then p_importe_centavos else -p_importe_centavos end;

  select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
  if found then
    if (v_existente.cuenta_id, v_existente.tipo, v_existente.fecha, v_existente.concepto, v_existente.referencia,
        v_existente.importe_centavos, v_existente.pago_id, v_existente.revierte_id, v_existente.reemplaza_id)
        is distinct from (p_cuenta, p_tipo, p_fecha, v_concepto, v_referencia, v_efecto, null::uuid, null::uuid, null::uuid) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;

  perform privado.validar_fecha_movimiento(p_fecha);
  perform privado.cuenta_activa(p_cuenta);
  begin
    insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, registrado_por, clave_operacion)
    values (p_cuenta, p_tipo, p_fecha, v_concepto, v_referencia, v_efecto, v_actor, p_clave)
    returning id into v_id;
  exception when unique_violation then
    -- Otro envío con la misma clave confirmó primero.
    select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
    if not found then
      raise;
    end if;
    if (v_existente.cuenta_id, v_existente.tipo, v_existente.fecha, v_existente.concepto, v_existente.referencia,
        v_existente.importe_centavos, v_existente.pago_id)
        is distinct from (p_cuenta, p_tipo, p_fecha, v_concepto, v_referencia, v_efecto, null::uuid) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end;
  perform privado.registrar('movimiento_financiero', v_id, null, 'registrar_movimiento',
    jsonb_build_object('cuenta_id', p_cuenta, 'tipo', p_tipo, 'fecha', p_fecha, 'concepto', v_concepto,
      'importe_centavos', v_efecto), v_actor);
  return v_id;
end;
$$;

-- Registra un pago validado en la caja o el banco donde está el dinero. El
-- ingreso es el importe validado del pago y se enlaza a él y a su recibo.
create function public.admin_registrar_pago_en_cuenta(p_pago uuid, p_cuenta uuid, p_fecha date, p_clave uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_pago public.pagos;
  v_cuenta public.cuentas_financieras;
  v_existente public.movimientos_financieros;
  v_id uuid;
begin
  perform privado.exigir_clave(p_clave);
  -- Orden de bloqueo: pago, luego cuenta.
  select * into v_pago from public.pagos where id = p_pago for update;
  if not found then
    raise exception 'No existe ese pago.' using errcode = 'P0001';
  end if;
  select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
  if found then
    if (v_existente.pago_id, v_existente.cuenta_id, v_existente.fecha, v_existente.revierte_id, v_existente.reemplaza_id)
        is distinct from (p_pago, p_cuenta, p_fecha, null::uuid, null::uuid) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;
  if v_pago.estado <> 'validado' then
    raise exception 'Solo un pago validado entra en caja o banco.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.movimientos_financieros m
    where m.pago_id = p_pago and m.revierte_id is null
      and not exists (select 1 from public.movimientos_financieros r where r.revierte_id = m.id)
  ) then
    raise exception 'Este pago ya está registrado en caja o banco.' using errcode = 'P0001';
  end if;
  perform privado.validar_fecha_movimiento(p_fecha);
  if p_fecha < v_pago.fecha_pago then
    raise exception 'El dinero no puede entrar antes de la fecha del pago (%).', to_char(v_pago.fecha_pago, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  v_cuenta := privado.cuenta_activa(p_cuenta);
  perform privado.exigir_cuenta_para_pago(v_cuenta, v_pago);

  insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id, registrado_por, clave_operacion)
  values (p_cuenta, 'ingreso', p_fecha, privado.concepto_pago(v_pago), v_pago.referencia, v_pago.importe_centavos, p_pago, v_actor, p_clave)
  returning id into v_id;
  perform privado.registrar('movimiento_financiero', v_id, null, 'registrar_pago_en_cuenta',
    jsonb_build_object('cuenta_id', p_cuenta, 'pago_id', p_pago, 'familia_id', v_pago.familia_id, 'recibo', v_pago.recibo_numero,
      'fecha', p_fecha, 'importe_centavos', v_pago.importe_centavos), v_actor);
  return v_id;
end;
$$;

-- Corrige un movimiento: lo revierte con otro de signo contrario en la misma
-- cuenta y fecha y, si se pide, registra el reemplazo con los datos correctos.
-- El reemplazo de un pago conserva el pago y su importe; puede cambiar la
-- cuenta y la fecha. Devuelve la reversión.
create function public.admin_corregir_movimiento(
  p_movimiento uuid, p_motivo text, p_reemplazar boolean,
  p_cuenta uuid, p_tipo text, p_fecha date, p_concepto text, p_referencia text, p_importe_centavos integer,
  p_clave uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 300);
  v_original public.movimientos_financieros;
  v_existente public.movimientos_financieros;
  v_reemplazo_previo public.movimientos_financieros;
  v_pago public.pagos;
  v_cuenta public.cuentas_financieras;
  v_tipo text;
  v_concepto text;
  v_referencia text;
  v_efecto integer;
  v_reversion uuid;
  v_reemplazo uuid;
  v_clave_reemplazo uuid := case when p_clave is not null
    then md5(p_clave::text || ':reemplazo')::uuid end;
begin
  perform privado.exigir_clave(p_clave);
  if p_reemplazar is null then
    raise exception 'Indica si la corrección registra un reemplazo.' using errcode = 'P0001';
  end if;
  select * into v_original from public.movimientos_financieros where id = p_movimiento;
  if not found then
    raise exception 'No existe ese movimiento.' using errcode = 'P0001';
  end if;
  -- Orden de bloqueo: pago, movimiento y cuentas.
  if v_original.pago_id is not null then
    select * into v_pago from public.pagos where id = v_original.pago_id for update;
  end if;
  perform 1 from public.movimientos_financieros where id = p_movimiento for update;

  -- Datos del reemplazo, normalizados para comparar un reintento.
  if p_reemplazar then
    if v_original.pago_id is not null then
      v_tipo := 'ingreso';
      v_concepto := v_original.concepto;
      v_referencia := v_original.referencia;
      v_efecto := v_pago.importe_centavos;
      if p_importe_centavos is not null and p_importe_centavos <> v_pago.importe_centavos then
        raise exception 'El importe de un pago es el validado (%). Para otro importe hace falta revisar el pago.', privado.usd(v_pago.importe_centavos)
          using errcode = 'P0001';
      end if;
      if p_tipo is not null and p_tipo <> 'ingreso' then
        raise exception 'Un pago siempre es un ingreso.' using errcode = 'P0001';
      end if;
    else
      if p_tipo is null or p_tipo not in ('ingreso', 'gasto') then
        raise exception 'Elige si es un ingreso o un gasto.' using errcode = 'P0001';
      end if;
      v_tipo := p_tipo;
      v_concepto := privado.texto_requerido(p_concepto, 'el concepto', 120);
      v_referencia := privado.texto_opcional(p_referencia, 'la referencia', 80);
      perform privado.importe_movimiento(p_importe_centavos);
      v_efecto := case p_tipo when 'ingreso' then p_importe_centavos else -p_importe_centavos end;
    end if;
  end if;

  select * into v_existente from public.movimientos_financieros where clave_operacion = p_clave;
  if found then
    select * into v_reemplazo_previo from public.movimientos_financieros where clave_operacion = v_clave_reemplazo;
    if (v_existente.revierte_id, v_existente.motivo) is distinct from (p_movimiento, v_motivo)
      or (v_reemplazo_previo.id is not null) <> p_reemplazar
      or (p_reemplazar and (v_reemplazo_previo.cuenta_id, v_reemplazo_previo.tipo, v_reemplazo_previo.fecha, v_reemplazo_previo.concepto,
          v_reemplazo_previo.referencia, v_reemplazo_previo.importe_centavos)
          is distinct from (p_cuenta, v_tipo, p_fecha, v_concepto, v_referencia, v_efecto)) then
      perform privado.clave_reutilizada();
    end if;
    return v_existente.id;
  end if;

  if v_original.revierte_id is not null then
    raise exception 'Una reversión no se corrige. Corrige el movimiento de reemplazo si hace falta.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.movimientos_financieros where revierte_id = p_movimiento) then
    raise exception 'Este movimiento ya fue corregido. Recarga la página.' using errcode = 'P0001';
  end if;

  if p_reemplazar then
    perform privado.validar_fecha_movimiento(p_fecha);
    if v_original.pago_id is not null and p_fecha < v_pago.fecha_pago then
      raise exception 'El dinero no puede entrar antes de la fecha del pago (%).', to_char(v_pago.fecha_pago, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end if;
  -- Bloquea las cuentas en orden de identificador. La reversión cambia
  -- el saldo de la cuenta original, que debe estar activa.
  perform 1 from public.cuentas_financieras
  where id in (v_original.cuenta_id, case when p_reemplazar then p_cuenta end)
  order by id for share;
  if exists (
    select 1 from public.cuentas_financieras where id = v_original.cuenta_id and archivado_en is not null
  ) then
    raise exception 'Restaura la cuenta original antes de corregir el movimiento.' using errcode = 'P0001';
  end if;
  if p_reemplazar then
    v_cuenta := privado.cuenta_activa(p_cuenta);
    if v_original.pago_id is not null then
      perform privado.exigir_cuenta_para_pago(v_cuenta, v_pago);
    end if;
    if (p_cuenta, v_tipo, p_fecha, v_concepto, v_referencia, v_efecto)
        is not distinct from (v_original.cuenta_id, v_original.tipo, v_original.fecha, v_original.concepto, v_original.referencia, v_original.importe_centavos) then
      raise exception 'El reemplazo es igual al movimiento original. Cambia algún dato o revierte sin reemplazo.' using errcode = 'P0001';
    end if;
  end if;

  insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id,
    revierte_id, motivo, registrado_por, clave_operacion)
  values (v_original.cuenta_id, v_original.tipo, v_original.fecha, v_original.concepto, v_original.referencia,
    -v_original.importe_centavos, v_original.pago_id, p_movimiento, v_motivo, v_actor, p_clave)
  returning id into v_reversion;

  if p_reemplazar then
    insert into public.movimientos_financieros (cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id,
      reemplaza_id, motivo, registrado_por, clave_operacion)
    values (p_cuenta, v_tipo, p_fecha, v_concepto, v_referencia, v_efecto, v_original.pago_id,
      p_movimiento, v_motivo, v_actor, v_clave_reemplazo)
    returning id into v_reemplazo;
  end if;

  perform privado.registrar('movimiento_financiero', p_movimiento, null, 'corregir_movimiento',
    jsonb_build_object('reversion_id', v_reversion, 'reemplazo_id', v_reemplazo, 'motivo', v_motivo,
      'antes', jsonb_build_object('cuenta_id', v_original.cuenta_id, 'tipo', v_original.tipo, 'fecha', v_original.fecha,
        'concepto', v_original.concepto, 'importe_centavos', v_original.importe_centavos),
      'despues', case when p_reemplazar then jsonb_build_object('cuenta_id', p_cuenta, 'tipo', v_tipo, 'fecha', p_fecha,
        'concepto', v_concepto, 'importe_centavos', v_efecto) end,
      'pago_id', v_original.pago_id), v_actor);
  return v_reversion;
end;
$$;

-- ─── Reporte al corte ──────────────────────────────────────────────────────

-- Foto financiera en una sola consulta (misma instantánea para todas las
-- hojas). Refleja lo registrado hasta ahora, filtrado por su fecha de negocio:
-- movimientos por su fecha; pagos validados por la fecha del pago; cargos sin
-- anular por el inicio de su período; aplicaciones netas entre un pago y un
-- cargo incluidos. Un registro tardío con fecha anterior cambia un corte ya
-- exportado. Importes en centavos.
create function public.admin_reporte_financiero(p_corte date)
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
      'pagos_descuadrados', (select count(*) from pagos_saldo where en_caja not in (0, importe_centavos))
    )
  ) into v_resultado;

  return v_resultado;
end;
$$;

revoke all on function
  public.admin_crear_cuenta_financiera(text, text),
  public.admin_archivar_cuenta_financiera(uuid),
  public.admin_restaurar_cuenta_financiera(uuid),
  public.admin_registrar_movimiento(uuid, text, date, text, text, integer, uuid),
  public.admin_registrar_pago_en_cuenta(uuid, uuid, date, uuid),
  public.admin_corregir_movimiento(uuid, text, boolean, uuid, text, date, text, text, integer, uuid),
  public.admin_reporte_financiero(date)
from public, anon;

grant execute on function
  public.admin_crear_cuenta_financiera(text, text),
  public.admin_archivar_cuenta_financiera(uuid),
  public.admin_restaurar_cuenta_financiera(uuid),
  public.admin_registrar_movimiento(uuid, text, date, text, text, integer, uuid),
  public.admin_registrar_pago_en_cuenta(uuid, uuid, date, uuid),
  public.admin_corregir_movimiento(uuid, text, boolean, uuid, text, date, text, text, integer, uuid),
  public.admin_reporte_financiero(date)
to authenticated;
