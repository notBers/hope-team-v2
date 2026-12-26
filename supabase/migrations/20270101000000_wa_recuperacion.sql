-- Un mensaje registrado aún puede estar pendiente. El resultado de las
-- acciones no repetibles se conserva junto al wamid, incluso si cae el proceso.
alter table public.wa_entradas add column efecto text;

create function public.servicio_wa_efecto(p_wamid text, p_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  e public.wa_entradas;
  r text;
begin
  select * into strict e from public.wa_entradas where wamid = p_wamid for update;
  if e.efecto is not null then return e.efecto; end if;
  if e.procesado_en is not null then raise exception 'Entrada finalizada'; end if;
  if p_hash is null then
    r := public.servicio_wa_baja_telefono(e.telefono)::text;
  else
    r := public.servicio_wa_verificar_codigo(e.telefono, p_hash, now());
  end if;
  update public.wa_entradas set efecto = r where id = e.id;
  return r;
end;
$$;

-- Sesión, respuestas y marca de fin se confirman juntas. Si dos procesos
-- calcularon la misma respuesta, solo el primero puede escribir.
create function public.servicio_wa_completar(p_wamid text, p_resultado text, p_contacto uuid, p_familia uuid,
  p_mensajes jsonb, p_sesion jsonb, p_expira timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  e public.wa_entradas;
  m jsonb;
  i integer := 0;
begin
  select * into strict e from public.wa_entradas where wamid = p_wamid for update;
  if e.procesado_en is not null then return false; end if;
  if p_sesion is not null then
    perform public.servicio_wa_bot_guardar_sesion(e.telefono, p_sesion, p_expira);
  end if;
  for m in select value from jsonb_array_elements(p_mensajes) loop
    perform public.servicio_wa_respuesta('whatsapp:consultas:entrada-' || e.wamid || ':' || e.telefono || ':' || i,
      e.telefono, p_contacto, p_familia, m, now());
    i := i + 1;
  end loop;
  perform public.servicio_wa_entrada_procesada(e.wamid, p_resultado);
  return true;
end;
$$;

revoke all on function public.servicio_wa_efecto(text,text), public.servicio_wa_completar(text,text,uuid,uuid,jsonb,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.servicio_wa_efecto(text,text), public.servicio_wa_completar(text,text,uuid,uuid,jsonb,jsonb,timestamptz) to service_role;
