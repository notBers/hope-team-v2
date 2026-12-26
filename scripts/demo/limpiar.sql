-- Quita TODOS los datos de operación y las cuentas @hope.test. Conserva áreas, catálogos y configuración.
-- Úsalo antes de la entrega comercial y antes de repoblar la demostración. No tiene vuelta atrás.
do $$
declare
  v_tablas text;
begin
  if exists (select 1 from auth.users where email not like '%@hope.test' and email not like '%@sistema.invalid') then
    raise exception 'Hay cuentas reales en esta base: no se borra nada.';
  end if;
  select string_agg(format('%I.%I', schemaname, tablename), ', ') into v_tablas from pg_tables
  where schemaname = 'public' and tablename not in ('areas_financieras', 'modulos_area', 'tipos_documento', 'categorias_producto', 'reglas_cobro', 'cola_envios',
    'tienda_configuracion', 'taller_configuracion', 'programador_emision', 'wa_configuracion', 'wa_plantillas');
  execute 'truncate ' || v_tablas || ' restart identity cascade';
  update privado.contadores set valor = case clave when 'voucher' then 1000 else 0 end;
  update public.programador_emision set pausado = true, ultima_ejecucion_en = null, ultima_fecha_referencia = null, actualizado_por = null;
  delete from auth.identities where user_id in (select id from auth.users where email like '%@hope.test');
  delete from auth.users where email like '%@hope.test';
  insert into public.categorias (nombre, orden, descripcion) values ('Selección A', 10, null), ('Selección B', 20, null), ('Selección C', 30, null);
end $$;
