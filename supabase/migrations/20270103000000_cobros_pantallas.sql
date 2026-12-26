-- T027, PR B: lecturas para las pantallas de cobro. Aditiva: no cambia datos
-- ni reglas de dinero.
--
-- · familia_destinos_pago: lo que una familia puede pagar hoy desde una cuenta,
--   con lo que falta de cada cargo. Solo muestra lo que sus propios
--   comprobantes en revisión proponen, nunca lo de otra familia.
-- · historial_pagos_cuenta: la familia ve también los comprobantes que la
--   administración vinculó a un pago de oficina.
-- · admin_historial_pagos: lista también los comprobantes vinculados a un pago
--   de oficina y dice cómo pidió la familia repartir cada pago.

create or replace function public.admin_historial_pagos(
  p_estado text,
  p_texto text default null,
  p_familia uuid default null,
  p_medio text default null,
  p_desde date default null,
  p_hasta date default null,
  p_limite integer default 25,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_resultado jsonb;
begin
  perform privado.exigir_administrador();
  if p_estado is null or p_estado not in ('en_revision', 'validado', 'observado', 'anulado', 'vinculado') then
    raise exception 'Elige el estado de los pagos.' using errcode = 'P0001';
  end if;
  if p_medio is not null and p_medio not in ('transferencia', 'efectivo') then
    raise exception 'Elige un medio de pago válido.' using errcode = 'P0001';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha final es anterior a la inicial.' using errcode = 'P0001';
  end if;

  with filtrados as (
    select p.*, f.nombre as familia
    from public.pagos p
    join public.familias f on f.id = p.familia_id
    where p.estado = p_estado
      and (p_familia is null or p.familia_id = p_familia)
      and (p_medio is null or p.medio = p_medio)
      and (p_desde is null or p.fecha_pago >= p_desde)
      and (p_hasta is null or p.fecha_pago <= p_hasta)
      and (cardinality(v_palabras) = 0 or privado.coincide(privado.busqueda_pago(f.nombre, p.referencia, p.recibo_numero), v_palabras))
  ),
  pagina as (
    select *, row_number() over orden as n from filtrados
    window orden as (order by
      case when p_estado = 'en_revision' then registrado_en end asc,
      case when p_estado = 'validado' then fecha_pago end desc,
      case when p_estado = 'validado' then recibo_numero end desc,
      case when p_estado = 'observado' then registrado_en end desc,
      case when p_estado = 'anulado' then anulado_en end desc,
      case when p_estado = 'vinculado' then revisado_en end desc,
      case when p_estado = 'en_revision' then id end asc,
      id desc)
    order by n
    limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'importe_centavos', (select coalesce(sum(coalesce(importe_centavos, importe_declarado_centavos)), 0) from filtrados),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'familia_id', g.familia_id, 'familia', g.familia, 'origen', g.origen, 'medio', g.medio,
          'importe_declarado_centavos', g.importe_declarado_centavos, 'importe_centavos', g.importe_centavos,
          'fecha_pago', g.fecha_pago, 'referencia', g.referencia, 'estado', g.estado, 'observacion', g.observacion,
          'nombre_original', g.nombre_original, 'registrado_en', g.registrado_en, 'revisado_en', g.revisado_en,
          'recibo_numero', g.recibo_numero, 'anulado_en', g.anulado_en, 'motivo_anulacion', g.motivo_anulacion,
          'aplicado', privado.aplicado_de_pago(g.id),
          -- T027: cómo pidió repartirlo la familia. Nulo en comprobantes anteriores
          -- a las propuestas y en pagos de oficina.
          'modo', (select pr.modo from public.propuestas_pago pr where pr.pago_id = g.id),
          'sustituye_pago_id', (select pr.sustituye_pago_id from public.propuestas_pago pr where pr.pago_id = g.id),
          'vinculado_a', g.vinculado_a,
          'vinculado_recibo', (select x.recibo_numero from public.pagos x where x.id = g.vinculado_a))
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

create function public.familia_destinos_pago(p_familia uuid)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if p_familia is null or not exists (select 1 from privado.familias_vigentes_del_usuario() f where f = p_familia) then
    raise exception 'No puedes enviar pagos para esa familia.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'familia', (select jsonb_build_object('id', f.id, 'nombre', f.nombre) from public.familias f where f.id = p_familia),
    'credito_centavos', privado.saldo_libre(p_familia),
    'en_revision_centavos', (select coalesce(sum(p.importe_declarado_centavos), 0) from public.pagos p
      where p.familia_id = p_familia and p.estado = 'en_revision'),
    'cargos', (select coalesce(jsonb_agg(jsonb_build_object(
        'cargo_id', c.id, 'origen', c.origen, 'concepto', c.plan_nombre,
        'alumno_id', c.alumno_id, 'alumno', case when a.id is null then null else a.nombres || ' ' || a.apellidos end,
        'pedido_id', c.pedido_id, 'pedido_numero', pe.numero, 'reserva_vence_en', pe.reserva_vence_en,
        'periodo_desde', c.periodo_desde, 'periodo_hasta', c.periodo_hasta, 'vence_el', c.vence_el,
        'importe_centavos', e.importe_centavos, 'pendiente_centavos', e.pendiente_centavos,
        'en_revision_propio_centavos', coalesce(r.total, 0))
        order by a.nombres nulls last, a.apellidos, c.vence_el, c.emitido_en, c.id), '[]')
      from privado.estado_destinos(p_familia, null, null) e
      join public.cargos c on c.id = e.cargo_id
      left join public.alumnos a on a.id = c.alumno_id
      left join public.pedidos pe on pe.id = c.pedido_id
      left join lateral (select sum(l.importe_centavos)::integer as total
        from public.propuesta_lineas l join public.propuestas_pago pr on pr.id = l.propuesta_id
        join public.pagos p on p.id = pr.pago_id
        where l.cargo_id = c.id and p.familia_id = p_familia and p.estado = 'en_revision') r on true
      where e.estado = 'vigente' and a.archivado_en is null));
