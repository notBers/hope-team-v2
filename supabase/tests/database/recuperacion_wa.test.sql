begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
select ok(not has_function_privilege('authenticated','public.servicio_wa_efecto(text,text)','execute'), 'familia sin efecto privilegiado');
select ok(not has_function_privilege('anon','public.servicio_wa_completar(text,text,uuid,uuid,jsonb,jsonb,timestamptz)','execute'), 'visitante sin cierre');
insert into public.wa_contactos(familia_id,user_id,telefono)
values ('b0000000-0000-4000-8000-0000000000f1','b0000000-0000-4000-8000-000000000001','+593991110013');
select ok(public.servicio_wa_entrada('wamid.rec13','+593991110013','text','BAJA',null,now()), 'registra antes de la caída');
select is(public.servicio_wa_efecto('wamid.rec13',null),'1','ejecuta la baja una vez');
select is(public.servicio_wa_efecto('wamid.rec13',null),'1','recupera el resultado');
select throws_ok($$select public.servicio_wa_completar('wamid.rec13','baja',null,null,'[{},{}]', '{}', null)$$,
  '23502',null,'fallo inducido de sesión interrumpe el cierre');
select ok(public.servicio_wa_completar('wamid.rec13','baja',null,null,'[{"tipo":"texto","texto":"Baja"}]',null,null),'reanuda el mismo wamid');
select is(public.servicio_wa_completar('wamid.rec13','baja',null,null,'[{},{}]',null,null),false,'no reabre una entrada finalizada');
select is((select count(*) from public.wa_envios where telefono='+593991110013'),1::bigint,'una sola respuesta');
select * from finish();
rollback;
