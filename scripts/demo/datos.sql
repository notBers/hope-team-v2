-- Datos de demostración. Todo es ficticio: personas, teléfonos, referencias, precios y productos.
-- Se crean con las mismas funciones que usa la aplicación, así que los saldos cuadran por construcción.
-- Las fechas son relativas al día en que se ejecuta. La contraseña llega en __CLAVE__ y no se guarda en el repositorio.
create schema demo;
create function demo.k(t text) returns uuid language sql immutable as $$ select md5('demo:' || t)::uuid $$;
create function demo.hoy() returns date language sql stable as $$ select privado.hoy() $$;
create function demo.mes(n integer) returns date language sql stable as $$ select (date_trunc('month', privado.hoy()) + make_interval(months => n))::date $$;
create function demo.como(p text) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', demo.k('u:' || p), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', demo.k('u:' || p)::text, true);
  return demo.k('u:' || p);
end $$;
create function demo.usuario(p text) returns uuid language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', demo.k('u:' || p), 'authenticated', 'authenticated', p || '@hope.test', extensions.crypt('__CLAVE__', extensions.gen_salt('bf', 8)), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (gen_random_uuid(), demo.k('u:' || p), demo.k('u:' || p)::text, 'email', jsonb_build_object('sub', demo.k('u:' || p)::text, 'email', p || '@hope.test', 'email_verified', true), now(), now());
  return demo.k('u:' || p);
end $$;
create function demo.archivo(p_cubo text, p_ruta text, p_mime text default 'image/jpeg', p_tamano integer default 90000) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values (p_cubo, p_ruta, jsonb_build_object('size', p_tamano, 'mimetype', p_mime)) on conflict (bucket_id, name) do nothing
$$;
create function demo.lineas(p_familia uuid, p_area uuid, p_tope integer, p_hasta date default null) returns jsonb language plpgsql as $$
declare
  c record; v_resto integer := coalesce(p_tope, 2000000000); v jsonb := '[]'; m integer;
begin
  for c in select e.*, x.periodo_desde from privado.estado_destinos(p_familia, p_area, null, null) e join public.cargos x on x.id = e.cargo_id
    where e.estado = 'vigente' and (p_hasta is null or x.periodo_desde <= p_hasta) order by x.vence_el, x.plan_nombre, x.id loop
    exit when v_resto <= 0;
    m := least(v_resto, c.pendiente_centavos);
    v := v || jsonb_build_object('cargo_id', c.cargo_id, 'importe_centavos', m, 'pendiente_centavos', c.pendiente_centavos, 'en_revision_otros_centavos', c.en_revision_otros_centavos);
    v_resto := v_resto - m;
  end loop;
  return v;
end $$;
create function demo.suma(l jsonb) returns integer language sql immutable as $$ select coalesce(sum((x ->> 'importe_centavos')::integer), 0)::integer from jsonb_array_elements(l) x $$;
create function demo.cobrar(p_clave text, p_familia uuid, p_area uuid, p_tope integer, p_fecha date, p_medio text, p_favor integer default 0, p_hasta date default null) returns jsonb language plpgsql as $$
declare
  l jsonb := demo.lineas(p_familia, p_area, p_tope, p_hasta); s integer := demo.suma(l) + p_favor;
begin
  if s = 0 then return null; end if;
  return public.admin_cobrar(p_familia, p_medio, least(p_fecha, demo.hoy()), case when p_medio = 'transferencia' then 'SPEI ' || upper(substr(md5(p_clave), 1, 8)) end, s, p_favor, l,
    demo.k('cta:' || case when p_area::text like '%1' then 'e' else 'c' end || case p_medio when 'efectivo' then 'c' else 'b' end), least(p_fecha, demo.hoy()), null, null, null, 'Pagos distintos (demostración)', demo.k('cobro:' || p_clave), p_area);
end $$;

do $demo$
declare
  e constant uuid := '0a000000-0000-4000-8000-000000000001';
  c constant uuid := '0a000000-0000-4000-8000-000000000002';
  r record; i integer; j integer; n integer; v uuid; w uuid; f uuid; a uuid; t jsonb; l jsonb; d date; x text;
  categorias uuid[]; v_mes date;
