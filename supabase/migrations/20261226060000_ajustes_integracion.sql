-- HOPE TEAM V2 · ajustes de integración: categorías de producto, inventario mínimo, SKU y registro por área.

-- ─── Categorías de producto ────────────────────────────────────────────────
create unique index categorias_producto_nombre_unico on public.categorias_producto (lower(nombre));

create function public.admin_guardar_categoria_producto(p_id uuid, p_nombre text, p_orden integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la categoría', 60);
  v_id uuid;
begin
  if p_orden is not null and p_orden not between 0 and 10000 then
    raise exception 'El orden va de 0 a 10000.' using errcode = 'P0001';
  end if;
  begin
    if p_id is null then
      insert into public.categorias_producto (nombre, orden) values (v_nombre, coalesce(p_orden, 0)) returning id into v_id;
    else
      update public.categorias_producto set nombre = v_nombre, orden = coalesce(p_orden, orden) where id = p_id returning id into v_id;
      if v_id is null then
        raise exception 'No existe esa categoría.' using errcode = 'P0001';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'Ya existe una categoría con ese nombre.' using errcode = 'P0001';
  end;
  perform privado.registrar('categoria_producto', v_id, null, case when p_id is null then 'crear' else 'corregir' end,
    jsonb_build_object('nombre', v_nombre, 'orden', p_orden), v_actor);
  return v_id;
end;
$$;

create function public.admin_archivar_categoria_producto(p_id uuid, p_archivar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
  v public.categorias_producto;
begin
  if p_archivar is null then
    raise exception 'Indica si se archiva o se restaura.' using errcode = 'P0001';
  end if;
  select * into v from public.categorias_producto where id = p_id for update;
  if not found then
    raise exception 'No existe esa categoría.' using errcode = 'P0001';
  end if;
  if (v.archivada_en is not null) = p_archivar then
    return;
  end if;
  if p_archivar and exists (select 1 from public.productos where categoria_id = p_id and archivado_en is null) then
    raise exception 'La categoría tiene productos activos. Cámbialos de categoría o archívalos primero.' using errcode = 'P0001';
  end if;
  update public.categorias_producto set archivada_en = case when p_archivar then now() end where id = p_id;
  perform privado.registrar('categoria_producto', p_id, null, case when p_archivar then 'archivar' else 'restaurar' end, '{}', v_actor);
end;
$$;

-- Un producto activo no entra en una categoría archivada. El bloqueo compartido
-- ordena el alta con un archivado simultáneo.
create function privado.exigir_categoria_producto_activa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.categoria_id is not null and new.archivado_en is null
    and (tg_op = 'INSERT' or new.categoria_id is distinct from old.categoria_id or old.archivado_en is not null) then
    perform 1 from public.categorias_producto where id = new.categoria_id and archivada_en is null for share;
    if not found then
      raise exception 'Elige una categoría activa.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger productos_categoria_activa before insert or update of categoria_id, archivado_en on public.productos
  for each row execute function privado.exigir_categoria_producto_activa();

-- ─── Inventario mínimo y SKU ───────────────────────────────────────────────
create function public.admin_fijar_minimo_variante(p_variante uuid, p_minimo integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('tienda');
  v_antes integer;
begin
  if p_minimo is null or p_minimo not between 0 and 1000 then
    raise exception 'El mínimo va de 0 a 1000 unidades.' using errcode = 'P0001';
  end if;
  select minimo into v_antes from public.variantes where id = p_variante for update;
  if not found then
    raise exception 'No existe esa variante.' using errcode = 'P0001';
  end if;
  if v_antes = p_minimo then
    return;
  end if;
  update public.variantes set minimo = p_minimo where id = p_variante;
  perform privado.registrar('variante', p_variante, null, 'fijar_minimo', jsonb_build_object('antes', v_antes, 'despues', p_minimo), v_actor);
end;
$$;

-- SKU: nulo conserva el actual; cadena vacía lo borra.
create or replace function public.admin_guardar_variante(p_id uuid, p_producto uuid, p_nombre text, p_precio_centavos integer, p_existencias integer, p_sku text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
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
        sku = case when p_sku is null then sku else upper(nullif(btrim(p_sku), '')) end where id = p_id returning id into v_id;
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
$$;

-- ─── Área de cada entrada del registro ─────────────────────────────────────
-- Lo comercial y lo del equipo nunca se mezclan; lo deportivo (alumnos,
-- álbumes, categorías, documentos…) es del área que lleva la academia; las
-- cuentas, invitaciones y ajustes comunes quedan para la administración general.
create or replace function privado.area_del_registro() returns trigger
language plpgsql volatile security definer set search_path = '' as $$
begin
  new.area_id := case new.entidad
    when 'pago' then (select area_id from public.pagos where id = new.entidad_id)
    when 'cargo' then (select area_id from public.cargos where id = new.entidad_id)
    when 'aplicacion_pago' then (select area_id from public.aplicaciones_pago where id = new.entidad_id)
    when 'operacion_cobro' then (select area_id from public.operaciones_cobro where id = new.entidad_id)
    when 'movimiento_financiero' then (select area_id from public.movimientos_financieros where id = new.entidad_id)
    when 'cuenta_financiera' then (select area_id from public.cuentas_financieras where id = new.entidad_id)
    when 'plan' then (select area_id from public.planes where id = new.entidad_id)
    when 'tarifa' then privado.area_de_tarifa(new.entidad_id)
    when 'matricula_plan' then privado.area_de_asignacion(new.entidad_id)
    when 'beneficio' then privado.area_de_beneficio(new.entidad_id)
    when 'emision' then privado.area_de_emision(new.entidad_id)
    when 'lote_emision' then (select area_id from public.lotes_emision where id = new.entidad_id)
    when 'solicitud' then (select area_id from public.solicitudes_servicio where id = new.entidad_id)
    when 'pedido' then privado.area_de_modulo('tienda') when 'producto' then privado.area_de_modulo('tienda') when 'variante' then privado.area_de_modulo('tienda')
    when 'categoria_producto' then privado.area_de_modulo('tienda') when 'tienda' then privado.area_de_modulo('tienda')
    when 'voucher' then privado.area_de_modulo('taller') when 'mecanico' then privado.area_de_modulo('taller')
    when 'administrador' then null when 'area' then null when 'invitacion' then null when 'familia' then null
    when 'programador_emision' then null
    else privado.area_de_modulo('academia') end;
  return new;
end;
$$;

revoke all on function public.admin_guardar_categoria_producto(uuid, text, integer), public.admin_archivar_categoria_producto(uuid, boolean),
  public.admin_fijar_minimo_variante(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_guardar_categoria_producto(uuid, text, integer), public.admin_archivar_categoria_producto(uuid, boolean),
  public.admin_fijar_minimo_variante(uuid, integer) to authenticated, service_role;
revoke all on function privado.exigir_categoria_producto_activa() from public, anon, authenticated, service_role;
