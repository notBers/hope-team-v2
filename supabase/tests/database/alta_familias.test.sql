begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

set local role anon;
select throws_ok($$select public.admin_crear_familia(gen_random_uuid(), 'Familia de prueba')$$, '42501', null, 'anon no crea familias');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.admin_crear_familia(gen_random_uuid(), 'Familia de prueba')$$, '42501', null, 'un representante no crea familias');
select throws_ok($$select public.admin_corregir_familia('a0000000-0000-4000-8000-0000000000f1', 'Otro nombre')$$, '42501', null, 'un representante no cambia el nombre de su familia');

select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.admin_crear_familia('95500000-0000-4000-8000-000000000001', ' Familia   Ficticia ')$$, 'administración crea la familia');
select lives_ok($$select public.admin_crear_familia('95500000-0000-4000-8000-000000000001', 'Familia Ficticia')$$, 'el reintento idéntico funciona');
select throws_ok($$select public.admin_crear_familia('95500000-0000-4000-8000-000000000001', 'Familia distinta')$$, 'P0001', null, 'el reintento con otro nombre se rechaza');
select lives_ok($$select public.admin_corregir_familia('95500000-0000-4000-8000-000000000001', 'Familia Ficticia Norte')$$, 'administración corrige el nombre');
reset role;

select results_eq(
  $$select nombre, (select count(*) from public.familia_miembros where familia_id = f.id)
    from public.familias f where id = '95500000-0000-4000-8000-000000000001'$$,
  $$values ('Familia Ficticia Norte'::text, 0::bigint)$$,
  'se conserva la familia sin conceder acceso'
);
select results_eq(
  $$select accion from public.registro_cambios where entidad_id = '95500000-0000-4000-8000-000000000001' order by accion$$,
  $$values ('corregir_familia'::text), ('crear_familia'::text)$$,
  'queda un registro por cada cambio'
);
select * from finish();
rollback;