begin
  -- ---------- Personal ----------
  perform demo.usuario(u) from unnest(array['general', 'tata', 'ursu', 'ivan', 'mariana', 'beto', 'nico']) u;
  insert into public.administradores (user_id, nombre, general, vigente_desde) values
    (demo.k('u:general'), 'Renata Solís', true, now() - interval '1 year'), (demo.k('u:tata'), 'Tata', false, now() - interval '1 year'), (demo.k('u:ursu'), 'Ursu', false, now() - interval '1 year');
  insert into public.administrador_areas (user_id, area_id, nivel) values
    (demo.k('u:general'), e, 'gestion'), (demo.k('u:general'), c, 'gestion'), (demo.k('u:tata'), e, 'gestion'), (demo.k('u:ursu'), c, 'gestion');
  update public.areas_financieras set instrucciones_pago = E'Transferencia SPEI\nBanco de ejemplo · Hope Team\nCLABE 000 000 0000 0000 0001 (ficticia)\nConcepto: tu matrícula HOPE' where id = e;
  update public.areas_financieras set instrucciones_pago = E'Transferencia SPEI\nBanco de ejemplo · Tienda y taller\nCLABE 000 000 0000 0000 0002 (ficticia)\nConcepto: número de voucher o pedido' where id = c;
  insert into public.entrenadores (id, nombre, user_id) values (demo.k('en:ivan'), 'Iván Robles', demo.k('u:ivan')), (demo.k('en:mariana'), 'Mariana Lugo', demo.k('u:mariana'));
  insert into public.mecanicos (id, nombre, user_id, puede_cotizar) values (demo.k('me:beto'), 'Beto Salas', demo.k('u:beto'), true), (demo.k('me:nico'), 'Nico Ferrer', demo.k('u:nico'), false);
  delete from public.categorias;
  insert into public.categorias (id, nombre, orden, descripcion) values
    (demo.k('ca:a'), 'Selección A', 10, 'Calendario nacional y enduro'), (demo.k('ca:b'), 'Selección B', 20, 'Desarrollo competitivo'), (demo.k('ca:c'), 'Selección C', 30, 'Formación técnica'),
    (demo.k('ca:s'), 'Semillero', 40, 'De 7 a 11 años'), (demo.k('ca:m'), 'Máster', 50, 'Adultos');
  categorias := array[demo.k('ca:a'), demo.k('ca:b'), demo.k('ca:c'), demo.k('ca:s'), demo.k('ca:m')];
  insert into public.entrenador_categorias values (demo.k('en:ivan'), categorias[1]), (demo.k('en:ivan'), categorias[2]), (demo.k('en:ivan'), categorias[5]), (demo.k('en:mariana'), categorias[3]), (demo.k('en:mariana'), categorias[4]);
  insert into public.ubicaciones (id, nombre, enlace) values (demo.k('ub:1'), 'Bike park El Encinal', 'https://www.google.com/maps/search/?api=1&query=bike+park'), (demo.k('ub:2'), 'Sendero La Cañada', 'https://www.google.com/maps/search/?api=1&query=sendero'),
    (demo.k('ub:3'), 'Pump track Norte', null), (demo.k('ub:4'), 'Base Hope Team', null);
  insert into public.cuentas_financieras (id, area_id, nombre, tipo, creado_por) values (demo.k('cta:eb'), e, 'Banco del equipo', 'banco', demo.k('u:tata')), (demo.k('cta:ec'), e, 'Caja del equipo', 'caja', demo.k('u:tata')),
    (demo.k('cta:cb'), c, 'Banco tienda y taller', 'banco', demo.k('u:ursu')), (demo.k('cta:cc'), c, 'Caja de mostrador', 'caja', demo.k('u:ursu'));

  -- ---------- Planes y servicios ----------
  insert into public.planes (id, area_id, nombre, tipo, periodicidad, descripcion, solicitable, modo_solicitud) values
    (demo.k('pl:1'), e, 'Plan Sendero', 'mensualidad', 'mensual', 'Un entrenamiento por semana.', false, 'aprobacion'),
    (demo.k('pl:2'), e, 'Plan Ascenso', 'mensualidad', 'mensual', 'Dos entrenamientos por semana.', false, 'aprobacion'),
    (demo.k('pl:3'), e, 'Plan Cumbre', 'mensualidad', 'mensual', 'Tres entrenamientos por semana y seguimiento de competencia.', false, 'aprobacion'),
    (demo.k('pl:p'), e, 'Pensión de bicicleta', 'servicio', 'mensual', 'Guardado seguro en la base, lista para cada entrenamiento.', true, 'aprobacion'),
    (demo.k('pl:t'), e, 'Transporte a sendero', 'servicio', 'unica', 'Van con remolque, ida y vuelta desde la base.', true, 'directo'),
    (demo.k('pl:c'), e, 'Comida de ruta', 'servicio', 'unica', 'Plato completo al terminar la rodada.', true, 'directo'),
    (demo.k('pl:x'), e, 'Entrenamiento personalizado', 'servicio', 'unica', 'Sesión uno a uno con un entrenador.', true, 'aprobacion'),
    (demo.k('pl:k'), e, 'Campamento de técnica', 'servicio', 'unica', 'Tres días de descenso, hospedaje y alimentos.', true, 'aprobacion'),
    (demo.k('pl:a'), c, 'Afinación general', 'servicio', 'unica', 'Revisión completa. El taller confirma el presupuesto antes de empezar.', true, 'voucher'),
    (demo.k('pl:s'), c, 'Servicio de suspensión', 'servicio', 'unica', 'Horquilla y amortiguador, con refacciones aparte.', true, 'voucher'),
    (demo.k('pl:l'), c, 'Lavado y lubricado', 'servicio', 'unica', 'Listo el mismo día.', true, 'directo');
  insert into public.tarifas (plan_id, importe_centavos, vigente_desde, creado_por)
  select demo.k('pl:' || q.k), q.p, demo.mes(-12), demo.k(case when q.k in ('a', 's', 'l') then 'u:ursu' else 'u:tata' end)
  from (values ('1', 95000), ('2', 145000), ('3', 198000), ('p', 65000), ('t', 18000), ('c', 14000), ('x', 48000), ('k', 340000), ('a', 68000), ('s', 145000), ('l', 22000)) q (k, p);
  insert into public.configuraciones_emision (plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_por)
  select demo.k('pl:' || q), demo.mes(-12), true, demo.mes(-12), 5, 9, 'prorrateo', demo.k('u:tata') from unnest(array['1', '2', '3', 'p']) q;

  -- ---------- Cuentas y 40 riders ----------
  perform demo.como('tata');
  i := 0;
  for r in
    select * from (values
      ('ximena', 'Ximena Carrasco', 1, '[["Ximena","Carrasco",5,3,"1994-03-11"]]'::jsonb), ('familia', 'Familia Ibarra Luna', 1, '[["Emilio","Ibarra",2,3,"2011-06-02"],["Regina","Ibarra",4,1,"2016-09-19"]]'),
      ('oscar', 'Óscar Medrano', 1, '[["Óscar","Medrano",5,2,"1987-11-23"]]'), ('trevino', 'Familia Treviño Paz', 1, '[["Santiago","Treviño",1,3,"2009-02-14"],["Mateo","Treviño",3,2,"2013-07-30"]]'),
      ('daniela', 'Daniela Fuentes', 1, '[["Daniela","Fuentes",1,3,"2001-05-08"]]'), ('ocampo', 'Familia Ocampo Rivas', 1, '[["Leonardo","Ocampo",2,2,"2012-01-21"]]'),
      ('hector', 'Héctor Bustamante', 1, '[["Héctor","Bustamante",5,1,"1979-08-16"]]'), ('zamora', 'Familia Zamora Gil', 1, '[["Valentina","Zamora",2,2,"2011-10-05"],["Bruno","Zamora",4,1,"2017-03-27"]]'),
      ('andrea', 'Andrea Villaseñor', 0, '[["Andrea","Villaseñor",1,3,"1999-12-01"]]'), ('correa', 'Familia Correa Nieto', 0, '[["Iker","Correa",3,2,"2013-04-18"]]'),
      ('julian', 'Julián Arce', 0, '[["Julián","Arce",5,2,"1991-07-07"]]'), ('delgado', 'Familia Delgado Soto', 0, '[["Camila","Delgado",3,2,"2014-02-09"],["Tomás","Delgado",4,1,"2016-11-13"]]'),
      ('raul', 'Raúl Espinoza', 0, '[["Raúl","Espinoza",1,3,"1997-09-25"]]'), ('montes', 'Familia Montes Ávila', 0, '[["Diego","Montes",2,3,"2010-08-03"]]'),
      ('paola', 'Paola Quintero', 0, '[["Paola","Quintero",5,1,"1985-01-30"]]'), ('salinas', 'Familia Salinas Cruz', 0, '[["Nicolás","Salinas",4,1,"2017-06-22"],["Renata","Salinas",3,2,"2013-12-12"]]'),
      ('ernesto', 'Ernesto Lira', 0, '[["Ernesto","Lira",5,2,"1982-04-04"]]'), ('bernal', 'Familia Bernal Ochoa', 0, '[["Fernanda","Bernal",2,2,"2011-03-15"]]'),
      ('miguel', 'Miguel Ángel Paredes', 0, '[["Miguel Ángel","Paredes",1,3,"2000-10-20"]]'), ('robledo', 'Familia Robledo Mena', 0, '[["Lucas","Robledo",3,1,"2014-05-28"],["Sofía","Robledo",4,1,"2018-01-09"]]'),
      ('karla', 'Karla Navarrete', 0, '[["Karla","Navarrete",5,2,"1993-02-17"]]'), ('guerra', 'Familia Guerra Lomelí', 0, '[["Adrián","Guerra",2,3,"2010-12-24"]]'),
      ('ivonne', 'Ivonne Tapia', 0, '[["Ivonne","Tapia",5,1,"1988-06-11"]]'), ('campos', 'Familia Campos Rey', 0, '[["Maximiliano","Campos",3,2,"2013-09-06"],["Elena","Campos",2,2,"2011-11-29"]]'),
      ('gustavo', 'Gustavo Peralta', 0, '[["Gustavo","Peralta",1,3,"1996-08-31"]]'), ('serrano', 'Familia Serrano Díaz', 0, '[["Abril","Serrano",4,1,"2016-04-02"]]'),
      ('lorena', 'Lorena Aguilar', 0, '[["Lorena","Aguilar",5,2,"1990-05-19"]]'), ('vega', 'Familia Vega Prado', 0, '[["Rodrigo","Vega",2,2,"2012-07-14"],["Ana Sofía","Vega",3,1,"2014-10-10"]]'),
      ('tadeo', 'Tadeo Rincón', 0, '[["Tadeo","Rincón",5,1,"1995-01-05"]]'), ('noriega', 'Familia Noriega Luna', 0, '[["Joaquín","Noriega",3,2,"2013-05-05"],["Irene","Noriega",4,1,"2016-08-18"]]'), ('hugo', 'Hugo Arriaga', 0, '[["Hugo","Arriaga",1,3,"1998-04-14"]]')) q (login, nombre, cuenta, riders)
  loop
    i := i + 1; f := demo.k('f:' || r.login);
    perform public.admin_crear_familia(f, r.nombre);
    if r.cuenta = 1 or i <= 14 then
      perform demo.usuario(r.login);
      insert into public.familia_miembros (familia_id, user_id, vigente_desde) values (f, demo.k('u:' || r.login), now() - interval '7 months');
      perform demo.como('tata');
    end if;
    j := 0;
    for l in select value from jsonb_array_elements(r.riders) loop
      j := j + 1;
      a := public.admin_crear_alumno(l ->> 0, l ->> 1, categorias[(l ->> 2)::integer], f);
      update public.alumnos set creado_en = demo.mes(-8) + make_interval(days => i) where id = a;
      update public.matriculas set fecha_alta = demo.mes(-8) + make_interval(days => i) where alumno_id = a;
      update public.familia_alumnos set vigente_desde = demo.mes(-8) where alumno_id = a;
      perform public.admin_guardar_datos_alumno(a, jsonb_build_object('fecha_nacimiento', l ->> 4, 'telefono', case when jsonb_array_length(r.riders) = 1 then '55 0000 ' || lpad((1000 + i * 37)::text, 4, '0') end,
        'emergencia_nombre', case when r.nombre like 'Familia%' then (array['Laura', 'Jorge', 'Patricia', 'Manuel'])[1 + i % 4] || ' ' || (l ->> 1) else (array['Carmen Ríos', 'Luis Ortega', 'Sara Molina'])[1 + i % 3] end,
        'emergencia_telefono', '55 0000 ' || lpad((5000 + i * 41 + j)::text, 4, '0'), 'emergencia_parentesco', case when r.nombre like 'Familia%' then (array['Madre', 'Padre'])[1 + i % 2] else (array['Pareja', 'Hermano', 'Amiga'])[1 + i % 3] end,
        'tipo_sangre', (array['O+', 'A+', 'B+', 'O-', 'AB+'])[1 + (i + j) % 5], 'alergias', case when (i + j) % 7 = 0 then 'Penicilina' when (i + j) % 11 = 0 then 'Picadura de abeja' end,
        'condiciones', case when (i + j) % 9 = 0 then 'Asma leve. Lleva inhalador.' end));
      v := (select id from public.matriculas where alumno_id = a);
      -- Entradas escalonadas: el histórico tiene crecimiento real.
      d := demo.mes(case when i <= 12 then -5 when i <= 18 then -4 when i <= 22 then -3 when i <= 26 then -2 else -1 end);
      if i = 29 then d := demo.mes(-1) + 14; end if;
      if not (i = 27) then
        insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde, creado_por) values (demo.k('mp:' || a), v, demo.k('pl:' || (l ->> 3)), d, demo.k('u:tata'));
      end if;
      if i in (2, 5, 9, 14, 19, 22) and j = 1 then
        insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde, creado_por) values (demo.k('mpp:' || a), v, demo.k('pl:p'), demo.mes(-3), demo.k('u:tata'));
      end if;
      -- Beca, hermanos y acuerdo.
      if i = 4 and j = 1 then insert into public.beneficios (asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, motivo, vigente_desde, creado_por) values (demo.k('mp:' || a), v, demo.k('pl:3'), 'beca', 'porcentaje', 50, 'Beca deportiva por resultados', demo.mes(-5), demo.k('u:tata')); end if;
      if i = 14 then insert into public.beneficios (asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, motivo, vigente_desde, creado_por) values (demo.k('mp:' || a), v, demo.k('pl:3'), 'beca', 'porcentaje', 100, 'Beca completa de selección', demo.mes(-4), demo.k('u:tata')); end if;
      if j = 2 and i <> 4 then insert into public.beneficios (asignacion_id, matricula_id, plan_id, tipo, modalidad, porcentaje, motivo, vigente_desde, creado_por) values (demo.k('mp:' || a), v, demo.k('pl:' || (l ->> 3)), 'hermanos', 'porcentaje', 15, 'Segundo hermano', d, demo.k('u:tata')); end if;
      if i = 11 then insert into public.beneficios (asignacion_id, matricula_id, plan_id, tipo, modalidad, importe_centavos, motivo, vigente_desde, creado_por) values (demo.k('mp:' || a), v, demo.k('pl:2'), 'acuerdo', 'precio', 120000, 'Precio acordado al inscribirse', demo.mes(-5), demo.k('u:tata')); end if;
    end loop;
  end loop;
  perform demo.como('ursu');
  perform public.admin_crear_familia(demo.k('f:cliente1'), 'Marco Beltrán'); perform public.admin_crear_familia(demo.k('f:cliente2'), 'Silvia Rosales');

  -- ---------- Emisión de seis meses con el motor real, y cobros mes a mes ----------
  perform demo.como('tata');
  for n in -5..0 loop
    v_mes := demo.mes(n);
    foreach x in array array['1', '2', '3', 'p'] loop
      v := public.admin_crear_lote_emision(demo.hoy(), demo.k('pl:' || x), v_mes, demo.k('lote:' || x || n), e);
      perform public.admin_procesar_lote(v, 200);
    end loop;
    i := 0;
    for r in select id, nombre from public.familias where nombre not in ('Marco Beltrán', 'Silvia Rosales') order by creado_en, nombre loop
      i := i + 1;
      d := v_mes + 2 + (i * 7 + abs(n)) % 9;
      if n < 0 then
        -- Dos cuentas arrastran atraso, una paga a medias.
        if r.id in (demo.k('f:ernesto'), demo.k('f:vega')) and n >= -1 then continue; end if;
        if r.id = demo.k('f:guerra') and n = -1 then perform demo.cobrar('p' || i || n, r.id, e, 80000, d + 12, 'transferencia', 0, v_mes); continue; end if;
        perform demo.cobrar('p' || i || n, r.id, e, null, d, case when i % 6 = 0 then 'efectivo' else 'transferencia' end, case when r.id = demo.k('f:daniela') and n = -1 then 95000 when r.id = demo.k('f:delgado') and n = -1 then 30000 else 0 end, v_mes);
      elsif d <= demo.hoy() and r.id not in (select demo.k('f:' || q) from unnest(array['ximena', 'familia', 'oscar', 'ocampo', 'zamora', 'correa', 'raul', 'ernesto', 'vega', 'guerra', 'salinas', 'robledo', 'karla']) q) then
        perform demo.cobrar('p' || i || n, r.id, e, null, d, case when i % 6 = 0 then 'efectivo' else 'transferencia' end, case when r.id = demo.k('f:daniela') then 48000 when r.id = demo.k('f:delgado') then 45000 else 0 end, v_mes);
      elsif r.id in (demo.k('f:robledo'), demo.k('f:karla')) then
        perform demo.cobrar('p' || i || n, r.id, e, 100000, least(d, demo.hoy()), 'transferencia', 0, v_mes);
      end if;
    end loop;
    -- Gastos del equipo.
    if v_mes + 4 <= demo.hoy() then perform public.admin_registrar_movimiento(demo.k('cta:eb'), 'gasto', v_mes + 4, 'Honorarios de entrenadores', 'NOM-' || to_char(v_mes, 'YYMM'), 1650000 + abs(n) * 12000, demo.k('g1' || n)); end if;
    if v_mes + 8 <= demo.hoy() then perform public.admin_registrar_movimiento(demo.k('cta:eb'), 'gasto', v_mes + 8, 'Acceso al bike park', null, 420000, demo.k('g2' || n)); end if;
    if v_mes + 15 <= demo.hoy() then perform public.admin_registrar_movimiento(demo.k('cta:ec'), 'gasto', v_mes + 15, 'Gasolina de la van', null, 118000 + (n + 6) * 9000, demo.k('g3' || n)); end if;
    if n = -2 then perform public.admin_registrar_movimiento(demo.k('cta:eb'), 'ingreso', v_mes + 18, 'Patrocinio de temporada', 'PAT-01', 1500000, demo.k('g4')); end if;
  end loop;

  -- Estados y pausas.
  select id into a from public.alumnos where apellidos = 'Tapia'; perform public.admin_cambiar_estado_alumno(a, 'suspendido', 'Lesión de clavícula. Regresa con alta médica.');
  select id into a from public.alumnos where apellidos = 'Rincón'; perform public.admin_cambiar_estado_alumno(a, 'baja', 'Cambio de ciudad.');
  select id into a from public.alumnos where apellidos = 'Lira'; perform public.admin_pausar_plan(demo.k('mp:' || a), demo.mes(1), demo.mes(2) - 1, 'Viaje de trabajo');

  -- ---------- Comprobantes del portal: en revisión, observados y aprobados ----------
  i := 0;
  for r in select * from (values ('ximena', 'cargos'), ('familia', 'cargos'), ('oscar', 'ayuda'), ('ocampo', 'aprobar'), ('zamora', 'observar'), ('correa', 'cargos'), ('raul', 'aprobar')) q (login, caso) loop
    i := i + 1; f := demo.k('f:' || r.login); w := demo.k('u:' || r.login);
    l := demo.lineas(f, e, case when r.login = 'familia' then 198000 end);
    n := demo.suma(l);
    if n = 0 then l := '[]'; n := 150000; end if;
    x := f || '/' || demo.k('comp:' || i) || '.jpg';
    perform demo.archivo('comprobantes-pagos', x);
    if r.caso = 'ayuda' then l := '[]'; end if;
    select pago_id into v from public.familia_enviar_comprobante(w, f, x, 'transferencia-' || i || '.jpg', n, demo.hoy() - (i % 3), 'SPEI ' || (730000 + i * 1187), encode(extensions.digest(x, 'sha256'), 'hex'),
      case when r.caso = 'ayuda' then 'ayuda' when jsonb_array_length(l) = 0 then 'anticipo' else 'cargos' end, case when r.caso <> 'ayuda' and jsonb_array_length(l) = 0 then n else 0 end, l, null, demo.k('env:' || i), e);
    if r.caso = 'aprobar' then
      perform public.admin_cerrar_comprobante(v, n, case when jsonb_array_length(l) = 0 then n else 0 end, l, demo.k('cta:eb'), demo.hoy(), null, null, null, 'Pagos distintos (demostración)', demo.k('cierre:' || i));
    elsif r.caso = 'observar' then
      perform public.admin_observar_pago(v, 'La imagen está cortada: no se ve la referencia. Envíala completa, por favor.');
    end if;
  end loop;

  -- ---------- Calendario ----------
  d := demo.hoy() + 1;
  perform public.admin_programar_actividad(demo.k('s:ab'), 'entrenamiento', array[categorias[1], categorias[2]], 'Técnica de curvas y bajada', d, '16:00', 120, demo.k('ub:1'), demo.k('en:ivan'), d + 70, array[2, 4]::smallint[], 'Caseta de entrada', 'Casco integral y rodilleras obligatorios.');
  perform public.admin_programar_actividad(demo.k('s:cs'), 'entrenamiento', array[categorias[3], categorias[4]], 'Fundamentos en pump track', d, '16:00', 90, demo.k('ub:3'), demo.k('en:mariana'), d + 70, array[3]::smallint[], null, null);
  perform public.admin_programar_actividad(demo.k('s:m'), 'entrenamiento', array[categorias[5]], 'Fuerza y resistencia', d, '19:30', 75, demo.k('ub:4'), demo.k('en:ivan'), d + 70, array[2]::smallint[], null, null);
  perform public.admin_programar_actividad(demo.k('s:r'), 'rodada', '{}', 'Rodada del sábado', d, '07:00', 240, demo.k('ub:2'), demo.k('en:mariana'), d + 70, array[6]::smallint[], 'Estacionamiento norte', 'Ritmo por grupos. Lleva dos litros de agua.');
  perform public.admin_programar_actividad(demo.k('s:c1'), 'carrera', array[categorias[1], categorias[2]], 'Enduro de la Cañada, fecha 1', d + 22, '08:00', 480, demo.k('ub:2'), demo.k('en:ivan'), null, null, 'Arco de salida', 'Entrega de números a las 6:30.');
  perform public.admin_programar_actividad(demo.k('s:c2'), 'competencia', '{}', 'Copa interna de pump track', d + 36, '10:00', 240, demo.k('ub:3'), demo.k('en:mariana'), null, null, null, 'Todas las categorías. Familias bienvenidas.');
  perform public.admin_programar_actividad(demo.k('s:k'), 'campamento', array[categorias[1], categorias[2], categorias[5]], 'Campamento de técnica', d + 48, '09:00', 3600, demo.k('ub:1'), demo.k('en:ivan'), null, null, 'Base Hope Team', 'Tres días. Cupo por orden de solicitud en Servicios.');
  perform public.admin_programar_actividad(demo.k('s:e'), 'evento', '{}', 'Noche de película y taller abierto', d + 13, '18:30', 150, demo.k('ub:4'), null, null, null, null, null);
  -- Un cambio y una cancelación visibles.
  select id into v from public.sesiones where serie_id = demo.k('s:r') order by inicio offset 1 limit 1;
  perform public.admin_modificar_sesion(v, 1, 'una', (select (inicio at time zone 'America/Mexico_City')::date from public.sesiones where id = v), '08:00', 210, demo.k('ub:2'), demo.k('en:mariana'), 'Rodada del sábado', 'Cierre de carretera temprano', 'Entrada sur', 'Nuevo punto por obras.');
  select id into v from public.sesiones where serie_id = demo.k('s:cs') order by inicio offset 1 limit 1;
  perform public.admin_cancelar_sesion(v, 1, 'una', 'Mantenimiento del pump track');
  insert into public.cronogramas (sesion_id, contenido, actualizado_por) select id, E'1. Calentamiento, 15 min\n2. Posición de ataque en recta, 20 min\n3. Curva peraltada: mirada y presión exterior, 35 min\n4. Bajadas completas por parejas, 40 min\n5. Cierre y revisión de frenos', demo.k('u:ivan') from public.sesiones where serie_id = demo.k('s:ab') order by inicio limit 2;

  -- ---------- Tienda ----------
  perform demo.como('ursu');
  for r in select * from (values
    ('cad', 'Cadena de 12 velocidades', 'Refacciones', 'Genérica', 'Acero con tratamiento anticorrosión. Incluye eslabón rápido.', '[["126 eslabones",89000,7,"REF-CAD-12"]]'::jsonb),
    ('pas', 'Pastillas de freno', 'Refacciones', 'Genérica', 'Par de pastillas para freno de cuatro pistones.', '[["Orgánicas",38000,14,"REF-PAS-ORG"],["Metálicas",46000,2,"REF-PAS-MET"]]'),
    ('lla', 'Llanta de enduro 29 × 2.4', 'Componentes', 'Genérica', 'Carcasa reforzada, compuesto suave al frente y duro atrás.', '[["Delantera",128000,5,"COM-LLA-29D"],["Trasera",124000,6,"COM-LLA-29T"]]'),
    ('ped', 'Pedales de plataforma', 'Componentes', 'Genérica', 'Cuerpo de aluminio, diez pines por lado.', '[["Negro",145000,4,"COM-PED-NEG"],["Bronce",145000,1,"COM-PED-BRO"]]'),
    ('pun', 'Puños con candado', 'Componentes', 'Genérica', 'Un candado, 30 mm de diámetro.', '[["Negro",42000,11,"COM-PUN-NEG"],["Arena",42000,6,"COM-PUN-ARE"]]'),
    ('sel', 'Sellador tubeless', 'Consumibles', 'Genérica', 'Sella cortes de hasta 6 mm.', '[["125 ml",16000,18,"CON-SEL-125"],["500 ml",42000,5,"CON-SEL-500"]]'),
    ('lub', 'Lubricante para clima húmedo', 'Consumibles', 'Genérica', 'Película duradera para lodo y lluvia.', '[["120 ml",21000,9,"CON-LUB-120"]]'),
    ('bar', 'Barrita de avena y chocolate', 'Consumibles', 'Hope Team', 'Hecha para llevar en la bolsa trasera.', '[["Pieza",3500,48,"CON-BAR-01"],["Caja de 12",38000,6,"CON-BAR-12"]]'),
    ('cas', 'Casco de enduro', 'Protección', 'Genérica', 'Cobertura extendida, visera ajustable y tres tallas.', '[["Chica",289000,2,"PRO-CAS-S"],["Mediana",289000,4,"PRO-CAS-M"],["Grande",289000,0,"PRO-CAS-L"]]'),
    ('rod', 'Rodilleras de trail', 'Protección', 'Genérica', 'Ligeras, con inserto que se endurece al impacto.', '[["Chica",118000,3,"PRO-ROD-S"],["Mediana",118000,5,"PRO-ROD-M"],["Grande",118000,3,"PRO-ROD-L"]]'),
    ('gua', 'Guantes largos', 'Protección', 'Hope Team', 'Palma de una pieza y dedos compatibles con pantalla.', '[["Chica",52000,8,"PRO-GUA-S"],["Mediana",52000,9,"PRO-GUA-M"],["Grande",52000,2,"PRO-GUA-L"]]'),
    ('jer', 'Jersey del equipo', 'Ropa', 'Hope Team', 'Corte holgado, tejido de secado rápido. Temporada en curso.', '[["Chica",79000,7,"ROP-JER-S"],["Mediana",79000,12,"ROP-JER-M"],["Grande",79000,6,"ROP-JER-L"],["Juvenil",69000,5,"ROP-JER-J"]]'),
    ('gor', 'Gorra Hope Team', 'Merch', 'Hope Team', 'Cinco paneles, broche metálico.', '[["Única",39000,15,"MER-GOR-01"]]'),
    ('ter', 'Termo de acero 750 ml', 'Merch', 'Hope Team', 'Doble pared. Doce horas de frío.', '[["Negro",46000,3,"MER-TER-01"]]'),
    ('mul', 'Multiherramienta de 18 funciones', 'Accesorios', 'Genérica', 'Con tronchacadenas y llave para radios.', '[["Única",64000,6,"ACC-MUL-18"]]'),
    ('bol', 'Bolsa de herramientas para cuadro', 'Accesorios', 'Genérica', 'Se fija con dos correas; cabe una cámara y una palanca.', '[["Única",35000,8,"ACC-BOL-01"]]'),
    ('gog', 'Goggles de lente claro', 'Equipamiento', 'Genérica', 'Para bosque cerrado y polvo.', '[["Única",98000,4,"EQU-GOG-01"]]')) q (k, nombre, cat, marca, descripcion, vars)
  loop
    v := public.admin_guardar_producto(null, r.nombre, r.descripcion, r.marca, (select id from public.categorias_producto where nombre = r.cat));
    for l in select value from jsonb_array_elements(r.vars) loop
      perform public.admin_guardar_variante(null, v, l ->> 0, (l ->> 1)::integer, (l ->> 2)::integer, l ->> 3);
    end loop;
    perform demo.archivo('tienda', v || '/' || demo.k('img:' || r.k) || '.jpg');
    update public.productos set imagen_ruta = v || '/' || demo.k('img:' || r.k) || '.jpg' where id = v;
  end loop;
  i := 0;
  for r in select * from (values ('ximena', 'PRO-GUA-S', 1, 'CON-SEL-125', 2, 'entregar'), ('familia', 'ROP-JER-M', 1, 'ROP-JER-J', 1, 'pagar'), ('oscar', 'COM-LLA-29T', 1, null, 0, 'abierto'), ('daniela', 'COM-PED-NEG', 1, 'COM-PUN-ARE', 1, 'entregar'),
      ('trevino', 'PRO-ROD-M', 2, null, 0, 'entregar'), ('hector', 'MER-GOR-01', 1, 'CON-BAR-01', 6, 'pagar'), ('zamora', 'PRO-CAS-S', 1, null, 0, 'cancelar'), ('andrea', 'ACC-MUL-18', 1, 'REF-PAS-ORG', 1, 'entregar')) q (login, s1, c1, s2, c2, caso) loop
    i := i + 1; f := demo.k('f:' || r.login);
    perform demo.como(r.login);
    select jsonb_agg(jsonb_build_object('variante', q.id, 'cantidad', q.n)), sum(q.p * q.n)::integer into l, n from (select va.id, va.precio_centavos p, case va.sku when r.s1 then r.c1 else r.c2 end n from public.variantes va where va.sku in (r.s1, r.s2)) q;
    t := public.familia_confirmar_pedido(f, l, n, demo.k('ped:' || i));
    perform demo.como('ursu');
    if r.caso in ('entregar', 'pagar') then perform demo.cobrar('ped' || i, f, c, null, demo.hoy() - 1, case when i % 3 = 0 then 'efectivo' else 'transferencia' end); end if;
    if r.caso = 'entregar' then perform public.admin_entregar_pedido((t ->> 'pedido_id')::uuid, demo.k('ent:' || i)); end if;
    if r.caso = 'cancelar' then perform public.admin_cancelar_pedido((t ->> 'pedido_id')::uuid, 'Pidió otra talla', demo.k('can:' || i)); end if;
  end loop;

  -- ---------- Bicicletas y taller ----------
  i := 0;
  for r in select * from (values
    ('ximena', 'Trek', 'Slash 8', 'enduro', 2023, 'M', 'Verde'), ('familia', 'Specialized', 'Rockhopper', 'xc', 2022, 'S', 'Azul'), ('familia', 'Norco', 'Storm 20', 'infantil', 2024, '20', 'Rojo'), ('oscar', 'Giant', 'Trance X', 'trail', 2021, 'L', 'Gris'),
    ('trevino', 'Santa Cruz', 'Nomad', 'enduro', 2022, 'M', 'Negro'), ('trevino', 'Kona', 'Process 134', 'trail', 2020, 'S', 'Naranja'), ('daniela', 'Yeti', 'SB140', 'trail', 2024, 'M', 'Turquesa'), ('ocampo', 'Scott', 'Spark', 'xc', 2021, 'S', 'Blanco'),
    ('hector', 'Canyon', 'Spectral', 'trail', 2020, 'L', 'Arena'), ('zamora', 'Commencal', 'Meta HT', 'trail', 2023, 'S', 'Morado'), ('andrea', 'Transition', 'Patrol', 'enduro', 2022, 'S', 'Verde'), ('correa', 'Marin', 'San Quentin', 'dirt', 2021, 'S', 'Negro'),
    ('julian', 'Orbea', 'Occam', 'trail', 2023, 'L', 'Cobre'), ('delgado', 'Vitus', 'Sentier', 'trail', 2020, 'XS', 'Azul'), ('cliente1', 'Cannondale', 'Habit', 'trail', 2019, 'L', 'Rojo'), ('cliente2', 'Merida', 'One-Forty', 'trail', 2022, 'S', 'Gris')) q (login, marca, modelo, tipo, anio, talla, color) loop
    i := i + 1;
    insert into public.bicicletas (id, familia_id, alumno_id, marca, modelo, tipo, anio, talla, rodada, color, serie, creado_por)
    values (demo.k('b:' || i), demo.k('f:' || r.login), (select alumno_id from public.familia_alumnos where familia_id = demo.k('f:' || r.login) order by alumno_id limit 1), r.marca, r.modelo, r.tipo, r.anio, r.talla, case when r.tipo = 'infantil' then '20' else '29' end, r.color, 'DEMO-' || lpad(i::text, 4, '0'), demo.k('u:ursu'));
  end loop;
  i := 0;
  for r in select * from (values
    -- cuenta, bici, título, problema, mecánico, etapa final, mano de obra, refacción (sku), cantidad, pago (% del total), prometido en días
    ('daniela', 7, 'Frenos sin mordida', 'La palanca trasera llega hasta el puño en bajadas largas.', 'beto', 'entregado', 45000, 'REF-PAS-ORG', 1, 100, -6),
    ('trevino', 5, 'Servicio completo antes de la fecha 1', 'Revisión general, cambios saltan en subida.', 'beto', 'entregado', 85000, 'REF-CAD-12', 1, 100, -3),
    ('ximena', 1, 'Rechina el amortiguador', 'Ruido al comprimir, sobre todo en frío.', 'beto', 'en_proceso', 145000, 'CON-LUB-120', 1, 50, 2),
    ('familia', 2, 'Ajuste de cambios y frenos', 'Emilio dice que no entra el piñón grande.', 'nico', 'cotizado', 42000, 'REF-PAS-ORG', 2, 0, 3),
    ('oscar', 4, 'Llanta trasera cortada', 'Corte lateral, pierde aire aunque tenga sellador.', 'nico', 'listo', 18000, 'COM-LLA-29T', 1, 0, 0),
    ('hector', 9, 'Pedalier con juego', 'Se siente movimiento lateral en la biela.', 'beto', 'aprobado', 52000, 'CON-LUB-120', 1, 30, 4),
    ('andrea', 11, 'Armado de rueda', 'Dos radios rotos en la rueda delantera.', 'beto', 'cambio', 60000, 'CON-SEL-125', 1, 100, 1),
    ('zamora', 10, 'Primera afinación', 'Bici nueva, pide ajuste de los primeros 100 km.', 'nico', 'en_revision', 0, null, 0, 0, 5),
    ('correa', 12, 'Dirección dura', 'El manubrio no gira libre.', null, 'solicitado', 0, null, 0, 0, null),
    ('cliente1', 15, 'Cambio de puños y afinación', 'Cliente de mostrador.', 'nico', 'en_proceso', 39000, 'COM-PUN-NEG', 1, 0, -1),
    ('cliente2', 16, 'Purga de frenos', 'Perdió presión después de un viaje.', 'beto', 'cancelado', 48000, null, 0, 50, 2),
    ('julian', 13, 'Suspensión con fuga', 'Aceite en la barra izquierda.', null, 'solicitado', 0, null, 0, 0, null)) q (login, b, titulo, problema, mec, etapa, mo, sku, cant, pago, dias) loop
    i := i + 1; f := demo.k('f:' || r.login);
    v := public.admin_crear_voucher(f, null, demo.k('b:' || r.b), 'mecanico', r.titulo, r.problema, null, demo.k('v:' || i));
    if r.mec is not null then perform public.admin_asignar_mecanico(v, null, demo.k('me:' || r.mec), demo.hoy() + r.dias); end if;
    if i <= 8 then
      x := v || '/' || demo.k('foto:' || i) || '.jpg';
      perform demo.archivo('taller', x);
      perform public.servicio_registrar_foto_voucher(demo.k('u:ursu'), v, x, 'recepcion', 1200, 800);
    end if;
    if r.etapa = 'solicitado' then continue; end if;
    perform public.taller_cambiar_estado(v, null, 'en_revision', null);
    if r.etapa = 'en_revision' then perform public.taller_registrar_avance(v, 'Se revisa torque de todo el cuadro.', true); continue; end if;
    l := jsonb_build_array(jsonb_build_object('tipo', 'mano_obra', 'descripcion', 'Mano de obra: ' || lower(r.titulo), 'cantidad', 1, 'precio_centavos', r.mo));
    if r.sku is not null then l := l || (select jsonb_build_object('tipo', 'refaccion', 'descripcion', p.nombre || ' · ' || va.nombre, 'variante_id', va.id, 'cantidad', r.cant, 'precio_centavos', va.precio_centavos) from public.variantes va join public.productos p on p.id = va.producto_id where va.sku = r.sku); end if;
    w := public.taller_guardar_presupuesto(v, null, (array['Pastillas cristalizadas y disco dentro de medida. Conviene cambiar pastillas y purgar.', 'Cadena estirada al 0.75. Cassette en buen estado.', 'Bujes con desgaste; se limpian y engrasan. Sellos en buen estado.', 'Patilla de cambio ligeramente doblada. Se endereza y se ajusta.', 'Corte de 9 mm en el flanco: no admite parche.', 'Rodamientos secos, sin daño en las cazoletas.', 'Dos radios rotos y nipples oxidados.', '', '', 'Puños gastados y cables con holgura.', 'Manguera con aire. No hay fuga visible.'])[i], l, null, true, demo.k('pr:' || i));
    if r.etapa = 'cotizado' then continue; end if;
    perform public.admin_responder_presupuesto(w, true, 'Autorizó por teléfono', demo.k('re:' || i));
    n := (select total_centavos * r.pago / 100 from public.voucher_presupuestos where id = w);
    if n > 0 then perform demo.cobrar('v' || i, f, c, n, demo.hoy(), case when i % 2 = 0 then 'efectivo' else 'transferencia' end); end if;
    if r.etapa = 'cancelado' then perform public.admin_cancelar_voucher(v, 'El cliente prefirió esperar', demo.k('cv:' || i)); continue; end if;
    if r.etapa = 'aprobado' then continue; end if;
    perform public.taller_cambiar_estado(v, null, 'en_proceso', null);
    perform public.taller_registrar_avance(v, (array['Desmontaje terminado. Se limpia y se mide el desgaste.', 'Refacciones instaladas, falta prueba en rampa.', 'Todo en orden, esperando secado del sellador.'])[1 + i % 3], true);
    if i = 3 then perform public.taller_registrar_avance(v, 'Pedir sellos de repuesto por si acaso.', false); end if;
    if r.etapa = 'cambio' then
      -- Al desarmar apareció más trabajo: el cliente debe autorizar el cambio.
      perform public.taller_guardar_presupuesto(v, null, 'Al desmontar apareció una fisura en el aro. Se propone cambiar cinta y rehacer el armado completo.', l || jsonb_build_array(jsonb_build_object('tipo', 'mano_obra', 'descripcion', 'Armado completo de rueda', 'cantidad', 1, 'precio_centavos', 38000)), 'El aro lo trae el cliente.', true, demo.k('pc:' || i));
      continue;
    end if;
    if r.etapa in ('listo', 'entregado') then perform public.taller_cambiar_estado(v, null, 'listo', 'Probada en rampa. Lista para recoger.'); end if;
    if r.etapa = 'entregado' then perform public.admin_entregar_voucher(v, null, (select nombre from public.familias where id = f), null); end if;
  end loop;
  -- Un comprobante para el taller, por revisar.
  f := demo.k('f:oscar'); l := demo.lineas(f, c, null, null); x := f || '/' || demo.k('comp:taller') || '.jpg';
  perform demo.archivo('comprobantes-pagos', x);
  perform public.familia_enviar_comprobante(demo.k('u:oscar'), f, x, 'pago-taller.jpg', demo.suma(l), demo.hoy(), 'SPEI 884210', encode(extensions.digest(x, 'sha256'), 'hex'), 'cargos', 0, l, null, demo.k('env:taller'), c);
  -- Trabajos y ventas de meses anteriores: cargo y cobro reales del área comercial.
  i := 0;
  for n in -5..-1 loop
    for r in select id from public.familias order by md5(id::text || n) limit 6 + n loop
      i := i + 1; d := demo.mes(n) + 3 + (i * 5) % 22;
      v := demo.k('hist:' || i);
      perform public.admin_cargo_manual(r.id, c, (array['Afinación general', 'Purga de frenos', 'Refacciones de transmisión', 'Llanta y sellador', 'Servicio de suspensión'])[1 + i % 5], (array[98000, 54000, 137000, 144000, 186000])[1 + i % 5], demo.hoy(), 'Trabajo anterior a la demostración', v);
      perform demo.cobrar('hist' || i, r.id, c, (array[98000, 54000, 137000, 144000, 186000])[1 + i % 5], d, case when i % 3 = 0 then 'efectivo' else 'transferencia' end);
    end loop;
  end loop;
  -- Gastos y venta de mostrador del área comercial.
  for n in -5..0 loop
    if demo.mes(n) + 5 <= demo.hoy() then perform public.admin_registrar_movimiento(demo.k('cta:cb'), 'gasto', demo.mes(n) + 5, 'Compra a proveedores', 'OC-' || (110 + n), 380000 + (n + 5) * 41000, demo.k('gc1' || n)); end if;
    if demo.mes(n) + 11 <= demo.hoy() then perform public.admin_registrar_movimiento(demo.k('cta:cc'), 'ingreso', demo.mes(n) + 11, 'Ventas de mostrador', null, 610000 + (n + 5) * 57000, demo.k('gc2' || n)); end if;
    if demo.mes(n) + 14 <= demo.hoy() then perform public.admin_registrar_movimiento(demo.k('cta:cc'), 'gasto', demo.mes(n) + 14, 'Herramienta y consumibles de taller', null, 74000 + abs(n) * 6000, demo.k('gc3' || n)); end if;
  end loop;

  -- ---------- Notas de crédito y devolución ----------
  perform demo.como('tata');
  select ca.id into v from public.cargos ca join public.alumnos al on al.id = ca.alumno_id where al.apellidos = 'Salinas' and ca.anulado_en is null and ca.importe_centavos > privado.aplicado_a_cargo(ca.id) order by ca.periodo_desde desc limit 1;
  if v is not null then perform public.admin_nota_credito(v, 15000, 'Compensación por sesión suspendida', demo.k('nc:1')); end if;
  select p.id into v from public.pagos p where p.familia_id = demo.k('f:delgado') and p.area_id = e and p.estado = 'validado' and p.importe_centavos - privado.aplicado_de_pago(p.id) >= 20000 limit 1;
  if v is not null then perform public.admin_devolver_saldo(v, 20000, demo.k('cta:eb'), demo.hoy(), 'Pagó de más; pidió el cambio', demo.k('dv:1')); end if;
  perform public.admin_cargo_manual(demo.k('f:montes'), e, 'Inscripción a Enduro de la Cañada', 85000, demo.hoy() + 12, 'Inscripción pagada por el equipo', demo.k('cm:1'));

  -- ---------- Servicios ----------
  for r in select * from (values ('ximena', 'x', 1, 'Quiero trabajar saltos.'), ('familia', 'p', 1, null), ('daniela', 'k', 1, null), ('andrea', 't', 2, null), ('julian', 'c', 1, null)) q (login, plan, n, nota) loop
    perform demo.como(r.login);
    begin
      perform public.familia_solicitar_servicio(demo.k('f:' || r.login), (select alumno_id from public.familia_alumnos where familia_id = demo.k('f:' || r.login) order by alumno_id limit 1), demo.k('pl:' || r.plan), r.n, demo.hoy() + 4, r.nota, demo.k('ss:' || r.login));
    exception when others then raise notice 'Solicitud % omitida: %', r.login, sqlerrm;
    end;
  end loop;

  -- ---------- Documentos ----------
  perform demo.como('tata');
  i := 0;
  for r in select al.id, fm.user_id from public.alumnos al join public.familia_alumnos fa on fa.alumno_id = al.id join public.familia_miembros fm on fm.familia_id = fa.familia_id order by al.creado_en, al.id limit 14 loop
    for w in select id from public.tipos_documento order by orden limit 3 + i % 3 loop
      x := r.id || '/' || demo.k('doc:' || r.id || w) || '.pdf';
      perform demo.archivo('documentos-familias', x, 'application/pdf', 24000);
      perform public.familia_registrar_documento(r.user_id, r.id, w, x, 'documento-demo.pdf');
      select id into v from public.documento_versiones where ruta = x;
      if i % 4 <> 3 then perform public.admin_revisar_documento(v, not (i = 5 and w = (select id from public.tipos_documento order by orden limit 1)), case when i = 5 and w = (select id from public.tipos_documento order by orden limit 1) then 'Falta la firma en la segunda página.' end); end if;
    end loop;
    i := i + 1;
  end loop;

  -- ---------- Avisos y galería ----------
  for r in select * from (values
    (1, 'Nuevo punto de encuentro para la rodada', E'Este sábado nos vemos en la entrada sur por obras en la carretera.\n\nSalimos 8:00 en punto. Si vienes por primera vez, avísale a Mariana.', 'academia', null::uuid),
    (2, 'Inscripciones abiertas: Enduro de la Cañada', E'La fecha 1 ya tiene número de salida reservado para Selección A y B.\n\nConfirma tu talla de jersey antes del viernes.', 'categoria', demo.k('ca:a')),
    (3, 'Pump track en mantenimiento', E'La sesión del miércoles se cancela. La siguiente semana seguimos en horario normal.', 'categoria', demo.k('ca:s')),
    (4, 'Responsiva de la temporada', E'Sube la responsiva firmada en Documentos. Sin ella no podemos llevarte a carreras.', 'academia', null)) q (n, titulo, cuerpo, aud, aid) loop
    perform public.admin_guardar_aviso(demo.k('av:' || r.n), 0, r.titulo, r.cuerpo, r.aud, r.aid);
    perform public.admin_publicar_aviso(demo.k('av:' || r.n), 1, (select array_agg(z.familia_id order by z.familia_id) from privado.familias_de_audiencia(r.aud, r.aid) z));
  end loop;
  for r in select * from (values (1, 'Base y taller', -20, 4), (2, 'Traslado a La Cañada', -6, 3)) q (n, titulo, dias, fotos) loop
    v := demo.k('al:' || r.n);
    perform public.admin_guardar_album(v, 0, r.titulo, demo.hoy() + r.dias, 'Imágenes de archivo del equipo para la demostración.');
    for i in 1..r.fotos loop
      w := demo.k('gf:' || r.n || ':' || i);
      perform demo.archivo('galeria', v || '/' || w || '.jpg'); perform demo.archivo('galeria', v || '/' || w || '-m.jpg');
      perform public.admin_registrar_foto_album(v, w, v || '/' || w || '.jpg', v || '/' || w || '-m.jpg', 1400, 933, 'hope-' || i || '.jpg');
    end loop;
    perform public.admin_guardar_audiencia_album(v, (select version from public.albumes where id = v), 'academia', null, null);
    perform public.admin_publicar_album(v, (select version from public.albumes where id = v), (select array_agg(z.familia_id order by z.familia_id) from privado.familias_de_album(v) z), true);
  end loop;