end;
$$;

revoke all on function public.familia_destinos_pago(uuid) from public, anon;
grant execute on function public.familia_destinos_pago(uuid) to authenticated;

create or replace function public.historial_pagos_cuenta(
  p_familia uuid default null,
  p_anio integer default null,
  p_hasta date default null,
  p_hasta_id uuid default null,
  p_extra integer default 20
)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_previas integer := 0;
  v_limite integer;
  v_total integer;
  v_importe bigint;
  v_filas jsonb;
  v_anios jsonb;
begin
  perform privado.validar_cursor(p_hasta, p_hasta_id, p_extra, p_anio);

  select coalesce(jsonb_agg(distinct extract(year from p.fecha_pago)::integer order by extract(year from p.fecha_pago)::integer desc), '[]')
  into v_anios
  from public.pagos p
  where p.estado in ('validado', 'anulado', 'vinculado') and (p_familia is null or p.familia_id = p_familia);

  select count(*), coalesce(sum(p.importe_centavos) filter (where p.estado = 'validado'), 0)
  into v_total, v_importe
  from public.pagos p
  where p.estado in ('validado', 'anulado', 'vinculado')
    and (p_familia is null or p.familia_id = p_familia)
    and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1));

  if p_hasta is not null then
    select count(*) into v_previas
    from public.pagos p
    where p.estado in ('validado', 'anulado', 'vinculado')
      and (p_familia is null or p.familia_id = p_familia)
      and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1))
      and (p.fecha_pago, p.id) >= (p_hasta, p_hasta_id);
  end if;
  v_limite := least(v_previas + p_extra, 300);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id, 'familia_id', p.familia_id, 'familia', f.nombre, 'origen', p.origen, 'medio', p.medio,
      'importe_declarado_centavos', p.importe_declarado_centavos, 'importe_centavos', p.importe_centavos,
      'fecha_pago', p.fecha_pago, 'referencia', p.referencia, 'estado', p.estado, 'observacion', p.observacion,
      'nombre_original', p.nombre_original, 'registrado_en', p.registrado_en, 'revisado_en', p.revisado_en,
      'recibo_numero', p.recibo_numero, 'anulado_en', p.anulado_en, 'motivo_anulacion', p.motivo_anulacion,
      'aplicado', coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.pago_id = p.id), 0)
    ) order by p.fecha_pago desc, p.id desc), '[]')
  into v_filas
  from (
    select p.* from public.pagos p
    where p.estado in ('validado', 'anulado', 'vinculado')
      and (p_familia is null or p.familia_id = p_familia)
      and (p_anio is null or p.fecha_pago >= make_date(p_anio, 1, 1) and p.fecha_pago < make_date(p_anio + 1, 1, 1))
    order by p.fecha_pago desc, p.id desc
    limit v_limite
  ) p
  left join public.familias f on f.id = p.familia_id;

  return jsonb_build_object(
    'total', v_total, 'importe_validado_centavos', v_importe, 'anios', v_anios, 'filas', v_filas,
    'mas', v_total > v_limite, 'tope', v_limite >= 300 and v_total > 300
  );
end;
$$;

-- Lo pedido frente a lo aprobado dice también de qué hijo y de qué mes es cada
-- línea: con dos hijos en el mismo plan, el nombre del plan no basta. Los datos
-- nuevos siguen la misma regla de visibilidad que el resto de la línea.
create or replace function public.resultado_pago(p_pago uuid)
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
        'origen', case when v.visible then c.origen end,
        'alumno', case when v.visible then (select al.nombres || ' ' || al.apellidos from public.alumnos al where al.id = c.alumno_id) end,
        'periodo_desde', case when v.visible then c.periodo_desde end, 'periodo_hasta', case when v.visible then c.periodo_hasta end,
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
