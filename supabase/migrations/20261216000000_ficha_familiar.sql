-- T018: resumen de la ficha del alumno en el portal familiar.
-- La familia no lee grupos, matrículas ni planes directamente. Esta proyección
-- devuelve solo el grupo actual y los nombres de los planes vigentes o
-- programados de un alumno con vínculo vigente. Sin importes, acuerdos ni
-- nombres de terceros. Un alumno ajeno, archivado, con vínculo revocado o
-- futuro, o inexistente devuelve cero filas.
create function public.familia_ficha_alumno(p_alumno uuid)
returns table (grupo text, planes text[])
language sql stable security definer
set search_path = ''
as $$
  select
    (select g.nombre
      from public.matriculas m
      join public.asignaciones_grupo ag on ag.matricula_id = m.id and ag.principal
        and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
      join public.grupos g on g.id = ag.grupo_id
      where m.alumno_id = a.id and m.fecha_baja is null
      order by ag.vigente_desde desc
      limit 1),
    coalesce((select array_agg(p.nombre order by p.tipo, p.nombre, mp.vigente_desde)
      from public.matriculas m
      join public.matricula_planes mp on mp.matricula_id = m.id
      join public.planes p on p.id = mp.plan_id
      where m.alumno_id = a.id and m.fecha_baja is null
        and mp.anulado_en is null
        and (mp.vigente_hasta is null or mp.vigente_hasta >= privado.hoy())), '{}')
  from public.alumnos a
  where a.id = p_alumno
    and a.id in (select privado.alumnos_vigentes_del_usuario((select auth.uid())))
$$;

revoke all on function public.familia_ficha_alumno(uuid) from public, anon;
grant execute on function public.familia_ficha_alumno(uuid) to authenticated;
