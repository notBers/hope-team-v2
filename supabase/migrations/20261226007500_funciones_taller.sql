-- HOPE TEAM V2 · Funciones · taller
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

create function public.admin_crear_mecanico(p_id uuid, p_nombre text, p_puede_cotizar boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('taller');
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre del mecánico', 80);
begin
  perform privado.exigir_clave(p_id);
  if exists (select 1 from public.mecanicos where id <> p_id and lower(nombre) = lower(v_nombre)) then
    raise exception 'Ya existe un mecánico con ese nombre.' using errcode = 'P0001';
  end if;
  insert into public.mecanicos (id, nombre, puede_cotizar) values (p_id, v_nombre, coalesce(p_puede_cotizar, false))
  on conflict (id) do update set nombre = excluded.nombre, puede_cotizar = excluded.puede_cotizar;
  perform privado.registrar('mecanico', p_id, null, 'guardar_mecanico', jsonb_build_object('nombre', v_nombre, 'puede_cotizar', p_puede_cotizar), v_actor);
  return p_id;
end;
$$;

create function public.admin_archivar_mecanico(p_mecanico uuid, p_archivar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_modulo('taller');
begin
  if p_archivar and exists (select 1 from public.vouchers where mecanico_id = p_mecanico and estado not in ('entregado', 'cancelado')) then
    raise exception 'Reasigna primero sus trabajos abiertos.' using errcode = 'P0001';
  end if;
  update public.mecanicos set archivado_en = case when p_archivar then now() end where id = p_mecanico and (archivado_en is null) = p_archivar;
  if found then
    perform privado.registrar('mecanico', p_mecanico, null, case when p_archivar then 'archivar' else 'restaurar' end, '{}', v_actor);
  end if;
end;
$$;

create function public.es_mecanico() returns boolean language sql stable set search_path = '' as $$
  select privado.mecanico_del_usuario() is not null
$$;

create function privado.mecanico_del_usuario() returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.mecanicos where user_id = (select auth.uid()) and archivado_en is null
$$;

create function public.guardar_bicicleta(p_id uuid, p_familia uuid, p_alumno uuid, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_previa public.bicicletas;
  v_anio integer := nullif(p_datos ->> 'anio', '')::integer;
begin
  if p_familia is null or not (p_familia in (select privado.familias_vigentes_del_usuario())
    or exists (select 1 from privado.areas_gestionadas() g where g in (privado.area_de_modulo('taller'), privado.area_de_modulo('academia')))) then
    raise exception 'Esa cuenta no es tuya.' using errcode = '42501';
  end if;
  perform privado.exigir_clave(p_id);
  if p_alumno is not null and not exists (select 1 from public.familia_alumnos fa where fa.familia_id = p_familia and fa.alumno_id = p_alumno and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)) then
    raise exception 'Ese alumno no está en la cuenta.' using errcode = '42501';
  end if;
  if v_anio is not null and v_anio not between 1980 and extract(year from now())::integer + 1 then
    raise exception 'Revisa el año de la bicicleta.' using errcode = 'P0001';
  end if;
  select * into v_previa from public.bicicletas where id = p_id for update;
  if found and v_previa.familia_id <> p_familia then
    raise exception 'Esa bicicleta es de otra cuenta.' using errcode = '42501';
  end if;
  insert into public.bicicletas (id, familia_id, alumno_id, marca, modelo, tipo, anio, talla, rodada, color, serie, notas, creado_por)
  values (p_id, p_familia, p_alumno, privado.texto_requerido(p_datos ->> 'marca', 'la marca', 60), privado.texto_requerido(p_datos ->> 'modelo', 'el modelo', 80),
    coalesce(nullif(p_datos ->> 'tipo', ''), 'trail'), v_anio, privado.texto_opcional(p_datos ->> 'talla', 'la talla', 20), privado.texto_opcional(p_datos ->> 'rodada', 'la rodada', 20),
    privado.texto_opcional(p_datos ->> 'color', 'el color', 40), privado.texto_opcional(p_datos ->> 'serie', 'el número de serie', 60), privado.texto_opcional(p_datos ->> 'notas', 'las notas', 500), v_actor)
  on conflict (id) do update set alumno_id = excluded.alumno_id, marca = excluded.marca, modelo = excluded.modelo, tipo = excluded.tipo, anio = excluded.anio, talla = excluded.talla,
    rodada = excluded.rodada, color = excluded.color, serie = excluded.serie, notas = excluded.notas;
  return p_id;
end;
$$;

create function public.archivar_bicicleta(p_id uuid, p_archivar boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_archivar and exists (select 1 from public.vouchers where bicicleta_id = p_id and estado not in ('entregado', 'cancelado')) then
    raise exception 'La bicicleta tiene un trabajo abierto en el taller.' using errcode = 'P0001';
  end if;
  update public.bicicletas set archivada_en = case when p_archivar then now() end
  where id = p_id and (familia_id in (select privado.familias_vigentes_del_usuario())
    or exists (select 1 from privado.areas_gestionadas() g where g = privado.area_de_modulo('taller')));
  if not found then
    raise exception 'No existe esa bicicleta.' using errcode = 'P0001';
  end if;
end;
$$;

create function privado.acceso_voucher(p_voucher uuid, p_usuario uuid) returns text
language sql stable security definer set search_path = '' as $$
  -- 'admin', 'mecanico', 'familia' o nulo. Recibe al usuario para servir también a las rutas del servidor.
  select case
    when exists (select 1 from public.administrador_areas x join public.administradores a on a.user_id = x.user_id and public.vinculo_vigente(a.vigente_desde, a.revocado_en)
      where x.user_id = p_usuario and x.area_id = v.area_id) then 'admin'
    when exists (select 1 from public.mecanicos m where m.id = v.mecanico_id and m.user_id = p_usuario and m.archivado_en is null) then 'mecanico'
    when v.familia_id in (select privado.familias_vigentes_de(p_usuario)) then 'familia' end
  from public.vouchers v where v.id = p_voucher
$$;

create function privado.voucher_para_cambio(p_voucher uuid, p_version integer) returns public.vouchers
language plpgsql security definer set search_path = '' as $$
declare
  v public.vouchers;
begin
  -- Familia antes que voucher: el mismo orden que pagos y pedidos.
  perform 1 from public.familias where id = (select familia_id from public.vouchers where id = p_voucher) for no key update;
  select * into v from public.vouchers where id = p_voucher for update;
  if not found then
    raise exception 'No existe ese voucher.' using errcode = 'P0001';
  end if;
  if p_version is not null and v.version <> p_version then
    raise exception 'El voucher cambió mientras lo revisabas. Recarga la página.' using errcode = 'P0001';
  end if;
  if v.estado in ('entregado', 'cancelado') then
    raise exception 'El voucher ya está cerrado.' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

create function privado.exigir_taller(p_voucher uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_acceso text := privado.acceso_voucher(p_voucher, (select auth.uid()));
begin
  if v_acceso = 'admin' then
    perform privado.exigir_area((select area_id from public.vouchers where id = p_voucher));
  elsif v_acceso is distinct from 'mecanico' then
    raise exception 'Este trabajo no está asignado a tu cuenta.' using errcode = '42501';
  end if;
  return v_acceso;
end;
$$;

create function privado.evento_voucher(p_voucher uuid, p_tipo text, p_de text, p_a text, p_mensaje text, p_visible boolean, p_actor uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.voucher_eventos (voucher_id, tipo, estado_de, estado_a, mensaje, visible_cliente, autor, autor_nombre, autor_rol)
  values (p_voucher, p_tipo, p_de, p_a, p_mensaje, p_visible, p_actor,
    coalesce((select nombre from public.mecanicos where user_id = p_actor), (select nombre from public.administradores where user_id = p_actor), 'Cliente'),
    case when exists (select 1 from public.mecanicos where user_id = p_actor) then 'mecanico' when exists (select 1 from public.administradores where user_id = p_actor) then 'taller' else 'cliente' end)
$$;

create function privado.crear_voucher(p_familia uuid, p_alumno uuid, p_bicicleta uuid, p_plan uuid, p_tipo text, p_titulo text, p_descripcion text, p_fecha date, p_actor uuid, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_previo public.vouchers;
  v_id uuid;
  v_titulo text := privado.texto_requerido(p_titulo, 'qué necesita la bicicleta', 120);
  v_descripcion text := privado.texto_requerido(p_descripcion, 'la descripción del problema', 2000);
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = p_familia and archivado_en is null for no key update;
  if not found then
    raise exception 'Elige una cuenta activa.' using errcode = 'P0001';
  end if;
  select * into v_previo from public.vouchers where clave_operacion = p_clave;
  if found then
    if (v_previo.familia_id, v_previo.titulo, v_previo.descripcion) is distinct from (p_familia, v_titulo, v_descripcion) then
      perform privado.clave_reutilizada();
    end if;
    return v_previo.id;
  end if;
  if p_bicicleta is not null and not exists (select 1 from public.bicicletas where id = p_bicicleta and familia_id = p_familia and archivada_en is null) then
    raise exception 'Elige una bicicleta de la cuenta.' using errcode = '42501';
  end if;
  if p_alumno is not null and not exists (select 1 from public.familia_alumnos fa where fa.familia_id = p_familia and fa.alumno_id = p_alumno and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)) then
    raise exception 'Ese alumno no está en la cuenta.' using errcode = '42501';
  end if;
  if p_fecha is not null and p_fecha < privado.hoy() then
    raise exception 'La fecha ya pasó.' using errcode = 'P0001';
  end if;
  insert into public.vouchers (area_id, familia_id, alumno_id, bicicleta_id, plan_id, tipo, titulo, descripcion, fecha_deseada, creado_por, clave_operacion)
  values (privado.area_de_modulo('taller'), p_familia, p_alumno, p_bicicleta, p_plan, coalesce(p_tipo, 'mecanico'), v_titulo, v_descripcion, p_fecha, p_actor, p_clave)
  returning id into v_id;
  perform privado.evento_voucher(v_id, 'estado', null, 'solicitado', null, true, p_actor);
  perform privado.registrar('voucher', v_id, p_alumno, 'crear_voucher', jsonb_build_object('titulo', v_titulo, 'familia_id', p_familia), p_actor);
  return v_id;
end;
$$;

create function public.familia_solicitar_voucher(p_familia uuid, p_alumno uuid, p_bicicleta uuid, p_titulo text, p_descripcion text, p_fecha date, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_familia_propia(p_familia);
begin
  if not exists (select 1 from public.vouchers where clave_operacion = p_clave) then
    perform privado.exigir_sin_vencidos(p_familia, privado.area_de_modulo('taller'));
  end if;
  return privado.crear_voucher(p_familia, p_alumno, p_bicicleta, null, 'mecanico', p_titulo, p_descripcion, p_fecha, v_actor, p_clave);
end;
$$;

create function public.admin_crear_voucher(p_familia uuid, p_alumno uuid, p_bicicleta uuid, p_tipo text, p_titulo text, p_descripcion text, p_fecha date, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  return privado.crear_voucher(p_familia, p_alumno, p_bicicleta, null, p_tipo, p_titulo, p_descripcion, p_fecha, privado.exigir_modulo('taller'), p_clave);
end;
$$;

create function public.admin_asignar_mecanico(p_voucher uuid, p_version integer, p_mecanico uuid, p_prometido date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_area((select area_id from public.vouchers where id = p_voucher));
  v public.vouchers := privado.voucher_para_cambio(p_voucher, p_version);
  v_nombre text;
begin
  if p_mecanico is not null then
    select nombre into v_nombre from public.mecanicos where id = p_mecanico and archivado_en is null for share;
    if not found then
      raise exception 'Elige un mecánico activo.' using errcode = 'P0001';
    end if;
  end if;
  update public.vouchers set mecanico_id = p_mecanico, prometido_para = p_prometido, version = version + 1, actualizado_en = now() where id = p_voucher;
  if v.mecanico_id is distinct from p_mecanico then
    perform privado.evento_voucher(p_voucher, 'asignacion', null, null, coalesce('Asignado a ' || v_nombre, 'Sin mecánico asignado'), true, v_actor);
    perform privado.registrar('voucher', p_voucher, null, 'asignar_mecanico', jsonb_build_object('antes', v.mecanico_id, 'despues', p_mecanico), v_actor);
  end if;
end;
$$;

create function public.taller_cambiar_estado(p_voucher uuid, p_version integer, p_estado text, p_mensaje text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_acceso text := privado.exigir_taller(p_voucher);
  v public.vouchers := privado.voucher_para_cambio(p_voucher, p_version);
  v_mensaje text := privado.texto_opcional(p_mensaje, 'el mensaje', 1000);
begin
  -- Cotizado y aprobado solo se alcanzan con un presupuesto; entregado tiene su propio cierre.
  if (v.estado, p_estado) not in (('solicitado', 'en_revision'), ('aprobado', 'en_proceso'), ('en_proceso', 'listo'), ('listo', 'en_proceso')) then
    raise exception 'Un voucher «%» no puede pasar a «%».', replace(v.estado, '_', ' '), replace(coalesce(p_estado, ''), '_', ' ') using errcode = 'P0001';
  end if;
  if p_estado = 'listo' and exists (select 1 from public.voucher_presupuestos where voucher_id = p_voucher and estado = 'enviado') then
    raise exception 'Hay un cambio de presupuesto esperando respuesta del cliente.' using errcode = 'P0001';
  end if;
  if v.estado = 'listo' and v_mensaje is null then
    raise exception 'Explica por qué el trabajo vuelve al taller.' using errcode = 'P0001';
  end if;
  update public.vouchers set estado = p_estado, version = version + 1, actualizado_en = now() where id = p_voucher;
  perform privado.evento_voucher(p_voucher, 'estado', v.estado, p_estado, v_mensaje, true, (select auth.uid()));
end;
$$;

create function public.taller_registrar_avance(p_voucher uuid, p_mensaje text, p_visible boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_acceso text := privado.exigir_taller(p_voucher);
begin
  perform privado.voucher_para_cambio(p_voucher, null);
  perform privado.evento_voucher(p_voucher, case when coalesce(p_visible, true) then 'avance' else 'nota_interna' end, null, null,
    privado.texto_requerido(p_mensaje, 'el avance', 1000), coalesce(p_visible, true), (select auth.uid()));
  update public.vouchers set actualizado_en = now() where id = p_voucher;
end;
$$;

create function public.taller_guardar_presupuesto(p_voucher uuid, p_version integer, p_diagnostico text, p_lineas jsonb, p_nota text, p_enviar boolean, p_clave uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_acceso text := privado.exigir_taller(p_voucher);
  v_actor uuid := (select auth.uid());
  v public.vouchers;
  v_previo public.voucher_presupuestos;
  v_id uuid;
  v_linea jsonb;
  v_orden integer := 0;
  v_total bigint := 0;
  v_variante record;
  v_cantidad integer;
  v_precio integer;
  v_diagnostico text := privado.texto_requerido(p_diagnostico, 'el diagnóstico', 2000);
begin
  perform privado.exigir_clave(p_clave);
  select * into v_previo from public.voucher_presupuestos where clave_operacion = p_clave;
  if found then
    if v_previo.voucher_id <> p_voucher then
      perform privado.clave_reutilizada();
    end if;
    return v_previo.id;
  end if;
  v := privado.voucher_para_cambio(p_voucher, p_version);
  if v.estado not in ('en_revision', 'cotizado', 'aprobado', 'en_proceso') then
    raise exception 'Abre primero la revisión del voucher.' using errcode = 'P0001';
  end if;
  if p_enviar and v_acceso = 'mecanico' and not (select puede_cotizar from public.mecanicos where id = v.mecanico_id) then
    raise exception 'Tu cuenta puede diagnosticar, pero el presupuesto lo envía la administración del taller.' using errcode = '42501';
  end if;
  if not p_enviar and v_acceso = 'mecanico' and not (select puede_cotizar from public.mecanicos where id = v.mecanico_id)
    and exists (select 1 from public.voucher_presupuestos where voucher_id = p_voucher and estado = 'enviado') then
    raise exception 'Hay un presupuesto enviado al cliente. Pide a la administración del taller que lo cambie.' using errcode = '42501';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) > 40 or (p_enviar and jsonb_array_length(p_lineas) = 0) then
    raise exception 'Agrega entre 1 y 40 conceptos.' using errcode = 'P0001';
  end if;
  update public.voucher_presupuestos set estado = 'sustituido' where voucher_id = p_voucher and estado in ('borrador', 'enviado');
  insert into public.voucher_presupuestos (voucher_id, numero, estado, diagnostico, nota, total_centavos, creado_por, enviado_en, clave_operacion)
  values (p_voucher, (select coalesce(max(numero), 0) + 1 from public.voucher_presupuestos where voucher_id = p_voucher), 'borrador', v_diagnostico,
    privado.texto_opcional(p_nota, 'la nota', 500), 0, v_actor, null, p_clave) returning id into v_id;
  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_orden := v_orden + 1;
    begin
      v_cantidad := (v_linea ->> 'cantidad')::integer;
      v_precio := (v_linea ->> 'precio_centavos')::integer;
    exception when others then
      raise exception 'Revisa cantidades y precios.' using errcode = 'P0001';
    end;
    if v_cantidad is null or v_cantidad not between 1 and 100 or v_precio is null or v_precio < 0 or v_precio > 50000000 or coalesce(v_linea ->> 'tipo', '') not in ('mano_obra', 'refaccion') then
      raise exception 'Revisa cantidades y precios.' using errcode = 'P0001';
    end if;
    v_variante := null;
    if nullif(v_linea ->> 'variante_id', '') is not null then
      select x.id into v_variante from public.variantes x where x.id = (v_linea ->> 'variante_id')::uuid and x.archivado_en is null;
      if not found or v_linea ->> 'tipo' <> 'refaccion' then
        raise exception 'Elige una refacción del inventario.' using errcode = 'P0001';
      end if;
    end if;
    insert into public.voucher_presupuesto_lineas (presupuesto_id, orden, tipo, descripcion, variante_id, cantidad, precio_centavos, subtotal_centavos)
    values (v_id, v_orden, v_linea ->> 'tipo', privado.texto_requerido(v_linea ->> 'descripcion', 'el concepto', 160), nullif(v_linea ->> 'variante_id', '')::uuid, v_cantidad, v_precio, v_cantidad * v_precio);
    v_total := v_total + v_cantidad::bigint * v_precio;
  end loop;
  if v_total > 50000000 or (p_enviar and v_total = 0) then
    raise exception 'El presupuesto debe estar entre $0.01 y $500,000.' using errcode = 'P0001';
  end if;
  update public.voucher_presupuestos set total_centavos = v_total, estado = case when p_enviar then 'enviado' else 'borrador' end, enviado_en = case when p_enviar then now() end where id = v_id;
  update public.vouchers set estado = case when p_enviar and estado = 'en_revision' then 'cotizado' when not p_enviar and estado = 'cotizado' then 'en_revision' else estado end,
    version = version + 1, actualizado_en = now() where id = p_voucher;
  if p_enviar then
    perform privado.evento_voucher(p_voucher, 'presupuesto', case when v.estado = 'en_revision' then v.estado end, case when v.estado = 'en_revision' then 'cotizado' end,
      case when v.cargo_id is null then 'Presupuesto enviado por ' else 'Cambio de presupuesto propuesto por ' end || privado.mxn(v_total::integer), true, v_actor);
  else
    perform privado.evento_voucher(p_voucher, 'nota_interna', case when v.estado = 'cotizado' then v.estado end, case when v.estado = 'cotizado' then 'en_revision' end, 'Diagnóstico guardado sin enviar', false, v_actor);
  end if;
  return v_id;
end;
$$;

create function privado.resolver_presupuesto(p_presupuesto uuid, p_aprobar boolean, p_motivo text, p_nota text, p_actor uuid, p_clave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.vouchers;
  v_p public.voucher_presupuestos;
  v_anterior public.voucher_presupuestos;
  v_cargo uuid;
  v_liberado integer := 0;
begin
  perform privado.exigir_clave(p_clave);
  select * into v_p from public.voucher_presupuestos where id = p_presupuesto;
  if not found then
    raise exception 'No existe ese presupuesto.' using errcode = 'P0001';
  end if;
  perform 1 from public.familias where id = (select familia_id from public.vouchers where id = v_p.voucher_id) for no key update;
  select * into v_p from public.voucher_presupuestos where id = p_presupuesto for update;
  if v_p.clave_respuesta = p_clave then
    return jsonb_build_object('estado', v_p.estado, 'repetido', true);
  end if;
  v := privado.voucher_para_cambio(v_p.voucher_id, null);
  if v_p.estado <> 'enviado' then
    raise exception 'Este presupuesto ya no está vigente. Recarga la página.' using errcode = 'P0001';
  end if;
  if not p_aprobar then
    update public.voucher_presupuestos set estado = 'rechazado', respondido_por = p_actor, respondido_en = now(), motivo_respuesta = privado.texto_requerido(p_motivo, 'el motivo', 500), clave_respuesta = p_clave where id = p_presupuesto;
    update public.vouchers set estado = case when estado = 'cotizado' then 'en_revision' else estado end, version = version + 1, actualizado_en = now() where id = v.id;
    perform privado.evento_voucher(v.id, 'presupuesto', case when v.estado = 'cotizado' then v.estado end, case when v.estado = 'cotizado' then 'en_revision' end, 'Presupuesto no aceptado: ' || p_motivo, true, p_actor);
    return jsonb_build_object('estado', 'rechazado', 'repetido', false);
  end if;

  select * into v_anterior from public.voucher_presupuestos where voucher_id = v.id and estado = 'aprobado' for update;
  if v_anterior.id is not null then
    perform privado.mover_refacciones(v_anterior.id, false, p_actor);
    update public.voucher_presupuestos set estado = 'sustituido' where id = v_anterior.id;
  end if;
  perform privado.mover_refacciones(p_presupuesto, true, p_actor);
  v_cargo := v.cargo_id;
  -- Mismo total: el cargo no cambia. Otro total: se anula el cargo, lo pagado vuelve al saldo a favor y el cargo nuevo lo toma.
  if v_cargo is null or v_anterior.total_centavos <> v_p.total_centavos then
    if v_cargo is not null then
      v_liberado := privado.liberar_cargo(v_cargo, 'Cambio de presupuesto del voucher ' || v.numero, p_actor, p_clave);
      -- Las restricciones exigen cargo en un trabajo aprobado y la anulación exige soltarlo antes:
      -- dentro de la transacción pasa por «cotizado» y la actualización final repone su estado.
      update public.vouchers set estado = 'cotizado', cargo_id = null where id = v.id;
      update public.cargos set anulado_en = now(), anulado_por = p_actor, motivo_anulacion = 'Cambio de presupuesto del voucher ' || v.numero where id = v_cargo;
    end if;
    v_cargo := privado.cargo_de_cuenta(v.area_id, 'taller', v.familia_id, left('Taller · Voucher ' || v.numero || ' · ' || v.titulo, 120), v_p.total_centavos,
      privado.hoy() + (select dias_vencimiento_taller from public.taller_configuracion), 'Presupuesto ' || v_p.numero || ' aprobado', v.id, null, p_actor, md5(p_clave::text || ':cargo')::uuid);
  end if;
  update public.voucher_presupuestos set estado = 'aprobado', respondido_por = p_actor, respondido_en = now(), motivo_respuesta = p_nota, clave_respuesta = p_clave where id = p_presupuesto;
  update public.vouchers set estado = case when v.estado = 'cotizado' then 'aprobado' else v.estado end, cargo_id = v_cargo, version = version + 1, actualizado_en = now() where id = v.id;
  perform privado.evento_voucher(v.id, 'presupuesto', case when v.estado = 'cotizado' then v.estado end, case when v.estado = 'cotizado' then 'aprobado' end,
    'Presupuesto aprobado por ' || privado.mxn(v_p.total_centavos) || coalesce('. ' || p_nota, ''), true, p_actor);
  perform privado.registrar('voucher', v.id, v.alumno_id, 'aprobar_presupuesto', jsonb_build_object('presupuesto_id', p_presupuesto, 'total_centavos', v_p.total_centavos,
    'cargo_id', v_cargo, 'cargo_anterior', v.cargo_id, 'liberado_centavos', v_liberado), p_actor);
  return jsonb_build_object('estado', 'aprobado', 'cargo_id', v_cargo, 'liberado_centavos', v_liberado, 'repetido', false);
end;
$$;

create function public.familia_responder_presupuesto(p_presupuesto uuid, p_aprobar boolean, p_motivo text, p_clave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if privado.acceso_voucher((select voucher_id from public.voucher_presupuestos where id = p_presupuesto and estado <> 'borrador'), (select auth.uid())) is distinct from 'familia' then
    raise exception 'Ese presupuesto no es de tu cuenta.' using errcode = '42501';
  end if;
  return privado.resolver_presupuesto(p_presupuesto, p_aprobar, p_motivo, null, (select auth.uid()), p_clave);
end;
$$;

create function public.admin_responder_presupuesto(p_presupuesto uuid, p_aprobar boolean, p_constancia text, p_clave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_area((select v.area_id from public.voucher_presupuestos p join public.vouchers v on v.id = p.voucher_id where p.id = p_presupuesto));
  v_constancia text := privado.texto_requerido(p_constancia, 'cómo autorizó el cliente', 300);
begin
  return privado.resolver_presupuesto(p_presupuesto, p_aprobar, v_constancia, 'Autorizado en taller: ' || v_constancia, v_actor, p_clave);
end;
$$;

create function privado.cancelar_voucher(p_voucher uuid, p_motivo text, p_actor uuid, p_clave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.vouchers;
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo de la cancelación', 300);
  v_liberado integer := 0;
  v_aprobado uuid;
begin
  perform privado.exigir_clave(p_clave);
  perform 1 from public.familias where id = (select familia_id from public.vouchers where id = p_voucher) for no key update;
  select * into v from public.vouchers where id = p_voucher for update;
  if v.estado = 'cancelado' and v.clave_cancelacion = p_clave then
    return jsonb_build_object('estado', 'cancelado', 'repetido', true);
  end if;
  v := privado.voucher_para_cambio(p_voucher, null);
  if v.cargo_id is not null then
    v_liberado := privado.liberar_cargo(v.cargo_id, 'Voucher ' || v.numero || ' cancelado: ' || v_motivo, p_actor, p_clave);
  end if;
  select id into v_aprobado from public.voucher_presupuestos where voucher_id = p_voucher and estado = 'aprobado';
  if v_aprobado is not null then
    perform privado.mover_refacciones(v_aprobado, false, p_actor);
  end if;
  update public.voucher_presupuestos set estado = 'sustituido' where voucher_id = p_voucher and estado in ('borrador', 'enviado');
  update public.vouchers set estado = 'cancelado', cargo_id = null, motivo_cancelacion = v_motivo, clave_cancelacion = p_clave, version = version + 1, actualizado_en = now() where id = p_voucher;
  if v.cargo_id is not null then
    update public.cargos set anulado_en = now(), anulado_por = p_actor, motivo_anulacion = left('Voucher ' || v.numero || ' cancelado: ' || v_motivo, 300) where id = v.cargo_id;
  end if;
  update public.solicitudes_servicio set estado = 'cancelada' where voucher_id = p_voucher;
  perform privado.evento_voucher(p_voucher, 'estado', v.estado, 'cancelado', v_motivo || case when v_liberado > 0 then '. ' || privado.mxn(v_liberado) || ' quedan como saldo a favor.' else '' end, true, p_actor);
  perform privado.registrar('voucher', p_voucher, v.alumno_id, 'cancelar_voucher', jsonb_build_object('motivo', v_motivo, 'cargo_id', v.cargo_id, 'liberado_centavos', v_liberado), p_actor);
  return jsonb_build_object('estado', 'cancelado', 'liberado_centavos', v_liberado, 'repetido', false);
end;
$$;

create function public.admin_cancelar_voucher(p_voucher uuid, p_motivo text, p_clave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return privado.cancelar_voucher(p_voucher, p_motivo, privado.exigir_area((select area_id from public.vouchers where id = p_voucher)), p_clave);
end;
$$;

create function public.familia_cancelar_voucher(p_voucher uuid, p_motivo text, p_clave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if privado.acceso_voucher(p_voucher, (select auth.uid())) is distinct from 'familia' then
    raise exception 'Ese voucher no es de tu cuenta.' using errcode = '42501';
  end if;
  perform 1 from public.familias where id = (select familia_id from public.vouchers where id = p_voucher) for no key update;
  if (select estado from public.vouchers where id = p_voucher for update) not in ('solicitado', 'en_revision', 'cotizado', 'cancelado') then
    raise exception 'El trabajo ya está aprobado. Habla con el taller para cancelarlo.' using errcode = 'P0001';
  end if;
  return privado.cancelar_voucher(p_voucher, p_motivo, (select auth.uid()), p_clave);
end;
$$;

create function public.admin_entregar_voucher(p_voucher uuid, p_version integer, p_recibe text, p_motivo_adeudo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_area((select area_id from public.vouchers where id = p_voucher));
  v public.vouchers := privado.voucher_para_cambio(p_voucher, p_version);
  v_recibe text := privado.texto_requerido(p_recibe, 'quién recibe la bicicleta', 120);
  v_motivo text := privado.texto_opcional(p_motivo_adeudo, 'el motivo', 300);
  v_debe integer;
begin
  if v.estado <> 'listo' then
    raise exception 'Marca el trabajo como listo antes de entregarlo.' using errcode = 'P0001';
  end if;
  select c.importe_centavos - privado.aplicado_a_cargo(c.id) into v_debe from public.cargos c where c.id = v.cargo_id;
  if v_debe > 0 and v_motivo is null then
    raise exception 'Falta por pagar %. Para entregar con adeudo, escribe quién lo autoriza y por qué.', privado.mxn(v_debe) using errcode = 'P0001';
  end if;
  update public.vouchers set estado = 'entregado', entregado_en = now(), entregado_por = v_actor, entregado_a = v_recibe, version = version + 1, actualizado_en = now() where id = p_voucher;
  update public.solicitudes_servicio set estado = 'atendida' where voucher_id = p_voucher;
  perform privado.evento_voucher(p_voucher, 'estado', v.estado, 'entregado', 'Recibió ' || v_recibe, true, v_actor);
  if v_debe > 0 then
    perform privado.evento_voucher(p_voucher, 'nota_interna', null, null, 'Entregado con ' || privado.mxn(v_debe) || ' por pagar: ' || v_motivo, false, v_actor);
  end if;
  perform privado.registrar('voucher', p_voucher, v.alumno_id, 'entregar_voucher', jsonb_build_object('recibe', v_recibe, 'adeudo_centavos', v_debe, 'motivo', v_motivo), v_actor);
end;
$$;

create function public.servicio_registrar_foto_voucher(p_usuario uuid, p_voucher uuid, p_ruta text, p_momento text, p_ancho integer, p_alto integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_acceso text := privado.acceso_voucher(p_voucher, p_usuario);
  v_estado text;
  v_id uuid;
begin
  select estado into v_estado from public.vouchers where id = p_voucher for update;
  if v_acceso is null or (v_acceso = 'familia' and (p_momento <> 'solicitud' or v_estado not in ('solicitado', 'en_revision'))) then
    raise exception 'No puedes agregar fotos a este voucher.' using errcode = '42501';
  end if;
  if v_estado = 'cancelado' then
    raise exception 'El voucher está cancelado.' using errcode = 'P0001';
  end if;
  if split_part(p_ruta, '/', 1) <> p_voucher::text or not exists (select 1 from storage.objects where bucket_id = 'taller' and name = p_ruta) then
    raise exception 'No encontramos la foto subida. Vuelve a intentarlo.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.voucher_fotos where voucher_id = p_voucher) >= 30 then
    raise exception 'Un voucher admite hasta 30 fotos.' using errcode = 'P0001';
  end if;
  insert into public.voucher_fotos (voucher_id, ruta, momento, ancho, alto, subida_por) values (p_voucher, p_ruta, p_momento, p_ancho, p_alto, p_usuario) returning id into v_id;
  update public.vouchers set actualizado_en = now() where id = p_voucher;
  return v_id;
end;
$$;

create function public.voucher_ruta_foto(p_foto uuid) returns text language sql stable security definer set search_path = '' as $$
  select f.ruta from public.voucher_fotos f where f.id = p_foto and privado.acceso_voucher(f.voucher_id, (select auth.uid())) is not null
$$;

create function privado.resumen_voucher(v public.vouchers) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', v.id, 'numero', v.numero, 'tipo', v.tipo, 'titulo', v.titulo, 'estado', v.estado, 'version', v.version, 'creado_en', v.creado_en, 'actualizado_en', v.actualizado_en,
    'fecha_deseada', v.fecha_deseada, 'prometido_para', v.prometido_para, 'entregado_en', v.entregado_en, 'familia_id', v.familia_id,
    'cliente', (select nombre from public.familias where id = v.familia_id), 'alumno', (select nombres || ' ' || apellidos from public.alumnos where id = v.alumno_id),
    'mecanico_id', v.mecanico_id, 'mecanico', (select nombre from public.mecanicos where id = v.mecanico_id),
    'bicicleta', (select jsonb_build_object('id', b.id, 'marca', b.marca, 'modelo', b.modelo, 'tipo', b.tipo, 'anio', b.anio, 'talla', b.talla, 'rodada', b.rodada, 'color', b.color, 'serie', b.serie, 'notas', b.notas) from public.bicicletas b where b.id = v.bicicleta_id),
    'foto_id', (select f.id from public.voucher_fotos f where f.voucher_id = v.id order by f.creado_en, f.id limit 1),
    'por_aprobar', exists (select 1 from public.voucher_presupuestos p where p.voucher_id = v.id and p.estado = 'enviado'))
$$;

create function privado.dinero_voucher(v public.vouchers) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('cargo_id', v.cargo_id, 'total_centavos', coalesce(c.importe_centavos, (select p.total_centavos from public.voucher_presupuestos p where p.voucher_id = v.id and p.estado = 'enviado')),
    'pagado_centavos', coalesce(privado.aplicado_a_cargo(c.id), 0), 'pendiente_centavos', coalesce(c.importe_centavos - privado.aplicado_a_cargo(c.id), 0), 'vence_el', c.vence_el,
    'en_revision', exists (select 1 from public.propuesta_lineas l join public.propuestas_pago pr on pr.id = l.propuesta_id join public.pagos g on g.id = pr.pago_id where l.cargo_id = c.id and g.estado = 'en_revision'))
  from (select 1) x left join public.cargos c on c.id = v.cargo_id
$$;

create function public.vouchers_visibles(p_grupo text default 'activos', p_texto text default null, p_mecanico uuid default null, p_familia uuid default null, p_limite integer default 50, p_desplazamiento integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_usuario uuid := (select auth.uid());
  v_admin boolean := privado.administra_modulo('taller');
  v_mecanico uuid := privado.mecanico_del_usuario();
  v_estados text[] := case p_grupo when 'activos' then array['solicitado', 'en_revision', 'cotizado', 'aprobado', 'en_proceso', 'listo'] when 'sin_abrir' then array['solicitado']
    when 'revision' then array['en_revision', 'cotizado'] when 'trabajo' then array['aprobado', 'en_proceso'] when 'listos' then array['listo'] when 'historial' then array['entregado', 'cancelado'] end;
  v_palabras text[] := privado.palabras_busqueda(p_texto);
begin
  if v_usuario is null then
    raise exception 'Inicia sesión para continuar.' using errcode = '42501';
  end if;
  return (
    with base as (
      select v.* from public.vouchers v
      where ((v_admin and v.area_id in (select privado.areas_visibles())) or (v_mecanico is not null and v.mecanico_id = v_mecanico) or v.familia_id in (select privado.familias_vigentes_del_usuario()))
        and (p_mecanico is null or v.mecanico_id = p_mecanico) and (p_familia is null or v.familia_id = p_familia)
        and (cardinality(v_palabras) = 0 or privado.coincide(privado.texto_busqueda(concat_ws(' ', v.numero, v.titulo, (select nombre from public.familias where id = v.familia_id),
          (select marca || ' ' || modelo from public.bicicletas where id = v.bicicleta_id))), v_palabras))
    ), filtrados as (select * from base where v_estados is null or estado = any (v_estados)),
    pagina as (select f.*, row_number() over (order by case when f.estado in ('entregado', 'cancelado') then 1 else 0 end, f.prometido_para nulls last, f.numero desc) n from filtrados f)
    select jsonb_build_object('total', (select count(*) from filtrados), 'por_estado', (select coalesce(jsonb_object_agg(estado, n), '{}') from (select estado, count(*) n from base group by estado) e),
      'filas', coalesce((select jsonb_agg(privado.resumen_voucher(v) || case when v_mecanico is not null and not v_admin then '{}'::jsonb else privado.dinero_voucher(v) end order by p.n)
        from pagina p join public.vouchers v on v.id = p.id where p.n > greatest(coalesce(p_desplazamiento, 0), 0) and p.n <= greatest(coalesce(p_desplazamiento, 0), 0) + least(greatest(coalesce(p_limite, 50), 1), 100)), '[]')));
end;
$$;

create function public.voucher_detalle(p_voucher uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_acceso text := privado.acceso_voucher(p_voucher, (select auth.uid()));
  v public.vouchers;
begin
  if v_acceso is null then
    return null;
  end if;
  select * into v from public.vouchers where id = p_voucher;
  return privado.resumen_voucher(v) || jsonb_build_object('acceso', v_acceso, 'descripcion', v.descripcion, 'motivo_cancelacion', v.motivo_cancelacion, 'entregado_a', v.entregado_a,
    'puede_cotizar', v_acceso = 'admin' or (v_acceso = 'mecanico' and (select m.puede_cotizar from public.mecanicos m where m.id = v.mecanico_id)),
    -- El mecánico ve el presupuesto de su trabajo, no la cuenta del cliente.
    'dinero', case when v_acceso <> 'mecanico' then privado.dinero_voucher(v) end,
    'presupuestos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'numero', p.numero, 'estado', p.estado, 'diagnostico', p.diagnostico, 'nota', p.nota, 'total_centavos', p.total_centavos,
        'creado_en', p.creado_en, 'enviado_en', p.enviado_en, 'respondido_en', p.respondido_en, 'motivo_respuesta', p.motivo_respuesta,
        'lineas', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'tipo', l.tipo, 'descripcion', l.descripcion, 'variante_id', l.variante_id, 'cantidad', l.cantidad, 'precio_centavos', l.precio_centavos, 'subtotal_centavos', l.subtotal_centavos) order by l.orden), '[]')
          from public.voucher_presupuesto_lineas l where l.presupuesto_id = p.id)) order by p.numero desc), '[]')
      from public.voucher_presupuestos p where p.voucher_id = p_voucher and (v_acceso <> 'familia' or p.enviado_en is not null)),
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'tipo', e.tipo, 'estado_de', e.estado_de, 'estado_a', e.estado_a, 'mensaje', e.mensaje, 'visible_cliente', e.visible_cliente, 'autor', e.autor_nombre, 'rol', e.autor_rol, 'creado_en', e.creado_en) order by e.id desc), '[]')
      from public.voucher_eventos e where e.voucher_id = p_voucher and (v_acceso <> 'familia' or e.visible_cliente)),
    'fotos', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'momento', f.momento, 'ancho', f.ancho, 'alto', f.alto, 'creado_en', f.creado_en) order by f.creado_en, f.id), '[]') from public.voucher_fotos f where f.voucher_id = p_voucher));
end;
$$;

create function public.taller_refacciones(p_texto text) returns table (variante_id uuid, nombre text, sku text, precio_centavos integer, disponible integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (privado.administra_modulo('taller') or privado.mecanico_del_usuario() is not null) then
    raise exception 'Solo el taller consulta refacciones.' using errcode = '42501';
  end if;
  return query select v.id, p.nombre || case when v.nombre in ('Única', 'Unica') then '' else ' · ' || v.nombre end, v.sku, v.precio_centavos, v.existencias - privado.reservado(v.id)
  from public.variantes v join public.productos p on p.id = v.producto_id
  where v.archivado_en is null and p.archivado_en is null and privado.coincide(privado.texto_busqueda(concat_ws(' ', p.nombre, p.marca, v.nombre, v.sku)), privado.palabras_busqueda(p_texto))
  order by p.nombre, v.nombre limit 30;
end;
$$;
