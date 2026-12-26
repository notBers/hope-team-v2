-- T022, tercera entrega (D034): historial de la cola de envíos. Filtros y
-- página se aplican en la base antes de devolver filas; los recuentos por
-- estado se calculan sobre todos los envíos, no sobre la página.

create index envios_historial_idx on public.envios (creado_en desc, id desc);
create index envios_estado_historial_idx on public.envios (estado, creado_en desc, id desc);

-- Envíos por estado (o todos), tipo, texto (familia o título del aviso) e
-- intervalo de días de Quito en que entraron a la cola. Más recientes primero.
-- Devuelve total, recuentos por estado con los mismos filtros (sin el
-- estado) y los recuentos globales de la cola.
create function public.admin_historial_envios(
  p_estado text default null,
  p_tipo text default null,
  p_texto text default null,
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
  if p_estado is not null and p_estado not in ('pendiente', 'en_curso', 'enviado', 'fallido', 'omitido') then
    raise exception 'Elige un estado de envío válido.' using errcode = 'P0001';
  end if;
  if p_tipo is not null and p_tipo not in ('aviso', 'recordatorio') then
    raise exception 'Elige un tipo de envío válido.' using errcode = 'P0001';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha final es anterior a la inicial.' using errcode = 'P0001';
  end if;

  with base as (
    select e.*, f.nombre as familia, a.titulo as aviso
    from public.envios e
    join public.familias f on f.id = e.familia_id
    left join public.avisos a on a.id = e.aviso_id
    where (p_tipo is null or e.tipo = p_tipo)
      and (p_desde is null or e.creado_en >= (p_desde::timestamp at time zone 'America/Guayaquil'))
      and (p_hasta is null or e.creado_en < ((p_hasta + 1)::timestamp at time zone 'America/Guayaquil'))
      and (cardinality(v_palabras) = 0 or privado.coincide(privado.texto_busqueda(concat_ws(' ', f.nombre, a.titulo)), v_palabras))
  ),
  filtrados as (
    select * from base where p_estado is null or estado = p_estado
  ),
  pagina as (
    select *, row_number() over (order by creado_en desc, id desc) as n
    from filtrados
    order by creado_en desc, id desc
    limit v_limite offset v_desde
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'por_estado', (select coalesce(jsonb_object_agg(estado, n), '{}') from (select estado, count(*) as n from base group by estado) x),
    'cola', (select coalesce(jsonb_object_agg(estado, n), '{}') from (select estado, count(*) as n from public.envios group by estado) y),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'tipo', g.tipo, 'estado', g.estado, 'intentos', g.intentos, 'max_intentos', g.max_intentos,
          'proximo_intento', g.proximo_intento, 'ultimo_error', g.ultimo_error, 'creado_en', g.creado_en,
          'periodo', g.periodo, 'aviso_id', g.aviso_id, 'familia', g.familia, 'aviso', g.aviso,
          'historial', coalesce((
            select jsonb_agg(jsonb_build_object('numero', i.numero, 'iniciado_en', i.iniciado_en, 'terminado_en', i.terminado_en,
                'resultado', i.resultado, 'detalle', i.detalle) order by i.numero)
            from public.envio_intentos i where i.envio_id = g.id), '[]'))
        order by g.n)
      from pagina g), '[]'))
  into v_resultado;
  return v_resultado;
end;
$$;

revoke all on function public.admin_historial_envios(text, text, text, date, date, integer, integer) from public, anon;
grant execute on function public.admin_historial_envios(text, text, text, date, date, integer, integer) to authenticated;

-- ─── Avisos de la familia con «Cargar más» ─────────────────────────────────

create index avisos_publicados_idx on public.avisos (publicado_en desc, id desc) where estado = 'publicado';

-- Avisos publicados que quien consulta puede ver (RLS: la audiencia de sus
-- cuentas familiares vigentes; la administración, todos), del más reciente al
-- más antiguo. Mismo cursor que D032 con la hora de publicación: todas las
-- filas hasta la clave, inclusive, más p_extra; como máximo 300.
create function public.avisos_familiares(
  p_hasta timestamptz default null,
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
  v_sin_leer integer;
  v_filas jsonb;
begin
  if (p_hasta is null) <> (p_hasta_id is null) then
    raise exception 'El punto de la lista no es válido.' using errcode = '22023';
  end if;
  if p_extra is null or p_extra < 1 or p_extra > 100 then
    raise exception 'La cantidad de filas no es válida.' using errcode = '22023';
  end if;

  select count(*), count(*) filter (where not exists (
      select 1 from public.aviso_destinatarios d where d.aviso_id = a.id and d.visto_en is not null))
  into v_total, v_sin_leer
  from public.avisos a where a.estado = 'publicado';

  if p_hasta is not null then
    select count(*) into v_previas from public.avisos a
    where a.estado = 'publicado' and (a.publicado_en, a.id) >= (p_hasta, p_hasta_id);
  end if;
  v_limite := least(v_previas + p_extra, 300);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'titulo', x.titulo, 'cuerpo', x.cuerpo, 'publicado_en', x.publicado_en,
      'clave', to_char(x.publicado_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'visto', exists (select 1 from public.aviso_destinatarios d where d.aviso_id = x.id and d.visto_en is not null))
    order by x.publicado_en desc, x.id desc), '[]')
  into v_filas
  from (select a.id, a.titulo, a.cuerpo, a.publicado_en from public.avisos a
        where a.estado = 'publicado' order by a.publicado_en desc, a.id desc limit v_limite) x;

  return jsonb_build_object('total', v_total, 'sin_leer', v_sin_leer, 'filas', v_filas,
    'mas', v_total > jsonb_array_length(v_filas), 'tope', v_limite = 300 and v_total > 300);
end;
$$;

revoke all on function public.avisos_familiares(timestamptz, uuid, integer) from public, anon;
grant execute on function public.avisos_familiares(timestamptz, uuid, integer) to authenticated;
