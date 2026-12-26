-- T027 (PR C): pestaña Cobros en Pagos y cuenta familiar operable.
--
-- Solo lectura. Una fila por cargo: un cargo de un alumno con dos familias se
-- cuenta una vez en la vista global, y aparece al buscar cualquiera de ellas.
-- El pendiente es el importe menos la suma vigente de sus aplicaciones (las
-- correcciones son aplicaciones negativas). Vencido: vence antes de hoy en
-- Quito. Los totales salen del mismo conjunto filtrado que la página.

create function public.admin_cobros(
  p_texto text default null,
  p_familia uuid default null,
  p_vencidos boolean default false,
  p_parciales boolean default false,
  p_origen text default null,
  p_saldados boolean default false,
  p_limite integer default 25,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
-- Con el plan genérico de PL/pgSQL (desde la sexta llamada de una sesión) los
-- filtros opcionales vuelven a agrupar por fila; el plan a medida es estable.
set plan_cache_mode = force_custom_plan
as $$
declare
  v_palabras text[] := privado.palabras_busqueda(p_texto);
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_desde integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_hoy date := privado.hoy_quito();
  v_resultado jsonb;
begin
  perform privado.exigir_administrador();
  if p_origen is not null and p_origen not in ('academia', 'tienda') then
    raise exception 'Elige un origen válido.' using errcode = 'P0001';
  end if;

  with
  -- Con una familia, solo sus cargos: los de sus alumnos vigentes y sus pedidos.
  alcance as (
    select fa.alumno_id from public.familia_alumnos fa
    where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
  ),
  candidatos as (
    select c.* from public.cargos c
    where (p_origen is null or c.origen = p_origen)
      and (p_familia is null or c.familia_id = p_familia or c.alumno_id in (select a.alumno_id from alcance a))
  ),
  aplicado as (
    select ap.cargo_id, sum(ap.importe_centavos) as aplicado
    from public.aplicaciones_pago ap where ap.cargo_id in (select k.id from candidatos k)
    group by ap.cargo_id
  ),
  base as (
    select c.id, c.origen, c.alumno_id, c.familia_id, c.pedido_id, c.plan_nombre, c.periodo_desde, c.periodo_hasta,
      c.vence_el, c.emitido_en, c.importe_centavos, c.anulado_en, coalesce(a.aplicado, 0)::integer as aplicado
    from candidatos c
    left join aplicado a on a.cargo_id = c.id
    where case when coalesce(p_saldados, false)
        then c.anulado_en is not null or c.importe_centavos <= coalesce(a.aplicado, 0)
        else c.anulado_en is null and c.importe_centavos > coalesce(a.aplicado, 0) end
  ),
  -- Familias con vínculo vigente: de academia por el alumno, de tienda por el
  -- pedido. Se agregan en un solo paso por cargo (una agrupación, sin cruzar
  -- dos resultados intermedios fila a fila).
  vinculos as (
    select b.id as cargo_id, fa.familia_id from base b
    join public.familia_alumnos fa on fa.alumno_id = b.alumno_id and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
    where b.origen = 'academia'
    union
    select b.id, b.familia_id from base b where b.origen = 'tienda' and b.familia_id is not null
  ),
  con_familias as (
    select b.id, b.origen, b.alumno_id, b.familia_id, b.pedido_id, b.plan_nombre, b.periodo_desde, b.periodo_hasta,
      b.vence_el, b.emitido_en, b.importe_centavos, b.anulado_en, b.aplicado,
      string_agg(f.nombre, ' ') as nombres,
      coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'nombre', f.nombre) order by f.nombre, f.id) filter (where f.id is not null), '[]') as familias
    from base b
    left join vinculos v on v.cargo_id = b.id
    left join public.familias f on f.id = v.familia_id
    group by b.id, b.origen, b.alumno_id, b.familia_id, b.pedido_id, b.plan_nombre, b.periodo_desde, b.periodo_hasta,
      b.vence_el, b.emitido_en, b.importe_centavos, b.anulado_en, b.aplicado
  ),
  filtrados as (
    select b.*, b.importe_centavos - b.aplicado as pendiente,
      case when al.id is null then null else al.nombres || ' ' || al.apellidos end as alumno,
      al.archivado_en is not null as alumno_archivado,
      pe.numero as pedido_numero
    from con_familias b
    left join public.alumnos al on al.id = b.alumno_id
    left join public.pedidos pe on pe.id = b.pedido_id
    where (not coalesce(p_vencidos, false) or (b.anulado_en is null and b.vence_el < v_hoy and b.importe_centavos > b.aplicado))
      and (not coalesce(p_parciales, false) or b.aplicado > 0)
      and (cardinality(v_palabras) = 0 or privado.coincide(privado.texto_busqueda(concat_ws(' ',
        al.nombres, al.apellidos, case when pe.numero is not null then privado.numero_pedido(pe.numero) end,
        b.nombres)), v_palabras))
  ),
  pagina as (
    select g.*, row_number() over (order by g.vence_el, g.emitido_en, g.id) as n
    from filtrados g
    order by n
    limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'hoy', v_hoy,
    'total', (select count(*) from filtrados),
    'pendiente_centavos', (select coalesce(sum(greatest(pendiente, 0)) filter (where anulado_en is null), 0) from filtrados),
    'vencido_centavos', (select coalesce(sum(pendiente) filter (where anulado_en is null and pendiente > 0 and vence_el < v_hoy), 0) from filtrados),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'cargo_id', g.id, 'origen', g.origen, 'concepto', g.plan_nombre,
          'periodo_desde', g.periodo_desde, 'periodo_hasta', g.periodo_hasta, 'vence_el', g.vence_el,
          'dias_vencido', case when g.anulado_en is null and g.pendiente > 0 and g.vence_el < v_hoy then v_hoy - g.vence_el else 0 end,
          'importe_centavos', g.importe_centavos, 'aplicado_centavos', g.aplicado, 'pendiente_centavos', greatest(g.pendiente, 0),
          'anulado', g.anulado_en is not null,
          'alumno_id', g.alumno_id, 'alumno', g.alumno, 'alumno_archivado', g.alumno_archivado,
          'pedido_id', g.pedido_id, 'pedido_numero', g.pedido_numero,
          'familias', g.familias,
          -- Lo que proponen comprobantes en revisión para este cargo (lectura
          -- de D037: hoy no pausa ningún recordatorio).
          'en_revision_centavos', (select coalesce(sum(l.importe_centavos), 0) from public.propuesta_lineas l
            join public.propuestas_pago pr on pr.id = l.propuesta_id join public.pagos p on p.id = pr.pago_id
            where l.cargo_id = g.id and p.estado = 'en_revision'))
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

