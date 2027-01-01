-- Cola de correos: permisos, a quién se invita o recuerda, topes, enlaces y solicitudes públicas. Datos ficticios; todo se deshace.
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', case p
    when 'equipo' then 'd0000000-0000-4000-8000-000000000001'
    when 'comercial' then 'd0000000-0000-4000-8000-000000000002'
    when 'general' then 'd0000000-0000-4000-8000-000000000003'
    when 'familia' then 'a0000000-0000-4000-8000-000000000001' end)::text, true);
  select null::void;
$$;
create temp table t (k text primary key, v text);
grant select, insert, update, delete on t to authenticated, anon, service_role;
create function pg_temp.v(p text) returns text language sql stable as $$ select v from t where k = p $$;
create function pg_temp.clave(n integer) returns uuid language sql immutable as $$ select ('c0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Toma uno como lo haría el servidor y guarda su enlace.
create function pg_temp.tomar(p_k text, p_dia integer default 100) returns text language plpgsql as $$
declare r record; begin
  select * into r from public.servicio_tomar_correo('prueba', p_dia);
  if r.id is null then return null; end if;
  insert into t values (p_k, r.id), (p_k || ':enlace', r.token) on conflict (k) do update set v = excluded.v;
  return r.tipo || ' ' || r.destino;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;
-- Parte de cero: solo cuentan las cuentas que crea esta prueba.
update public.invitaciones set cancelada_en = now() where usada_en is null and cancelada_en is null;
update public.familias set correo = null;

-- ─── Permisos ──────────────────────────────────────────────────────────────
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta ' || f)
  from unnest(array['anon', 'authenticated']) r, unnest(array['public.servicio_solicitar_correo(text,text)', 'public.servicio_tomar_correo(text,integer,integer)', 'public.servicio_confirmar_correo(uuid,text,text)']) f;
select ok(not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f)
  from unnest(array['public.admin_invitar_todos(uuid,boolean)', 'public.admin_correos()', 'public.admin_enviar_invitacion(uuid,uuid,text)', 'public.admin_enviar_contrasena(uuid,uuid)', 'public.admin_reintentar_correo(uuid)', 'public.enviar_invitacion_personal(uuid,text,jsonb)', 'public.general_enviar_prueba(uuid)']) f;
set local role authenticated;
select pg_temp.como('familia');
select throws_ok($$select * from public.correos$$, '42501', null, 'nadie lee la tabla');
select throws_ok($$select public.admin_correos()$$, '42501', null, 'una familia no ve el historial');
select throws_ok($$select public.admin_invitar_todos(pg_temp.clave(1), false)$$, '42501', null, 'ni invita a todos');
select throws_ok($$select public.admin_enviar_contrasena(pg_temp.clave(1), 'b0000000-0000-4000-8000-000000000001')$$, '42501', null, 'ni manda enlaces de contraseña');
select pg_temp.como('comercial');
select throws_ok($$select public.admin_enviar_contrasena(pg_temp.clave(1), 'd0000000-0000-4000-8000-000000000001')$$, '42501', null, 'un área no toca el acceso de otro administrador');
select throws_ok($$select public.general_enviar_prueba(pg_temp.clave(1))$$, '42501', null, 'la prueba de envío es de la general');
select throws_ok($$select public.enviar_invitacion_personal(pg_temp.clave(1), 'nuevo@personal.test', '{"rol":"administrador","nombre":"Nuevo"}')$$, '42501', null, 'un área no invita administradores');

-- ─── Invitar a todos ───────────────────────────────────────────────────────
insert into t values ('uno', public.admin_crear_familia(gen_random_uuid(), 'Cuenta Uno')::text), ('dos', public.admin_crear_familia(gen_random_uuid(), 'Cuenta Dos')::text),
  ('tres', public.admin_crear_familia(gen_random_uuid(), 'Cuenta Tres sin correo')::text), ('enlace', public.admin_crear_familia(gen_random_uuid(), 'Cuenta Antes con enlace')::text);
select public.admin_guardar_contacto_cuenta(pg_temp.v(k)::uuid, k || '@correo.test', null, true) from t where k in ('uno', 'dos', 'enlace');
select is((select token is not null from public.admin_invitar_representante(pg_temp.v('enlace')::uuid, 'enlace@correo.test')), true, 'a una ya se le dio un enlace');
select is((public.admin_correos() -> 'por_invitar')::integer, 2, 'quedan dos por invitar: con correo y sin enlace');
select is((public.admin_correos() -> 'esperando')::integer, 1, 'y una en espera');
select is(public.admin_invitar_todos(pg_temp.clave(2), false), 2, 'invita a las dos');
select is(public.admin_invitar_todos(pg_temp.clave(2), false), 2, 'repetir la misma petición devuelve lo mismo');
select is(public.admin_invitar_todos(pg_temp.clave(3), false), 0, 'y otra petición no encola nada más');
select is((public.admin_correos() -> 'en_camino')::integer, 2, 'siguen siendo dos correos');
select is(public.admin_enviar_invitacion(pg_temp.clave(4), pg_temp.v('uno')::uuid, ' UNO@correo.test ')::text,
  (select x ->> 'id' from jsonb_array_elements(public.admin_correos() -> 'filas') x where x ->> 'destino' = 'uno@correo.test'), 'invitar a uno que va en camino no lo duplica');
select throws_ok($$select public.admin_enviar_invitacion(pg_temp.clave(5), pg_temp.v('uno')::uuid, 'd1@x')$$, 'P0001', null, 'pide un correo completo');

-- ─── Entrega ───────────────────────────────────────────────────────────────
set local role service_role;
select is(pg_temp.tomar('a', 0), null, 'sin cupo no sale nada');
select is(pg_temp.tomar('a'), 'invitacion dos@correo.test', 'toma el primero');
select is(pg_temp.tomar('b'), 'invitacion uno@correo.test', 'y el siguiente');
select is(pg_temp.tomar('c'), null, 'cada correo se toma una vez');
select lives_ok($$select public.servicio_confirmar_correo(pg_temp.v('a')::uuid, 'enviado')$$, 'confirma el envío');
select throws_ok($$select public.servicio_confirmar_correo(pg_temp.v('a')::uuid, 'enviado')$$, 'P0001', null, 'una sola vez');
select lives_ok($$select public.servicio_confirmar_correo(pg_temp.v('b')::uuid, 'fallido', 'Esa dirección no existe.')$$, 'registra el fallo');
set local role anon;
select is((select estado from public.consultar_invitacion(pg_temp.v('a:enlace'))), 'vigente', 'el enlace enviado sirve');
select is((select estado from public.consultar_invitacion(pg_temp.v('b:enlace'))), 'cancelada', 'el del correo que falló no');
set local role authenticated;
select pg_temp.como('comercial');
select is((select x ->> 'motivo' from jsonb_array_elements(public.admin_correos() -> 'filas') x where x ->> 'destino' = 'uno@correo.test'), 'Esa dirección no existe.', 'el motivo queda a la vista');
select is(public.admin_reintentar_correo(pg_temp.v('b')::uuid), 1, 'se reintenta');
select throws_ok($$select public.admin_reintentar_correo(pg_temp.v('a')::uuid)$$, 'P0001', null, 'uno enviado no se reintenta');
set local role service_role;
select is(pg_temp.tomar('b'), 'invitacion uno@correo.test', 'vuelve a salir');
select public.servicio_confirmar_correo(pg_temp.v('b')::uuid, 'pausar', 'Gmail no acepta la clave.');
select is(pg_temp.tomar('b'), null, 'en pausa espera su turno');
set local role authenticated;
select is(public.admin_reintentar_correo(null), 1, 'y se puede adelantar');
set local role service_role;
select is(pg_temp.tomar('b'), 'invitacion uno@correo.test', 'sale al adelantarlo');
select public.servicio_confirmar_correo(pg_temp.v('b')::uuid, 'enviado');

-- ─── Recordar ──────────────────────────────────────────────────────────────
set local role authenticated;
select is(public.admin_invitar_todos(pg_temp.clave(6), true), 0, 'antes de 48 horas no se recuerda a nadie');
reset role;
update public.invitaciones set creado_en = creado_en - interval '49 hours' where email in ('uno@correo.test', 'enlace@correo.test');
update public.correos set enviado_en = enviado_en - interval '49 hours', creado_en = creado_en - interval '49 hours' where destino = 'uno@correo.test';
set local role authenticated;
select is(public.admin_invitar_todos(pg_temp.clave(7), true), 2, 'después sí, también a quien recibió el enlace a mano');
set local role service_role;
select is(pg_temp.tomar('r1'), 'recordatorio enlace@correo.test', 'sale el recordatorio');
select public.servicio_confirmar_correo(pg_temp.v('r1')::uuid, 'enviado');
set local role anon;
select lives_ok($$select public.aceptar_invitacion(pg_temp.v('b:enlace'), 'sendero-largo-1')$$, 'mientras tanto una familia entra con el primer enlace');
set local role service_role;
select is(pg_temp.tomar('r2'), null, 'y su recordatorio ya no sale');

-- ─── Solicitudes públicas ──────────────────────────────────────────────────
select public.servicio_solicitar_correo('nadie@correo.test', 'casa');
select is(pg_temp.tomar('p'), null, 'un correo desconocido no recibe nada');
select public.servicio_solicitar_correo(' Uno@Correo.test ', 'casa');
select public.servicio_solicitar_correo('uno@correo.test', 'casa');
select is(pg_temp.tomar('p'), 'contrasena uno@correo.test', 'quien ya tiene cuenta recibe un enlace de contraseña');
select is(pg_temp.tomar('p2'), null, 'y pedirlo dos veces seguidas manda uno');
select public.servicio_confirmar_correo(pg_temp.v('p')::uuid, 'enviado');
set local role anon;
select is(public.usar_enlace_contrasena(pg_temp.v('p:enlace'), 'sendero-largo-2'), 'uno@correo.test', 'con él cambia su contraseña');
select throws_ok($$select public.usar_enlace_contrasena(pg_temp.v('p:enlace'), 'sendero-largo-3')$$, 'P0001', null, 'una sola vez');
reset role;
select ok(not exists (select 1 from public.correos c where to_jsonb(c)::text like '%' || pg_temp.v('p:enlace') || '%' or to_jsonb(c)::text like '%' || pg_temp.v('a:enlace') || '%'), 'la cola no guarda ningún enlace');
update public.familias set correo = 'tres@correo.test' where id = pg_temp.v('tres')::uuid;
update privado.solicitudes_correo set creado_en = creado_en - interval '2 minutes';
set local role service_role;
select public.servicio_solicitar_correo('tres@correo.test', 'casa');
select is(pg_temp.tomar('p3'), 'invitacion tres@correo.test', 'primera vez: la cuenta con ese correo recibe su alta');

-- ─── Personal y prueba ─────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.como('general');
select lives_ok($$select public.enviar_invitacion_personal(pg_temp.clave(9), 'admin.nueva@correo.test', '{"rol":"administrador","nombre":"Administración Nueva","areas":[]}')$$, 'la general invita al personal');
select is((select count(*)::integer from jsonb_array_elements(public.admin_correos() -> 'filas') x where x ->> 'destino' = 'admin.nueva@correo.test'), 1, 'y lo ve en el historial');
select pg_temp.como('comercial');
select is((select count(*)::integer from jsonb_array_elements(public.admin_correos() -> 'filas') x where x ->> 'destino' = 'admin.nueva@correo.test'), 0, 'un área no');
select pg_temp.como('general');
select lives_ok($$select public.general_enviar_prueba(pg_temp.clave(8))$$, 'la general prueba el envío');

select * from finish();
rollback;
