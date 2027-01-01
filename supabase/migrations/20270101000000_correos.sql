-- Correos de la plataforma: una cola con su historial. La base decide a quién se le escribe y crea el
-- enlace en el momento de enviarlo; el servidor solo entrega. Ningún enlace se guarda en claro.

create table public.correos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('invitacion', 'recordatorio', 'contrasena', 'prueba')),
  destino text not null check (destino = lower(destino) and length(destino) between 3 and 254),
  nombre text not null,
  familia_id uuid references public.familias (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  personal jsonb,
  -- Correos del personal: solo los ve la administración general.
  reservado boolean not null default false,
  masivo boolean not null default false,
  clave uuid not null,
  estado text not null default 'en_cola' check (estado in ('en_cola', 'enviando', 'enviado', 'fallido', 'cancelado')),
  intentos integer not null default 0,
  enviar_desde timestamptz not null default now(),
  transporte text,
  motivo text,
  invitacion_id uuid references public.invitaciones (id) on delete set null,
  enlace_id uuid references public.enlaces_contrasena (id) on delete set null,
  creado_por uuid not null references auth.users (id),
  creado_en timestamptz not null default now(),
  tomado_en timestamptz,
  enviado_en timestamptz,
  check ((estado = 'enviado') = (enviado_en is not null)),
  check (case tipo when 'contrasena' then user_id is not null when 'prueba' then true
    else (familia_id is null) <> (personal is null) end),
  unique (clave, destino)
);
-- Un solo correo en camino por persona y asunto, aunque lo pidan dos pantallas a la vez.
create unique index correos_en_camino_idx on public.correos (destino, (tipo in ('invitacion', 'recordatorio')), (tipo = 'contrasena'))
  where estado in ('en_cola', 'enviando');
create index correos_cola_idx on public.correos (enviar_desde) where estado = 'en_cola';
create index correos_enviados_idx on public.correos (transporte, enviado_en) where estado = 'enviado';
create index correos_recientes_idx on public.correos (creado_en desc);
create index correos_destino_idx on public.correos (destino, creado_en desc);
create index correos_familia_idx on public.correos (familia_id);
create index correos_usuario_idx on public.correos (user_id);
create index correos_invitacion_idx on public.correos (invitacion_id);
create index correos_enlace_idx on public.correos (enlace_id);
create index correos_creado_por_idx on public.correos (creado_por);
alter table public.correos enable row level security;
revoke all on public.correos from public, anon, authenticated;

-- Solicitudes públicas («Primera vez» y «Olvidé mi contraseña»): solo resúmenes, para limitar la frecuencia.
create table privado.solicitudes_correo (
  id bigint generated always as identity primary key,
  correo_hash text not null, origen_hash text not null, creado_en timestamptz not null default now());
create index solicitudes_correo_correo_idx on privado.solicitudes_correo (correo_hash, creado_en);
create index solicitudes_correo_origen_idx on privado.solicitudes_correo (origen_hash, creado_en);
create index solicitudes_correo_fecha_idx on privado.solicitudes_correo (creado_en);
alter table privado.solicitudes_correo enable row level security;
revoke all on privado.solicitudes_correo from public, anon, authenticated, service_role;

-- ─── Poner en la cola ──────────────────────────────────────────────────────
create function privado.es_personal(p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.administradores where user_id = p_usuario)
    or exists (select 1 from public.entrenadores where user_id = p_usuario)
    or exists (select 1 from public.mecanicos where user_id = p_usuario)
$$;

