-- T027 (PR D): ningún cliente puede validar un comprobante ni registrar un pago
-- de oficina fuera del cierre único. Las rutas nuevas siguen funcionando porque
-- componen las funciones antiguas como propietario. Todo se deshace al final.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select ok(not has_function_privilege(r, 'public.admin_validar_pago(uuid, integer, text)', 'execute'), r || ' no valida fuera del cierre')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not has_function_privilege(r, 'public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text, uuid)', 'execute'), r || ' no registra fuera del cierre')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(has_function_privilege('authenticated', f, 'execute'), f || ' sigue disponible')
from unnest(array['public.admin_cerrar_comprobante(uuid, integer, integer, jsonb, uuid, date, text, text, text, text, uuid)',
  'public.admin_cobrar(uuid, text, date, text, integer, integer, jsonb, uuid, date, text, text, text, text, uuid, uuid)']) f;

-- Un administrador real tampoco puede llamarlas directamente; el cobro de
-- oficina, que las compone, registra el pago con su recibo.
insert into public.familias (id, nombre) values ('27d00000-0000-4000-8000-0000000000f1', 'Familia Cierre Único');
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select public.admin_registrar_pago('27d00000-0000-4000-8000-0000000000f1', 1000, '2024-03-01', 'efectivo', null, gen_random_uuid())$$,
  '42501', null, 'El registro antiguo se rechaza por permisos');
select isnt((public.admin_cobrar('27d00000-0000-4000-8000-0000000000f1', 'efectivo', '2024-03-01', null, 1000, 1000, '[]', null, null,
  'Se registra en caja más tarde', null, null, null, '27d00000-0000-4000-8000-000000000001') ->> 'recibo_numero'), null,
  'El cobro de oficina compone el registro y emite recibo');
reset role;

select * from finish();
rollback;
