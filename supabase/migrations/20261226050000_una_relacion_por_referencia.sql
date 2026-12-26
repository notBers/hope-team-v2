-- Cada referencia entre tablas con área queda con una sola clave foránea: la compuesta (id, area_id).
-- La simple era redundante y volvía ambiguas las lecturas anidadas de la API.
do $$
declare
  r record;
begin
  for r in
    select s.conrelid::regclass as tabla, s.conname
    from pg_constraint s join pg_constraint c on c.conrelid = s.conrelid and c.confrelid = s.confrelid and c.contype = 'f' and cardinality(c.conkey) = 2 and c.conkey[1] = s.conkey[1]
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[2] and a.attname = 'area_id' and a.attnotnull
    where s.contype = 'f' and cardinality(s.conkey) = 1 and s.connamespace = 'public'::regnamespace
  loop
    execute format('alter table %s drop constraint %I', r.tabla, r.conname);
  end loop;
end $$;
