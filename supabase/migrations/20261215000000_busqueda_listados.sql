-- T016: búsqueda de alumnos y familias sin distinguir mayúsculas ni tildes.
-- Las columnas derivadas se leen con la sesión y las políticas existentes:
-- no cambian quién ve cada fila, solo permiten filtrar en la base antes de paginar.

-- Quita tildes y diéresis del alfabeto latino básico, pasa a minúsculas y
-- compacta los espacios. Se traducen también las mayúsculas acentuadas antes
-- de lower() para no depender de la configuración regional de la base.
-- La aplicación normaliza el texto buscado con la misma regla (src/shared/listados.ts).
create function privado.texto_busqueda(texto text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select lower(btrim(regexp_replace(
    translate(texto,
      'ÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇÝáàâäãåéèêëíìîïóòôöõúùûüñçýÿ',
      'AAAAAAEEEEIIIIOOOOOUUUUNCYaaaaaaeeeeiiiiooooouuuuncyy'),
    '\s+', ' ', 'g')))
$$;

revoke all on function privado.texto_busqueda(text) from public, anon;
grant execute on function privado.texto_busqueda(text) to authenticated, service_role;

alter table public.alumnos
  add column busqueda text generated always as (privado.texto_busqueda(nombres || ' ' || apellidos)) stored;

alter table public.familias
  add column busqueda text generated always as (privado.texto_busqueda(nombre)) stored;

-- Orden estable de los listados paginados con desempate por id.
create index alumnos_listado_idx on public.alumnos (apellidos, nombres, id);
create index familias_listado_idx on public.familias (nombre, id);