-- Cabecera de la cuenta: lo que está en revisión, lo observado y el saldo a
-- favor. La deuda sale de admin_cobros con la misma familia, para que cabecera
-- y lista no puedan discrepar.
create function public.admin_cuenta_familia(p_familia uuid)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_familia public.familias;
begin
  perform privado.exigir_administrador();
  select * into v_familia from public.familias where id = p_familia;
  if not found then
    raise exception 'No existe esa familia.' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'familia', jsonb_build_object('id', v_familia.id, 'nombre', v_familia.nombre),
    'credito_centavos', privado.saldo_libre(p_familia),
    'en_revision_centavos', (select coalesce(sum(p.importe_declarado_centavos), 0) from public.pagos p where p.familia_id = p_familia and p.estado = 'en_revision'),
    'en_revision', (select count(*) from public.pagos p where p.familia_id = p_familia and p.estado = 'en_revision'),
    'observados', (select count(*) from public.pagos p where p.familia_id = p_familia and p.estado = 'observado'),
    'pedidos_abiertos', (select count(*) from public.pedidos pe where pe.familia_id = p_familia and pe.estado = 'confirmado'),
    'alumnos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombres || ' ' || a.apellidos,
        'compartido', exists (select 1 from public.familia_alumnos o where o.alumno_id = a.id and o.familia_id <> p_familia
          and public.vinculo_vigente(o.vigente_desde, o.revocado_en)))
        order by a.nombres, a.apellidos, a.id)
      from public.familia_alumnos fa join public.alumnos a on a.id = fa.alumno_id
      where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)), '[]'));
end;
$$;

revoke all on function public.admin_cobros(text, uuid, boolean, boolean, text, boolean, integer, integer) from public, anon;
revoke all on function public.admin_cuenta_familia(uuid) from public, anon;
grant execute on function public.admin_cobros(text, uuid, boolean, boolean, text, boolean, integer, integer) to authenticated;
grant execute on function public.admin_cuenta_familia(uuid) to authenticated;
