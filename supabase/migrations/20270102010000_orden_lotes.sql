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
    -- Distintos meses comparten alumnos. Tomarlos siempre en el mismo orden.
    order by e.alumno_id, e.lote_id, e.id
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
