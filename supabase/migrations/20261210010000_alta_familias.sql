-- Las familias se dan de alta sin crear usuarios ni conceder acceso.
create function public.admin_crear_familia(p_id uuid, p_nombre text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la familia', 80);
begin
  perform privado.exigir_clave(p_id);
  insert into public.familias (id, nombre) values (p_id, v_nombre)
  on conflict (id) do nothing;
  if found then
    perform privado.registrar('familia', p_id, null, 'crear_familia', jsonb_build_object('nombre', v_nombre), v_actor);
  elsif not exists (
    select 1 from public.registro_cambios
    where entidad = 'familia' and entidad_id = p_id and accion = 'crear_familia'
      and actor = v_actor and detalle ->> 'nombre' = v_nombre
  ) then
    perform privado.clave_reutilizada();
  end if;
  return p_id;
end;
$$;

create function public.admin_corregir_familia(p_familia uuid, p_nombre text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la familia', 80);
  v_familia public.familias;
begin
  select * into v_familia from public.familias where id = p_familia for update;
  if not found or v_familia.archivado_en is not null then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  if v_familia.nombre = v_nombre then
    return;
  end if;
  update public.familias set nombre = v_nombre where id = p_familia;
  perform privado.registrar('familia', p_familia, null, 'corregir_familia',
    jsonb_build_object('nombre_anterior', v_familia.nombre, 'nombre', v_nombre), v_actor);
end;
$$;

revoke all on function public.admin_crear_familia(uuid, text), public.admin_corregir_familia(uuid, text)
from public, anon, authenticated;
grant execute on function public.admin_crear_familia(uuid, text), public.admin_corregir_familia(uuid, text)
to authenticated;
