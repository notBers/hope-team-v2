-- HOPE TEAM V2 · Funciones · tienda
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

CREATE FUNCTION privado.cancelar_pedido(p_pedido uuid, p_motivo text, p_actor uuid, p_clave uuid, p_solo_vencido boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
        raise exception 'otro pago' using errcode = 'HTM03';
      end if;
      exit;
    exception when sqlstate 'HTM03' then null;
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

CREATE FUNCTION privado.exigir_cancelacion_pedido() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.origen = 'tienda' and new.anulado_en is not null and old.anulado_en is null
    and not exists (select 1 from public.pedidos where id = new.pedido_id and estado = 'cancelado') then
    raise exception 'Un cargo de tienda se anula al cancelar su pedido.' using errcode = 'P0001';
  end if;
  if new.origen = 'taller' and new.anulado_en is not null and old.anulado_en is null
    and exists (select 1 from public.vouchers where cargo_id = new.id) then
    raise exception 'El cargo de un voucher se corrige desde el taller: cambia el presupuesto o cancela el voucher.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

CREATE FUNCTION privado.exigir_pedido_vigente_aplicacion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION privado.leer_lineas(p_lineas jsonb) RETURNS TABLE(variante_id uuid, cantidad integer) LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION privado.numero_pedido(p_numero bigint) RETURNS text LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 'P-' || lpad(p_numero::text, 6, '0') $$;

CREATE FUNCTION privado.puede_ver_tienda() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select privado.administra_modulo('tienda') or exists (select 1 from privado.familias_vigentes_del_usuario())
$$;

CREATE FUNCTION privado.reserva_vigente(p_pedido uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.pedidos p join public.cargos c on c.pedido_id = p.id
    where p.id = p_pedido and p.reserva = 'reservada'
      and (p.reserva_vence_en > now() or privado.cubierto_en(c.id) <= p.reserva_vence_en)
  )
$$;

CREATE FUNCTION privado.reservado(p_variante uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(sum(l.cantidad), 0)::integer
  from public.pedido_lineas l join public.pedidos p on p.id = l.pedido_id
  where l.variante_id = p_variante and p.reserva = 'reservada' and privado.reserva_vigente(p.id)
$$;

CREATE FUNCTION privado.resumen_pedido(p_pedido uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'pedido_id', p.id, 'numero', privado.numero_pedido(p.numero), 'estado', p.estado, 'reserva', p.reserva,
    'reserva_vence_en', p.reserva_vence_en, 'total_centavos', p.total_centavos, 'cargo_id', c.id,
    'aplicado_centavos', privado.aplicado_a_cargo(c.id),
    'pendiente_centavos', case when c.anulado_en is null then c.importe_centavos - privado.aplicado_a_cargo(c.id) else 0 end)
  from public.pedidos p join public.cargos c on c.pedido_id = p.id
  where p.id = p_pedido
$$;

CREATE FUNCTION privado.vencer_reservas(p_actor uuid, p_limite integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION public.admin_ajustar_existencias(p_variante uuid, p_cantidad integer, p_motivo text, p_clave uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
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

CREATE FUNCTION public.admin_archivar_producto(p_id uuid, p_archivar boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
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

CREATE FUNCTION public.admin_archivar_variante(p_id uuid, p_archivar boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
begin
  update public.variantes set archivado_en = case when p_archivar then coalesce(archivado_en, now()) end where id = p_id;
  if not found then
    raise exception 'No existe esa variante.' using errcode = 'P0001';
  end if;
  perform privado.registrar('variante', p_id, null, case when p_archivar then 'archivar_variante' else 'restaurar_variante' end, '{}', v_actor);
end;
$$;

CREATE FUNCTION public.admin_cancelar_pedido(p_pedido uuid, p_motivo text, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la cancelación', 300);
begin
  perform privado.exigir_clave(p_clave);
  return privado.cancelar_pedido(p_pedido, v_motivo, v_actor, p_clave, false);
end;
$$;

CREATE FUNCTION public.admin_configurar_tienda(p_dias_reserva integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
begin
  if p_dias_reserva is null or p_dias_reserva < 1 or p_dias_reserva > 30 then
    raise exception 'La reserva dura entre 1 y 30 días.' using errcode = 'P0001';
  end if;
  update public.tienda_configuracion set dias_reserva = p_dias_reserva, actualizado_en = now(), actualizado_por = v_actor where id;
  perform privado.registrar('tienda', '00000000-0000-0000-0000-000000000000', null, 'configurar_reserva',
    jsonb_build_object('dias_reserva', p_dias_reserva), v_actor);
end;
$$;

CREATE FUNCTION public.admin_entregar_pedido(p_pedido uuid, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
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

CREATE FUNCTION public.admin_guardar_imagen_producto(p_id uuid, p_ruta text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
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
$_$;

CREATE FUNCTION public.admin_guardar_producto(p_id uuid, p_nombre text, p_descripcion text, p_marca text DEFAULT NULL::text, p_categoria uuid DEFAULT NULL::uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre del producto', 120);
  v_descripcion text := nullif(btrim(coalesce(p_descripcion, '')), '');
  v_id uuid;
begin
  if v_descripcion is not null and length(v_descripcion) > 600 then
    raise exception 'La descripción admite hasta 600 caracteres.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.productos (nombre, descripcion, marca, categoria_id, creado_por)
    values (v_nombre, v_descripcion, nullif(btrim(p_marca), ''), p_categoria, v_actor) returning id into v_id;
    perform privado.registrar('producto', v_id, null, 'crear_producto', jsonb_build_object('nombre', v_nombre), v_actor);
  else
    update public.productos set nombre = v_nombre, descripcion = v_descripcion, marca = nullif(btrim(p_marca), ''), categoria_id = p_categoria where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'No existe ese producto.' using errcode = 'P0001';
    end if;
    perform privado.registrar('producto', v_id, null, 'editar_producto', jsonb_build_object('nombre', v_nombre), v_actor);
  end if;
  return v_id;
end;
$$;

CREATE FUNCTION public.admin_guardar_variante(p_id uuid, p_producto uuid, p_nombre text, p_precio_centavos integer, p_existencias integer, p_sku text DEFAULT NULL::text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la variante', 80);
  v_id uuid;
begin
  if p_precio_centavos is null or p_precio_centavos < 1 or p_precio_centavos > 50000000 then
    raise exception 'Indica un precio entre $0.01 y $500,000.00.' using errcode = 'P0001';
  end if;
  begin
    if p_id is null then
      if not exists (select 1 from public.productos where id = p_producto) then
        raise exception 'No existe ese producto.' using errcode = 'P0001';
      end if;
      if p_existencias is null or p_existencias < 0 or p_existencias > 100000 then
        raise exception 'Indica las existencias iniciales.' using errcode = 'P0001';
      end if;
      insert into public.variantes (producto_id, nombre, precio_centavos, existencias, sku)
      values (p_producto, v_nombre, p_precio_centavos, p_existencias, upper(nullif(btrim(p_sku), ''))) returning id into v_id;
      insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, creado_por)
      values (v_id, 'alta', p_existencias, p_existencias, v_actor);
      perform privado.registrar('variante', v_id, null, 'crear_variante',
        jsonb_build_object('producto_id', p_producto, 'nombre', v_nombre, 'precio_centavos', p_precio_centavos, 'existencias', p_existencias), v_actor);
    else
      -- El precio nuevo vale para los pedidos siguientes; los confirmados
      -- conservan su copia.
      update public.variantes set nombre = v_nombre, precio_centavos = p_precio_centavos,
        sku = coalesce(upper(nullif(btrim(p_sku), '')), sku) where id = p_id returning id into v_id;
      if v_id is null then
        raise exception 'No existe esa variante.' using errcode = 'P0001';
      end if;
      perform privado.registrar('variante', v_id, null, 'editar_variante',
        jsonb_build_object('nombre', v_nombre, 'precio_centavos', p_precio_centavos), v_actor);
    end if;
  exception when unique_violation then
    raise exception 'El producto ya tiene esa variante, o el SKU está en uso.' using errcode = 'P0001';
  end;
  return v_id;
end;
$_$;

CREATE FUNCTION public.admin_vencer_reservas() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return privado.vencer_reservas(privado.exigir_modulo('tienda'), 200);
end;
$$;

CREATE FUNCTION public.disponible_variante(p_variante uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when privado.puede_ver_tienda() then
    (select v.existencias - privado.reservado(v.id) from public.variantes v where v.id = p_variante) end
$$;

CREATE FUNCTION public.familia_cancelar_pedido(p_pedido uuid, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION public.familia_confirmar_pedido(p_familia uuid, p_lineas jsonb, p_total_centavos integer, p_clave uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  perform privado.exigir_sin_vencidos(p_familia, privado.area_de_modulo('tienda'));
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
  insert into public.pedidos (area_id, familia_id, total_centavos, reserva_vence_en, confirmado_por, clave_operacion)
  values (privado.area_de_modulo('tienda'), p_familia, v_total, now() + make_interval(days => v_dias), v_actor, p_clave)
  returning * into v_pedido;
  insert into public.pedido_lineas (pedido_id, variante_id, producto_nombre, variante_nombre, precio_centavos, cantidad, subtotal_centavos)
  select v_pedido.id, v.id, pr.nombre, v.nombre, v.precio_centavos, l.cantidad, v.precio_centavos * l.cantidad
  from privado.leer_lineas(p_lineas) l join public.variantes v on v.id = l.variante_id join public.productos pr on pr.id = v.producto_id;
  insert into public.inventario_movimientos (variante_id, tipo, cantidad, existencias_despues, pedido_id, creado_por)
  select l.variante_id, 'reserva', l.cantidad, v.existencias, v_pedido.id, v_actor
  from public.pedido_lineas l join public.variantes v on v.id = l.variante_id where l.pedido_id = v_pedido.id;

  insert into public.cargos (area_id, origen, familia_id, pedido_id, plan_nombre, periodo_desde, periodo_hasta, vence_el,
    modo, motivo_importe, importe_centavos, emitido_por, clave_operacion)
  values (v_pedido.area_id, 'tienda', p_familia, v_pedido.id, 'Tienda · Pedido ' || privado.numero_pedido(v_pedido.numero), v_hoy, v_hoy,
    greatest(v_hoy, (v_pedido.reserva_vence_en at time zone 'America/Mexico_City')::date),
    'manual', 'Pedido de tienda', v_total, v_actor, md5(p_clave::text || ':cargo')::uuid)
  returning id into v_cargo;
  perform privado.registrar('pedido', v_pedido.id, null, 'confirmar_pedido',
    jsonb_build_object('numero', v_pedido.numero, 'familia_id', p_familia, 'total_centavos', v_total, 'cargo_id', v_cargo), v_actor);

  v_saldo := privado.aplicar_saldo(v_cargo, v_actor, md5(p_clave::text || ':saldo')::uuid);
  return privado.resumen_pedido(v_pedido.id) || jsonb_build_object('repetido', false, 'saldo_estado', v_saldo.estado);
end;
$$;

CREATE FUNCTION public.familia_vista_pedido(p_familia uuid, p_lineas jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  v_saldo := privado.saldo_libre(p_familia, privado.area_de_modulo('tienda'));
  return jsonb_build_object(
    'lineas', v_lineas, 'total_centavos', v_total, 'saldo_a_favor_centavos', v_saldo,
    'a_aplicar_centavos', least(v_saldo, v_total), 'pendiente_centavos', v_total - least(v_saldo, v_total),
    'dias_reserva', (select dias_reserva from public.tienda_configuracion where id));
end;
$$;

CREATE FUNCTION public.servicio_vencer_reservas() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return privado.vencer_reservas(privado.actor_programador(), 200);
end;
$$;