-- Repetir la clave, o pedir otro mientras uno va en camino, devuelve el que ya está.
create function privado.encolar_correo(p_clave uuid, p_tipo text, p_destino text, p_nombre text, p_familia uuid, p_usuario uuid,
  p_personal jsonb, p_reservado boolean, p_masivo boolean, p_actor uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_alta boolean := p_tipo in ('invitacion', 'recordatorio');
begin
  if p_clave is null then
    raise exception 'Vuelve a abrir la página e inténtalo de nuevo.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('correo:' || p_destino, 0));
  select c.id into v_id from public.correos c where c.destino = p_destino
    and (c.clave = p_clave or (c.estado in ('en_cola', 'enviando') and (c.tipo in ('invitacion', 'recordatorio')) = v_alta and (c.tipo = 'contrasena') = (p_tipo = 'contrasena')))
    order by c.clave = p_clave desc limit 1;
  if found then
    return v_id;
  end if;
  if exists (select 1 from public.correos c where c.destino = p_destino and c.estado = 'enviado' and c.enviado_en > now() - interval '1 minute'
    and (c.tipo in ('invitacion', 'recordatorio')) = v_alta and (c.tipo = 'contrasena') = (p_tipo = 'contrasena')) then
    raise exception 'Ya se le envió un correo hace un momento.' using errcode = 'P0001';
  end if;
  insert into public.correos (clave, tipo, destino, nombre, familia_id, user_id, personal, reservado, masivo, creado_por)
  values (p_clave, p_tipo, p_destino, p_nombre, p_familia, p_usuario, p_personal, p_reservado, p_masivo, p_actor) returning id into v_id;
  return v_id;
end;
$$;

create function public.admin_enviar_invitacion(p_clave uuid, p_familia uuid, p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_email text := privado.email_normalizado(p_email);
  v_nombre text;
begin
  select nombre into v_nombre from public.familias where id = p_familia and archivado_en is null;
  if not found then
    raise exception 'Elige una familia activa.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Ese correo ya tiene una cuenta. Usa «Cambiar contraseña» si no puede entrar.' using errcode = 'P0001';
  end if;
  return privado.encolar_correo(p_clave, 'invitacion', v_email, v_nombre, p_familia, null, null, false, false, v_actor);
end;
$$;

-- invitar_personal valida el rol, las áreas y los permisos de quien invita.
create function public.enviar_invitacion_personal(p_clave uuid, p_email text, p_personal jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_email text := privado.email_normalizado(p_email);
  v_id uuid;
begin
  select id into v_id from public.correos where clave = p_clave and destino = v_email and creado_por = v_actor;
  if found then
    return v_id;
  end if;
  perform public.invitar_personal(v_email, p_personal);
  return privado.encolar_correo(p_clave, 'invitacion', v_email, btrim(p_personal ->> 'nombre'), null, null, p_personal, true, false, v_actor);
end;
$$;

create function public.admin_enviar_contrasena(p_clave uuid, p_usuario uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_gestion_acceso(p_usuario);
  v_email text;
begin
  select lower(email) into v_email from auth.users where id = p_usuario;
  if v_email is null or v_email like '%@sistema.invalid' then
    raise exception 'No encontramos esa cuenta.' using errcode = 'P0001';
  end if;
  return privado.encolar_correo(p_clave, 'contrasena', v_email, v_email, null, p_usuario, null, privado.es_personal(p_usuario), false, v_actor);
end;
$$;

create function public.general_enviar_prueba(p_clave uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_general();
  v_email text := (select lower(email) from auth.users where id = v_actor);
begin
  perform privado.encolar_correo(p_clave, 'prueba', v_email, 'Prueba', null, v_actor, null, true, false, v_actor);
  return v_email;
end;
$$;

-- ─── Invitar y recordar a todos ────────────────────────────────────────────
-- Una persona está «por invitar» si nunca tuvo enlace, y «por recordar» si su último enlace tiene 48 horas o más.
create function privado.altas_pendientes(p_general boolean)
returns table (destino text, nombre text, familia_id uuid, personal jsonb, situacion text)
language sql stable security definer set search_path = '' as $$
  with cuentas as (
    select coalesce(f.correo, i.email) destino, f.nombre, f.id familia_id, null::jsonb personal,
      case when i.creado_en is null then 'por_invitar' when i.creado_en <= now() - interval '48 hours' then 'por_recordar' else 'esperando' end situacion
    from public.familias f
    left join lateral (select x.email, x.creado_en from public.invitaciones x
      where x.familia_id = f.id and x.usada_en is null and x.cancelada_en is null order by x.creado_en desc limit 1) i on true
    where f.archivado_en is null and not exists (select 1 from public.familia_miembros m
      where m.familia_id = f.id and public.vinculo_vigente(m.vigente_desde, m.revocado_en))
    union all
    select p.* from (
      select distinct on (x.email) x.email, x.personal ->> 'nombre', null::uuid, x.personal,
        case when not exists (select 1 from public.correos c where c.destino = x.email and c.estado = 'enviado' and c.tipo in ('invitacion', 'recordatorio')) then 'por_invitar'
          when x.creado_en <= now() - interval '48 hours' then 'por_recordar' else 'esperando' end
      from public.invitaciones x where p_general and x.personal is not null and x.usada_en is null and x.cancelada_en is null
      order by x.email, x.creado_en desc) p
  )
  select distinct on (c.destino) c.destino, c.nombre, c.familia_id, c.personal, c.situacion
  from cuentas c
  where c.destino is not null
    and not exists (select 1 from auth.users u where lower(u.email) = c.destino)
    and not exists (select 1 from public.correos e where e.destino = c.destino and e.tipo in ('invitacion', 'recordatorio') and e.estado in ('en_cola', 'enviando'))
  order by c.destino, c.personal nulls last, c.nombre
$$;

create function public.admin_invitar_todos(p_clave uuid, p_recordar boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_total integer;
  r record;
begin
  perform pg_advisory_xact_lock(hashtextextended('correos:todos', 0));
  select count(*) into v_total from public.correos where clave = p_clave and creado_por = v_actor;
  if v_total > 0 then
    return v_total;
  end if;
  for r in select * from privado.altas_pendientes(privado.es_general()) where situacion = case when p_recordar then 'por_recordar' else 'por_invitar' end order by nombre loop
    -- Quien recibió uno hace un instante se queda para la siguiente vuelta.
    continue when exists (select 1 from public.correos c where c.destino = r.destino and c.estado = 'enviado' and c.enviado_en > now() - interval '1 minute');
    perform privado.encolar_correo(p_clave, case when p_recordar then 'recordatorio' else 'invitacion' end, r.destino, r.nombre, r.familia_id, null,
      r.personal, r.personal is not null, true, v_actor);
    v_total := v_total + 1;
  end loop;
  if v_total > 0 then
    perform privado.registrar('correo', p_clave, null, case when p_recordar then 'recordar_a_todos' else 'invitar_a_todos' end, jsonb_build_object('correos', v_total), v_actor);
  end if;
  return v_total;
end;
$$;

create function public.admin_correos() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_general boolean;
begin
  perform privado.exigir_administrador();
  v_general := privado.es_general();
  return (select jsonb_build_object(
    'por_invitar', (select count(*) from privado.altas_pendientes(v_general) where situacion = 'por_invitar'),
    'por_recordar', (select count(*) from privado.altas_pendientes(v_general) where situacion = 'por_recordar'),
    'esperando', (select count(*) from privado.altas_pendientes(v_general) where situacion = 'esperando'),
    'en_camino', (select count(*) from public.correos where estado in ('en_cola', 'enviando') and (v_general or not reservado)),
    'fallidos', (select count(*) from public.correos where estado = 'fallido' and creado_en > now() - interval '30 days' and (v_general or not reservado)),
    'ultimas_24_horas', (select count(*) from public.correos where estado = 'enviado' and enviado_en > now() - interval '24 hours'),
    'filas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.creado_en desc, x.nombre), '[]') from (
      select c.id, c.tipo, c.destino, c.nombre, c.familia_id, c.estado, c.intentos, c.motivo, c.creado_en, c.enviar_desde, c.enviado_en
      from public.correos c where v_general or not c.reservado order by c.creado_en desc, c.nombre limit 200) x)));
end;
$$;

-- Con un correo lo vuelve a poner en la cola; sin él, adelanta todo lo que espera turno.
create function public.admin_reintentar_correo(p_correo uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_general boolean;
  v_total integer;
  v public.correos;
begin
  perform privado.exigir_administrador();
  v_general := privado.es_general();
  if p_correo is null then
    update public.correos set enviar_desde = now() where estado = 'en_cola' and enviar_desde > now() and (v_general or not reservado);
    get diagnostics v_total = row_count;
    return v_total;
  end if;
  select * into v from public.correos where id = p_correo and (v_general or not reservado);
  if not found then
    raise exception 'No encontramos ese correo.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('correo:' || v.destino, 0));
  if exists (select 1 from public.correos c where c.destino = v.destino and c.id <> v.id and c.estado in ('en_cola', 'enviando', 'enviado') and c.creado_en > v.creado_en
    and (c.tipo in ('invitacion', 'recordatorio')) = (v.tipo in ('invitacion', 'recordatorio')) and (c.tipo = 'contrasena') = (v.tipo = 'contrasena')) then
    raise exception 'Ya hay un correo más reciente para esa persona.' using errcode = 'P0001';
  end if;
  update public.correos set estado = 'en_cola', intentos = 0, enviar_desde = now(), motivo = null where id = p_correo and estado = 'fallido';
  if not found then
    raise exception 'Ese correo ya no está pendiente de reintento.' using errcode = 'P0001';
  end if;
  return 1;
end;
$$;

-- ─── Solicitudes públicas ──────────────────────────────────────────────────
-- Sirve a «Primera vez» y a «Olvidé mi contraseña». No devuelve nada: quien pregunta no sabe si el correo existe.
create function public.servicio_solicitar_correo(p_email text, p_origen text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_hash text := privado.hash_token('correo:' || v_email);
  v_sistema uuid := (select id from auth.users where email = 'programador-emision@sistema.invalid');
  v_usuario uuid;
  v_familia uuid;
  v_personal jsonb;
  v_nombre text;
begin
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(v_email) > 254 or v_email like '%@sistema.invalid' then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('correo:' || v_email, 0));
  delete from privado.solicitudes_correo where creado_en < now() - interval '2 days';
  if (select count(*) filter (where creado_en > now() - interval '1 minute') >= 1 or count(*) filter (where creado_en > now() - interval '1 hour') >= 3 or count(*) >= 6
        from privado.solicitudes_correo where correo_hash = v_hash and creado_en > now() - interval '1 day')
    or (select count(*) >= 60 from privado.solicitudes_correo where origen_hash = p_origen and creado_en > now() - interval '1 hour')
    or (select count(*) >= 300 from privado.solicitudes_correo where creado_en > now() - interval '1 hour') then
    return;
  end if;
  insert into privado.solicitudes_correo (correo_hash, origen_hash) values (v_hash, p_origen);

  select id into v_usuario from auth.users where lower(email) = v_email;
  if found then
    if not exists (select 1 from public.correos where destino = v_email and tipo = 'contrasena' and estado = 'enviado' and enviado_en > now() - interval '1 minute') then
      perform privado.encolar_correo(gen_random_uuid(), 'contrasena', v_email, v_email, null, v_usuario, null, privado.es_personal(v_usuario), false, v_sistema);
    end if;
    return;
  end if;

  -- Una cuenta con ese correo o, si la invitaron a otro, una invitación reciente que nadie canceló.
  select i.familia_id, i.personal, coalesce(i.personal ->> 'nombre', f.nombre) into v_familia, v_personal, v_nombre
  from public.invitaciones i left join public.familias f on f.id = i.familia_id
  where i.email = v_email and i.usada_en is null and i.cancelada_en is null and i.caduca_en > now() - interval '30 days'
    and (i.familia_id is null or f.archivado_en is null)
  order by i.creado_en desc limit 1;
  if not found then
    select id, nombre into v_familia, v_nombre from public.familias where correo = v_email and archivado_en is null order by creado_en limit 1;
    if not found then
      return;
    end if;
  end if;
  if not exists (select 1 from public.correos where destino = v_email and tipo in ('invitacion', 'recordatorio') and estado = 'enviado' and enviado_en > now() - interval '1 minute') then
    perform privado.encolar_correo(gen_random_uuid(), 'invitacion', v_email, v_nombre, v_familia, null, v_personal, v_personal is not null, false, v_sistema);
  end if;
end;
$$;

-- ─── Entrega ───────────────────────────────────────────────────────────────
-- Toma el siguiente correo, respeta el tope del transporte y crea su enlace. Los envíos a todos dejan
-- libre una parte del tope para que recuperar la contraseña siga funcionando.
create function public.servicio_tomar_correo(p_transporte text, p_dia integer, p_mes integer default null)
returns table (id uuid, tipo text, destino text, nombre text, token text, caduca_en timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v public.correos;
  v_dia integer;
  v_mes integer;
  v_token text;
  v_caduca timestamptz;
  v_enlace uuid;
  v_motivo text;
begin
  perform pg_advisory_xact_lock(hashtextextended('correos:cola', 0));
  update public.correos c set estado = 'fallido', motivo = 'El envío se interrumpió y no sabemos si llegó.'
  where c.estado = 'enviando' and c.tomado_en < now() - interval '10 minutes';
  select count(*) filter (where c.estado = 'enviando' or c.enviado_en > now() - interval '24 hours'), count(*) into v_dia, v_mes from public.correos c
  where c.transporte = p_transporte and (c.estado = 'enviando' or (c.estado = 'enviado' and c.enviado_en > now() - interval '30 days'));
  if v_dia >= p_dia or v_mes >= coalesce(p_mes, v_mes + 1) then
    return;
  end if;
  loop
    select c.* into v from public.correos c
    where c.estado = 'en_cola' and c.enviar_desde <= now() and (not c.masivo or v_dia < p_dia - least(20, p_dia / 5))
    order by c.masivo, c.tipo <> 'contrasena', c.creado_en, c.nombre limit 1 for update skip locked;
    if not found then
      return;
    end if;
    v_motivo := null;
    v_enlace := null;
    v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
    if v.tipo = 'prueba' then
      v_token := null;
      v_caduca := null;
    elsif v.tipo = 'contrasena' then
      v_caduca := now() + interval '48 hours';
      if v.enviar_desde < now() - interval '24 hours' then
        v_motivo := 'La solicitud es de hace más de un día.';
      elsif not exists (select 1 from auth.users u where u.id = v.user_id and lower(u.email) = v.destino) then
        v_motivo := 'La cuenta ya no usa ese correo.';
      else
        insert into public.enlaces_contrasena (user_id, token_hash, creado_por, caduca_en)
        values (v.user_id, privado.hash_token(v_token), v.creado_por, v_caduca) returning enlaces_contrasena.id into v_enlace;
      end if;
    else
      v_caduca := now() + make_interval(days => privado.dias_validez_invitacion());
      if v.familia_id is not null then
        perform 1 from public.familias f where f.id = v.familia_id and f.archivado_en is null for update;
        if not found then
          v_motivo := 'La cuenta está archivada.';
        elsif v.masivo and exists (select 1 from public.familia_miembros m where m.familia_id = v.familia_id and public.vinculo_vigente(m.vigente_desde, m.revocado_en)) then
          v_motivo := 'La cuenta ya tiene acceso.';
        end if;
      end if;
      if v_motivo is null and exists (select 1 from auth.users u where lower(u.email) = v.destino) then
        v_motivo := 'Ese correo ya tiene acceso.';
      end if;
      if v_motivo is null then
        insert into public.invitaciones (familia_id, personal, email, token_hash, creado_por, caduca_en)
        values (v.familia_id, v.personal, v.destino, privado.hash_token(v_token), v.creado_por, v_caduca) returning invitaciones.id into v_enlace;
      end if;
    end if;
    if v_motivo is not null then
      update public.correos c set estado = 'cancelado', motivo = v_motivo where c.id = v.id;
      continue;
    end if;
    update public.correos c set estado = 'enviando', intentos = c.intentos + 1, tomado_en = now(), transporte = p_transporte, motivo = null,
      invitacion_id = case when v.tipo in ('invitacion', 'recordatorio') then v_enlace end, enlace_id = case when v.tipo = 'contrasena' then v_enlace end
    where c.id = v.id;
    return query select v.id, v.tipo, v.destino, v.nombre, v_token, v_caduca;
    return;
  end loop;
end;
$$;

-- p_resultado: enviado | reintentar (fallo pasajero) | pausar (la clave o el tope del transporte) | fallido.
create function public.servicio_confirmar_correo(p_correo uuid, p_resultado text, p_motivo text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.correos;
  v_final text := p_resultado;
begin
  select * into v from public.correos where id = p_correo and estado = 'enviando' for update;
  if not found or p_resultado is null or p_resultado not in ('enviado', 'reintentar', 'pausar', 'fallido') then
    raise exception 'Ese correo no espera confirmación.' using errcode = 'P0001';
  end if;
  if p_resultado = 'enviado' then
    update public.correos set estado = 'enviado', enviado_en = now(), motivo = null where id = v.id;
    -- Solo al salir el nuevo dejan de servir los anteriores.
    if v.invitacion_id is not null then
      update public.invitaciones i set cancelada_en = now() where i.email = v.destino and i.id <> v.invitacion_id
        and i.familia_id is not distinct from v.familia_id and i.usada_en is null and i.cancelada_en is null;
      perform privado.registrar('invitacion', v.invitacion_id, null, 'enviar_invitacion', jsonb_build_object('familia_id', v.familia_id, 'email', v.destino), v.creado_por);
    elsif v.enlace_id is not null then
      update public.enlaces_contrasena e set cancelado_en = now() where e.user_id = v.user_id and e.id <> v.enlace_id and e.usado_en is null and e.cancelado_en is null;
      perform privado.registrar('invitacion', v.enlace_id, null, 'enviar_enlace_contrasena', jsonb_build_object('email', v.destino), v.creado_por);
    end if;
    return;
  end if;
  if p_resultado = 'reintentar' and v.intentos >= 3 then
    v_final := 'fallido';
  end if;
  update public.invitaciones set cancelada_en = now() where id = v.invitacion_id and usada_en is null and cancelada_en is null;
  update public.enlaces_contrasena set cancelado_en = now() where id = v.enlace_id and usado_en is null and cancelado_en is null;
  update public.correos set motivo = left(p_motivo, 300), estado = case v_final when 'fallido' then 'fallido' else 'en_cola' end,
    intentos = case v_final when 'pausar' then greatest(intentos - 1, 0) else intentos end,
    enviar_desde = case v_final when 'pausar' then now() + interval '1 hour' when 'reintentar' then now() + make_interval(mins => 5 * intentos) else enviar_desde end
  where id = v.id;
end;
$$;

revoke all on function privado.es_personal(uuid), privado.encolar_correo(uuid, text, text, text, uuid, uuid, jsonb, boolean, boolean, uuid), privado.altas_pendientes(boolean),
  public.admin_enviar_invitacion(uuid, uuid, text), public.enviar_invitacion_personal(uuid, text, jsonb), public.admin_enviar_contrasena(uuid, uuid),
  public.general_enviar_prueba(uuid), public.admin_invitar_todos(uuid, boolean), public.admin_correos(), public.admin_reintentar_correo(uuid),
  public.servicio_solicitar_correo(text, text), public.servicio_tomar_correo(text, integer, integer), public.servicio_confirmar_correo(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_enviar_invitacion(uuid, uuid, text), public.enviar_invitacion_personal(uuid, text, jsonb), public.admin_enviar_contrasena(uuid, uuid),
  public.general_enviar_prueba(uuid), public.admin_invitar_todos(uuid, boolean), public.admin_correos(), public.admin_reintentar_correo(uuid) to authenticated;
grant execute on function public.servicio_solicitar_correo(text, text), public.servicio_tomar_correo(text, integer, integer), public.servicio_confirmar_correo(uuid, text, text) to service_role;
