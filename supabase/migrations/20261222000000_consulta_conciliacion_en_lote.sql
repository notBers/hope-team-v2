-- Busca los pares del informe en una consulta por criterio. Las reglas de
-- registro y validación de un pago siguen usando coincidencias_pago.
create or replace function public.admin_posibles_duplicados()
returns table (pago_id uuid, coincide_con uuid, motivo text, confirmado boolean, familia_id uuid, familia text,
  medio text, importe_centavos integer, fecha_pago date, referencia text, estado text, recibo_numero integer,
  otro_fecha_pago date, otro_referencia text, otro_estado text, otro_recibo_numero integer)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  perform privado.exigir_administrador();
  return query
  with vigentes as materialized (
    select p.*, coalesce(p.importe_centavos, p.importe_declarado_centavos) as importe
    from public.pagos p
    where p.estado in ('en_revision', 'validado')
  ),
  candidatos as (
    select p.id as posterior, o.id as anterior, 1 as prioridad, 'archivo'::text as criterio
    from vigentes p
    join vigentes o on o.familia_id = p.familia_id and o.huella_archivo = p.huella_archivo
    where (o.registrado_en, o.id) < (p.registrado_en, p.id)
    union all
    select p.id, o.id, 2, 'referencia'
    from vigentes p
    join vigentes o on o.familia_id = p.familia_id and o.medio = p.medio and o.importe = p.importe
      and o.referencia_normalizada = p.referencia_normalizada
    where (o.registrado_en, o.id) < (p.registrado_en, p.id)
    union all
    select p.id, o.id, 3, 'fecha_importe'
    from vigentes p
    join vigentes o on o.familia_id = p.familia_id and o.medio = p.medio and o.importe = p.importe
      and o.fecha_pago = p.fecha_pago
    where p.medio = 'transferencia'
      and (p.referencia_normalizada is null or o.referencia_normalizada is null)
      and (o.registrado_en, o.id) < (p.registrado_en, p.id)
  ),
  pares as (
    select distinct on (c.posterior, c.anterior) c.posterior, c.anterior, c.criterio
    from candidatos c
    order by c.posterior, c.anterior, c.prioridad
  )
  select p.id, o.id, par.criterio,
    exists (select 1 from public.pagos_confirmaciones k
      where (k.pago_id = p.id and o.id = any (k.coincide_con)) or (k.pago_id = o.id and p.id = any (k.coincide_con))),
    p.familia_id, f.nombre, p.medio, p.importe, p.fecha_pago, p.referencia,
    p.estado, p.recibo_numero, o.fecha_pago, o.referencia, o.estado, o.recibo_numero
  from pares par
  join vigentes p on p.id = par.posterior
  join vigentes o on o.id = par.anterior
  join public.familias f on f.id = p.familia_id
  order by f.nombre, p.familia_id, p.registrado_en desc, p.id;
end;
$$;