end $demo$;

-- Fechas del pasado: la historia de cada voucher y de los pagos queda repartida y no toda en el mismo minuto.
set session_replication_role = replica;
update public.cargos set emitido_en = periodo_desde + time '09:00' where origen = 'academia' and periodo_desde < demo.hoy();
update public.cargos c set emitido_en = p.fecha_pago + time '11:00', periodo_desde = p.fecha_pago, periodo_hasta = p.fecha_pago, vence_el = p.fecha_pago + 5 from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id
where a.cargo_id = c.id and c.area_id::text like '%2' and p.fecha_pago < demo.mes(0);
update public.pagos set registrado_en = fecha_pago + time '18:00', revisado_en = case when revisado_en is not null then fecha_pago + time '20:00' end where fecha_pago < demo.hoy();
update public.voucher_eventos ev set creado_en = now() - make_interval(hours => (6 * ((select count(*) from public.voucher_eventos z where z.voucher_id = ev.voucher_id and z.id >= ev.id))::integer + (ev.voucher_id::text ~ '^[0-7]')::integer * 26));
update public.vouchers v set creado_en = (select min(creado_en) from public.voucher_eventos where voucher_id = v.id), actualizado_en = (select max(creado_en) from public.voucher_eventos where voucher_id = v.id);
update public.voucher_presupuestos p set creado_en = z.f, enviado_en = case when enviado_en is not null then z.f end from (select voucher_id, min(creado_en) f from public.voucher_eventos where tipo = 'presupuesto' group by 1) z where z.voucher_id = p.voucher_id and p.numero = 1;
update public.pedidos set confirmado_en = now() - interval '1 day' * (numero % 9) - interval '3 hours';
-- Sesiones ya ocurridas: copia de las próximas, cuatro semanas atrás.
insert into public.sesiones (id, serie_id, tipo, categoria_ids, punto_encuentro, descripcion, titulo, inicio, fin, ubicacion_id, entrenador_id, creado_por)
select demo.k('pas:' || id), serie_id, tipo, categoria_ids, punto_encuentro, descripcion, titulo, inicio - interval '28 days', fin - interval '28 days', ubicacion_id, entrenador_id, creado_por
from public.sesiones where serie_id is not null and estado = 'programada' and inicio < now() + interval '28 days';
set session_replication_role = default;
drop schema demo cascade;
