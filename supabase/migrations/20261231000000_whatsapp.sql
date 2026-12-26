-- T025: canal oficial de WhatsApp (Cloud API) con reglas configurables, cola
-- persistente, presupuesto preventivo, webhook deduplicado y bot de consultas.
--
-- Modos: `simulacion` (por defecto, nunca usa la red) y `pruebas` (solo el
-- remitente y los destinatarios de prueba de Meta autorizados por variables
-- del servidor). Producción no existe en este esquema: habilitarla exige otra
-- migración y una autorización específica del club.
--
-- Los montos de Meta son fracciones de centavo: tarifas, reservas y consumos se
-- guardan en micro dólares enteros (1 USD = 1.000.000). Alerta y tope del
-- presupuesto se configuran en centavos, como el resto de la aplicación.
--
-- Escriben solo funciones: `admin_wa_*` (administración, con sesión),
-- `familia_wa_*` (representante con sesión) y `servicio_wa_*` (solo el rol de
-- servicio, desde el servidor: webhook, planificador, despacho y bot).

-- ─── Configuración ─────────────────────────────────────────────────────────

create table public.wa_configuracion (
  id boolean primary key default true check (id),
  modo text not null default 'simulacion' check (modo in ('simulacion', 'pruebas')),
  pausada boolean not null default false,
  pausa_motivo text check (pausa_motivo is null or length(pausa_motivo) between 1 and 200),
  alerta_centavos integer not null default 1500 check (alerta_centavos > 0),
  tope_centavos integer not null default 2500 check (tope_centavos > 0),
  retencion_dias integer not null default 90 check (retencion_dias between 7 and 730),
  sesion_minutos integer not null default 10 check (sesion_minutos between 2 and 60),
  numero_visible text check (numero_visible is null or numero_visible ~ '^\+[1-9][0-9]{7,14}$'),
  portal_url text check (portal_url is null or portal_url ~ '^https://[^\s]{3,200}$'),
  metodos_pago text not null default 'Transferencia bancaria: registra el comprobante en el portal de familias. Efectivo: en la oficina del club.'
    check (length(metodos_pago) between 1 and 600),
  version integer not null default 1,
  actualizado_por uuid references auth.users (id),
  actualizado_en timestamptz not null default now(),
  check (alerta_centavos <= tope_centavos),
  check (pausada = (pausa_motivo is not null))
);

insert into public.wa_configuracion default values;

-- Registro de acciones del canal (administración, familias, webhook y servidor).
create table public.wa_auditoria (
  id bigint generated always as identity primary key,
  accion text not null,
  entidad text not null,
  entidad_id text,
  detalle jsonb not null default '{}',
  actor uuid references auth.users (id),
  origen text not null check (origen in ('administracion', 'familia', 'whatsapp', 'servidor')),
  creado_en timestamptz not null default now()
);

create index wa_auditoria_fecha_idx on public.wa_auditoria (creado_en desc, id desc);

-- ─── Contactos, consentimiento y vínculo ───────────────────────────────────

-- Un número confirmado por un representante para su familia. El mismo número
-- puede estar en dos familias (teléfono compartido); el bot lo trata como
-- ambiguo y deriva al portal.
create table public.wa_contactos (
  id uuid primary key default gen_random_uuid(),
  familia_id uuid not null references public.familias (id),
  user_id uuid not null references auth.users (id),
  telefono text not null check (telefono ~ '^\+[1-9][0-9]{7,14}$'),
  estado text not null default 'verificado' check (estado in ('verificado', 'baja')),
  verificado_en timestamptz not null default now(),
  baja_en timestamptz,
  baja_origen text check (baja_origen in ('familia', 'whatsapp', 'administracion')),
  baja_motivo text check (baja_motivo is null or length(baja_motivo) between 1 and 200),
  check ((estado = 'baja') = (baja_en is not null) and (baja_en is null) = (baja_origen is null))
);

create unique index wa_contactos_vigente_idx on public.wa_contactos (familia_id, telefono) where estado = 'verificado';
create index wa_contactos_telefono_idx on public.wa_contactos (telefono) where estado = 'verificado';

-- Consentimiento por contacto y finalidad. Solo se añaden filas: la vigente es
-- la última. La administración puede retirar, nunca otorgar.
create table public.wa_consentimientos (
  id bigint generated always as identity primary key,
  contacto_id uuid not null references public.wa_contactos (id),
  finalidad text not null check (finalidad in ('cobros', 'agenda', 'tienda', 'consultas')),
  otorgado boolean not null,
  origen text not null check (origen in ('portal', 'whatsapp', 'administracion')),
  actor uuid references auth.users (id),
  texto_version text not null check (texto_version ~ '^C[0-9]{1,3}$'),
  registrado_en timestamptz not null default now(),
  check (otorgado = false or origen = 'portal')
);

create index wa_consentimientos_contacto_idx on public.wa_consentimientos (contacto_id, finalidad, id desc);

-- Desafío de un uso para probar el control del número: el portal muestra un
-- código y el representante lo envía desde ese WhatsApp al número del club.
-- Solo se guarda el resumen del código con el teléfono.
create table public.wa_desafios (
  id uuid primary key default gen_random_uuid(),
  familia_id uuid not null references public.familias (id),
  user_id uuid not null references auth.users (id),
  telefono text not null check (telefono ~ '^\+[1-9][0-9]{7,14}$'),
  codigo_hash text not null check (codigo_hash ~ '^[0-9a-f]{64}$'),
  finalidades text[] not null check (cardinality(finalidades) between 1 and 4
    and finalidades <@ array['cobros', 'agenda', 'tienda', 'consultas']),
  creado_en timestamptz not null default now(),
  expira_en timestamptz not null,
  intentos integer not null default 0 check (intentos between 0 and 5),
  usado_en timestamptz,
  anulado_en timestamptz,
  contacto_id uuid references public.wa_contactos (id)
);

create index wa_desafios_telefono_idx on public.wa_desafios (telefono, creado_en desc);
create index wa_desafios_usuario_idx on public.wa_desafios (user_id, creado_en desc);

-- ─── Plantillas ────────────────────────────────────────────────────────────

-- Cada fila es una versión de una plantilla de Meta (`clave` es su nombre en
-- Meta). El estado de aprobación lo registra la administración o la lectura
-- del diagnóstico; los envíos iniciados por el club exigen `aprobada`.
create table public.wa_plantillas (
  id uuid primary key default gen_random_uuid(),
  clave text not null check (clave ~ '^[a-z0-9_]{1,250}$'),
  version integer not null check (version > 0),
  idioma text not null default 'es' check (idioma ~ '^[a-z]{2}(_[A-Z]{2})?$'),
  categoria text not null check (categoria in ('utility', 'marketing', 'authentication')),
  proposito text not null check (proposito in ('cobros', 'pagos', 'agenda', 'tienda', 'prueba')),
  cuerpo text not null check (length(cuerpo) between 1 and 1024),
  variables text[] not null default '{}' check (cardinality(variables) <= 8),
  estado_meta text not null default 'borrador'
    check (estado_meta in ('borrador', 'enviada', 'aprobada', 'rechazada', 'pausada', 'deshabilitada')),
  estado_nota text check (estado_nota is null or length(estado_nota) between 1 and 200),
  estado_cambiado_en timestamptz,
  estado_cambiado_por uuid references auth.users (id),
  archivada_en timestamptz,
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  unique (clave, version)
);

-- ─── Reglas ────────────────────────────────────────────────────────────────

create table public.wa_reglas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 1 and 80),
  proposito text not null check (proposito in ('cobros', 'pagos', 'agenda', 'tienda')),
  estado text not null default 'borrador' check (estado in ('borrador', 'activa', 'pausada', 'archivada')),
  version_actual integer not null default 1,
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table public.wa_regla_versiones (
  regla_id uuid not null references public.wa_reglas (id),
  version integer not null check (version > 0),
  nombre text not null,
  definicion jsonb not null,
  nota text check (nota is null or length(nota) between 1 and 200),
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  primary key (regla_id, version)
);

-- ─── Tarifas y presupuesto ─────────────────────────────────────────────────

-- Tarifa por mercado (prefijo telefónico), categoría y vigencia, con su fuente.
-- No hay tarifas iniciales: un envío sin tarifa vigente se bloquea.
create table public.wa_tarifas (
  id uuid primary key default gen_random_uuid(),
  mercado text not null check (length(mercado) between 1 and 80),
  prefijo text not null check (prefijo ~ '^\+[1-9][0-9]{0,3}$'),
  categoria text not null check (categoria in ('utility', 'marketing', 'authentication', 'service')),
  moneda text not null default 'USD' check (moneda = 'USD'),
  micros bigint not null check (micros between 0 and 10000000),
  franquicia_mensual integer not null default 0 check (franquicia_mensual between 0 and 100000),
  gratis_en_ventana boolean not null default false,
  vigente_desde date not null,
  vigente_hasta date,
  fuente_url text not null check (fuente_url ~ '^https://[^\s]{3,250}$'),
  verificada_en date not null,
  nota text check (nota is null or length(nota) between 1 and 300),
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  check (vigente_hasta is null or vigente_hasta >= vigente_desde)
);

create index wa_tarifas_busqueda_idx on public.wa_tarifas (prefijo, categoria, vigente_desde desc);

-- Una fila por mes (Quito) y tipo de libro: el simulado nunca afecta al real.
create table public.wa_presupuesto (
  mes date not null check (extract(day from mes) = 1),
  simulado boolean not null,
  reservado_micros bigint not null default 0 check (reservado_micros >= 0),
  consumido_micros bigint not null default 0 check (consumido_micros >= 0),
  alerta_en timestamptz,
  tope_alcanzado_en timestamptz,
  primary key (mes, simulado)
);

-- ─── Cola, intentos, estados y entradas ────────────────────────────────────

create table public.wa_envios (
  id uuid primary key default gen_random_uuid(),
  -- canal:tipo:unidad de negocio:destinatario:ocurrencia
  clave text not null unique check (clave like 'whatsapp:%'),
  simulado boolean not null,
  proposito text not null check (proposito in ('cobros', 'pagos', 'agenda', 'tienda', 'consultas', 'prueba')),
  regla_id uuid references public.wa_reglas (id),
  regla_version integer,
  plantilla_id uuid references public.wa_plantillas (id),
  categoria text not null check (categoria in ('utility', 'marketing', 'authentication', 'service')),
  familia_id uuid references public.familias (id),
  contacto_id uuid references public.wa_contactos (id),
  telefono text not null check (telefono ~ '^\+[1-9][0-9]{7,14}$'),
  unidad text not null check (length(unidad) between 1 and 200),
  ocurrencia timestamptz not null,
  referencias uuid[] not null default '{}',
  referencia_inicio timestamptz,
  ventana jsonb not null default '{}',
  programado_para timestamptz not null,
  caduca_en timestamptz not null,
  contenido jsonb not null,
  estado text not null default 'pendiente' check (estado in
    ('pendiente', 'enviando', 'conciliar', 'aceptado', 'enviado', 'entregado', 'leido', 'fallido', 'omitido', 'cancelado')),
  motivo text check (motivo is null or length(motivo) between 1 and 120),
  intentos integer not null default 0 check (intentos between 0 and 10),
  proximo_intento_en timestamptz,
  bloqueado_hasta timestamptz,
  wamid text unique,
  costo_micros bigint check (costo_micros is null or costo_micros >= 0),
  reserva_mes date,
  reserva_estado text check (reserva_estado in ('reservada', 'consumida', 'liberada')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check ((reserva_estado is null) = (reserva_mes is null)),
  check (regla_id is null or proposito in ('cobros', 'pagos', 'agenda', 'tienda'))
);

create index wa_envios_tomar_idx on public.wa_envios (programado_para, id) where estado = 'pendiente';
create index wa_envios_historial_idx on public.wa_envios (creado_en desc, id desc);
create index wa_envios_regla_idx on public.wa_envios (regla_id, unidad, contacto_id);
create index wa_envios_familia_idx on public.wa_envios (familia_id, creado_en desc);
create index wa_envios_vigilancia_idx on public.wa_envios (estado, bloqueado_hasta) where estado in ('enviando', 'conciliar');

create table public.wa_intentos (
  envio_id uuid not null references public.wa_envios (id),
  numero integer not null check (numero > 0),
  iniciado_en timestamptz not null,
  terminado_en timestamptz,
  resultado text check (resultado in ('aceptado', 'transitorio', 'permanente', 'ambiguo', 'vencido')),
  codigo text check (codigo is null or length(codigo) <= 40),
  detalle text check (detalle is null or length(detalle) <= 300),
  http integer,
  primary key (envio_id, numero)
);

-- Estados recibidos del webhook. Un estado repetido no se aplica dos veces y
-- uno sin envío conocido espera a la respuesta del envío (orden distinto).
create table public.wa_estados (
  id bigint generated always as identity primary key,
  wamid text not null check (length(wamid) between 1 and 200),
  estado text not null check (estado in ('sent', 'delivered', 'read', 'failed')),
  ocurrido_en timestamptz not null,
  recibido_en timestamptz not null default now(),
  envio_id uuid references public.wa_envios (id),
  facturable boolean,
  categoria_precio text check (categoria_precio is null or length(categoria_precio) <= 40),
  codigo_error text check (codigo_error is null or length(codigo_error) <= 40),
  aplicado_en timestamptz,
  unique (wamid, estado)
);

create index wa_estados_envio_idx on public.wa_estados (envio_id, ocurrido_en);

-- Mensajes entrantes. No se descargan adjuntos: solo se guarda el tipo.
create table public.wa_entradas (
  id bigint generated always as identity primary key,
  wamid text not null unique check (length(wamid) between 1 and 200),
  telefono text not null check (telefono ~ '^\+[1-9][0-9]{7,14}$'),
  tipo text not null check (length(tipo) between 1 and 40),
  texto text check (texto is null or length(texto) <= 1000),
  respuesta_id text check (respuesta_id is null or length(respuesta_id) <= 200),
  ocurrido_en timestamptz not null,
  recibido_en timestamptz not null default now(),
  procesado_en timestamptz,
  resultado text check (resultado is null or length(resultado) <= 80)
);

create index wa_entradas_telefono_idx on public.wa_entradas (telefono, ocurrido_en desc);

-- Omisiones del planificador (no llegaron a la cola), con su motivo.
create table public.wa_omisiones (
  id bigint generated always as identity primary key,
  regla_id uuid not null references public.wa_reglas (id),
  regla_version integer not null,
  familia_id uuid references public.familias (id),
  contacto_id uuid references public.wa_contactos (id),
  unidad text not null,
  ocurrencia timestamptz not null,
  motivo text not null check (length(motivo) between 1 and 80),
  creado_en timestamptz not null default now()
);

create unique index wa_omisiones_unica_idx on public.wa_omisiones
  (regla_id, coalesce(familia_id, '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(contacto_id, '00000000-0000-0000-0000-000000000000'::uuid), unidad, ocurrencia, motivo);

-- Sesión del bot por número: menú, hijo elegido y caducidad.
create table public.wa_sesiones_bot (
  telefono text primary key check (telefono ~ '^\+[1-9][0-9]{7,14}$'),
  estado jsonb not null default '{}',
  actualizado_en timestamptz not null default now(),
  expira_en timestamptz not null
);

-- ─── Inmutabilidad ─────────────────────────────────────────────────────────

create function privado.wa_solo_agregar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Este registro no se modifica ni se borra.' using errcode = '42501';
end;
$$;

create trigger wa_consentimientos_inmutables before update or delete on public.wa_consentimientos
  for each row execute function privado.wa_solo_agregar();
create trigger wa_regla_versiones_inmutables before update or delete on public.wa_regla_versiones
  for each row execute function privado.wa_solo_agregar();
create trigger wa_auditoria_inmutable before update or delete on public.wa_auditoria
  for each row execute function privado.wa_solo_agregar();

-- ─── Permisos de lectura ───────────────────────────────────────────────────

alter table public.wa_configuracion enable row level security;
alter table public.wa_auditoria enable row level security;
alter table public.wa_contactos enable row level security;
alter table public.wa_consentimientos enable row level security;
alter table public.wa_desafios enable row level security;
alter table public.wa_plantillas enable row level security;
alter table public.wa_reglas enable row level security;
alter table public.wa_regla_versiones enable row level security;
alter table public.wa_tarifas enable row level security;
alter table public.wa_presupuesto enable row level security;
alter table public.wa_envios enable row level security;
alter table public.wa_intentos enable row level security;
alter table public.wa_estados enable row level security;
alter table public.wa_entradas enable row level security;
alter table public.wa_omisiones enable row level security;
alter table public.wa_sesiones_bot enable row level security;

revoke all on public.wa_configuracion, public.wa_auditoria, public.wa_contactos, public.wa_consentimientos,
  public.wa_desafios, public.wa_plantillas, public.wa_reglas, public.wa_regla_versiones, public.wa_tarifas,
  public.wa_presupuesto, public.wa_envios, public.wa_intentos, public.wa_estados, public.wa_entradas,
  public.wa_omisiones, public.wa_sesiones_bot
  from anon, authenticated;

grant select on public.wa_configuracion, public.wa_auditoria, public.wa_contactos, public.wa_consentimientos,
  public.wa_plantillas, public.wa_reglas, public.wa_regla_versiones, public.wa_tarifas, public.wa_presupuesto,
  public.wa_envios, public.wa_intentos, public.wa_estados, public.wa_omisiones
  to authenticated;

create policy "administración lee la configuración" on public.wa_configuracion for select to authenticated
  using (privado.es_administrador());
create policy "administración lee la auditoría" on public.wa_auditoria for select to authenticated
  using (privado.es_administrador());
create policy "administración lee los contactos" on public.wa_contactos for select to authenticated
  using (privado.es_administrador());
create policy "familia lee sus contactos" on public.wa_contactos for select to authenticated
  using (familia_id in (select privado.familias_vigentes_del_usuario()));
create policy "administración lee los consentimientos" on public.wa_consentimientos for select to authenticated
  using (privado.es_administrador());
create policy "familia lee sus consentimientos" on public.wa_consentimientos for select to authenticated
  using (contacto_id in (
    select c.id from public.wa_contactos c where c.familia_id in (select privado.familias_vigentes_del_usuario())
  ));
create policy "administración lee las plantillas" on public.wa_plantillas for select to authenticated
  using (privado.es_administrador());
create policy "administración lee las reglas" on public.wa_reglas for select to authenticated
  using (privado.es_administrador());
create policy "administración lee las versiones" on public.wa_regla_versiones for select to authenticated
  using (privado.es_administrador());
create policy "administración lee las tarifas" on public.wa_tarifas for select to authenticated
  using (privado.es_administrador());
create policy "administración lee el presupuesto" on public.wa_presupuesto for select to authenticated
  using (privado.es_administrador());
create policy "administración lee los envíos" on public.wa_envios for select to authenticated
  using (privado.es_administrador());
create policy "administración lee los intentos" on public.wa_intentos for select to authenticated
  using (privado.es_administrador());
create policy "administración lee los estados" on public.wa_estados for select to authenticated
  using (privado.es_administrador());
create policy "administración lee las omisiones" on public.wa_omisiones for select to authenticated
  using (privado.es_administrador());

-- ─── Utilidades ────────────────────────────────────────────────────────────

create function privado.wa_auditar(p_accion text, p_entidad text, p_entidad_id text, p_detalle jsonb, p_actor uuid, p_origen text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.wa_auditoria (accion, entidad, entidad_id, detalle, actor, origen)
  values (p_accion, p_entidad, p_entidad_id, coalesce(p_detalle, '{}'), p_actor, p_origen)
$$;

create function privado.wa_mes(p_ts timestamptz)
returns date
language sql immutable
set search_path = ''
as $$ select date_trunc('month', p_ts at time zone 'America/Guayaquil')::date $$;

-- Finalidad de consentimiento que exige cada propósito.
create function privado.wa_finalidad(p_proposito text)
returns text
language sql immutable
set search_path = ''
as $$
  select case p_proposito
    when 'cobros' then 'cobros' when 'pagos' then 'cobros'
    when 'agenda' then 'agenda' when 'tienda' then 'tienda'
    when 'consultas' then 'consultas' end
$$;

create function privado.wa_consentido(p_contacto uuid, p_finalidad text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select c.otorgado from public.wa_consentimientos c
    where c.contacto_id = p_contacto and c.finalidad = p_finalidad
    order by c.id desc limit 1
  ), false)
$$;

-- El contacto sigue utilizable: confirmado, familia activa y representante vigente.
create function privado.wa_contacto_vigente(p_contacto uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.wa_contactos c
    join public.familias f on f.id = c.familia_id and f.archivado_en is null
    join public.familia_miembros fm on fm.familia_id = c.familia_id and fm.user_id = c.user_id
      and public.vinculo_vigente(fm.vigente_desde, fm.revocado_en)
    where c.id = p_contacto and c.estado = 'verificado'
  )
$$;

-- Variables que una plantilla puede usar según su propósito. Se minimizan:
-- nombres de pila, importes agregados por familia, sin notas internas.
create function privado.wa_variables_permitidas(p_proposito text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select case p_proposito
    when 'cobros' then array['familia', 'alumnos', 'saldo', 'vence', 'portal']
    when 'pagos' then array['familia', 'importe', 'fecha_pago', 'recibo', 'portal']
    when 'agenda' then array['familia', 'alumnos', 'evento', 'fecha', 'hora', 'lugar']
    when 'tienda' then array['familia', 'pedido', 'total', 'portal']
    else array[]::text[] end
$$;

-- Disparadores admitidos por propósito.
create function privado.wa_disparadores_permitidos(p_proposito text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select case p_proposito
    when 'cobros' then array['fecha', 'recurrencia', 'vencimiento']
    when 'pagos' then array['pago_validado', 'pago_rechazado']
    when 'agenda' then array['fecha', 'recurrencia', 'antes_evento', 'despues_evento', 'evento_cambiado', 'evento_cancelado']
    when 'tienda' then array['pedido_listo']
    else array[]::text[] end
$$;

create function privado.wa_es_uuid(p text)
returns boolean
language sql immutable
set search_path = ''
as $$ select p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' $$;

-- Valida un grupo Y/O de condiciones. Devuelve el número de nodos o lanza un
-- error en español. Solo campos, operadores y valores tipados: nada de SQL.
create function privado.wa_validar_grupo(p jsonb, p_nivel integer, p_disparador text)
returns integer
language plpgsql immutable
set search_path = ''
as $$
declare
  v_elemento jsonb;
  v_nodos integer := 1;
  v_campo text;
  v_op text;
  v_valor jsonb;
begin
  if jsonb_typeof(p) <> 'object' or p->>'tipo' <> 'grupo' or p->>'union' not in ('y', 'o')
     or jsonb_typeof(p->'elementos') <> 'array' then
    raise exception 'La audiencia tiene un grupo mal formado.' using errcode = 'P0001';
  end if;
  if p_nivel > 3 then
    raise exception 'Usa como máximo tres niveles de grupos.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p->'elementos') > 12 then
    raise exception 'Un grupo admite como máximo 12 condiciones.' using errcode = 'P0001';
  end if;
  for v_elemento in select * from jsonb_array_elements(p->'elementos') loop
    if v_elemento->>'tipo' = 'grupo' then
      v_nodos := v_nodos + privado.wa_validar_grupo(v_elemento, p_nivel + 1, p_disparador);
      continue;
    end if;
    if v_elemento->>'tipo' <> 'condicion' then
      raise exception 'La audiencia tiene una condición mal formada.' using errcode = 'P0001';
    end if;
    v_campo := v_elemento->>'campo';
    v_op := v_elemento->>'op';
    v_valor := v_elemento->'valor';
    v_nodos := v_nodos + 1;
    if v_campo in ('familia', 'grupo', 'categoria') then
      if v_op not in ('en', 'no_en') or jsonb_typeof(v_valor) <> 'array' or jsonb_array_length(v_valor) not between 1 and 200
         or exists (select 1 from jsonb_array_elements_text(v_valor) x where not privado.wa_es_uuid(x)) then
        raise exception 'La condición de % necesita una lista válida.', v_campo using errcode = 'P0001';
      end if;
    elsif v_campo = 'deuda' then
      if v_op not in ('mayor_o_igual', 'menor') or jsonb_typeof(v_valor) <> 'number'
         or (v_valor)::numeric <> trunc((v_valor)::numeric) or (v_valor)::numeric not between 0 and 100000000 then
        raise exception 'La condición de deuda necesita un importe entero en centavos.' using errcode = 'P0001';
      end if;
    elsif v_campo = 'mora_dias' then
      if v_op <> 'mayor_o_igual' or jsonb_typeof(v_valor) <> 'number'
         or (v_valor)::numeric <> trunc((v_valor)::numeric) or (v_valor)::numeric not between 0 and 365 then
        raise exception 'La condición de mora necesita días entre 0 y 365.' using errcode = 'P0001';
      end if;
    elsif v_campo = 'tipo_evento' then
      if v_op <> 'es' or v_valor #>> '{}' not in ('partido', 'entrenamiento')
         or p_disparador not in ('antes_evento', 'despues_evento', 'evento_cambiado', 'evento_cancelado') then
        raise exception 'El tipo de evento solo se usa con disparadores de agenda.' using errcode = 'P0001';
      end if;
    else
      raise exception 'Condición desconocida: %.', coalesce(v_campo, 'sin campo') using errcode = 'P0001';
    end if;
  end loop;
  return v_nodos;
end;
$$;

create function privado.wa_es_hora(p text)
returns boolean
language sql immutable
set search_path = ''
as $$ select coalesce(p ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$', false) $$;

create function privado.wa_es_fecha(p text)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
  perform p::date;
  return true;
exception when others then
  return false;
end;
$$;

-- Validación de la definición completa en la base (la interfaz valida antes lo
-- mismo con mensajes por campo). Devuelve la definición normalizada.
create function privado.wa_validar_definicion(p_proposito text, p jsonb)
returns jsonb
language plpgsql immutable
set search_path = ''
as $$
declare
  d jsonb := p->'disparador';
  c jsonb := p->'calendario';
  f jsonb := p->'frecuencia';
  v_tipo text := d->>'tipo';
  v_silencio jsonb;
begin
  if jsonb_typeof(p) <> 'object' or jsonb_typeof(d) <> 'object' or jsonb_typeof(c) <> 'object' or jsonb_typeof(f) <> 'object' then
    raise exception 'La regla está incompleta.' using errcode = 'P0001';
  end if;
  if v_tipo is null or not (v_tipo = any (privado.wa_disparadores_permitidos(p_proposito))) then
    raise exception 'Ese disparador no corresponde al propósito elegido.' using errcode = 'P0001';
  end if;
  if v_tipo = 'fecha' and not (privado.wa_es_fecha(d->>'fecha') and privado.wa_es_hora(d->>'hora')) then
    raise exception 'Indica la fecha y la hora del envío.' using errcode = 'P0001';
  end if;
  if v_tipo = 'recurrencia' and not (privado.wa_es_fecha(d->>'desde') and privado.wa_es_hora(d->>'hora')
     and d->>'unidad' in ('dias', 'semanas', 'meses') and jsonb_typeof(d->'cada') = 'number'
     and (d->>'cada')::numeric between 1 and 12 and (d->>'cada')::numeric = trunc((d->>'cada')::numeric)) then
    raise exception 'La recurrencia necesita inicio, hora y un intervalo de 1 a 12.' using errcode = 'P0001';
  end if;
  if v_tipo in ('antes_evento', 'despues_evento') and not (d->>'unidad' in ('horas', 'dias')
     and jsonb_typeof(d->'cantidad') = 'number' and (d->>'cantidad')::numeric = trunc((d->>'cantidad')::numeric)
     and (d->>'cantidad')::numeric between 1 and case d->>'unidad' when 'horas' then 72 else 30 end) then
    raise exception 'Indica la anticipación: de 1 a 72 horas o de 1 a 30 días.' using errcode = 'P0001';
  end if;
  if v_tipo = 'vencimiento' and not (d->>'momento' in ('antes', 'despues') and jsonb_typeof(d->'dias') = 'number'
     and (d->>'dias')::numeric = trunc((d->>'dias')::numeric) and (d->>'dias')::numeric between 0 and 60) then
    raise exception 'Indica cuántos días antes o después del vencimiento (0 a 60).' using errcode = 'P0001';
  end if;
  if not (privado.wa_es_hora(c->>'hora_desde') and privado.wa_es_hora(c->>'hora_hasta') and c->>'hora_desde' < c->>'hora_hasta') then
    raise exception 'El horario permitido necesita una hora de inicio anterior a la de fin.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(c->'dias') <> 'array' or jsonb_array_length(c->'dias') not between 1 and 7
     or exists (select 1 from jsonb_array_elements_text(c->'dias') x where x !~ '^[1-7]$') then
    raise exception 'Elige al menos un día de la semana.' using errcode = 'P0001';
  end if;
  if (c->>'desde' is not null and not privado.wa_es_fecha(c->>'desde'))
     or (c->>'hasta' is not null and not privado.wa_es_fecha(c->>'hasta'))
     or (c->>'desde' is not null and c->>'hasta' is not null and c->>'desde' > c->>'hasta') then
    raise exception 'Revisa las fechas de inicio y fin de la regla.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(coalesce(c->'silencios', '[]')) <> 'array' or jsonb_array_length(coalesce(c->'silencios', '[]')) > 12 then
    raise exception 'Usa como máximo 12 períodos de silencio.' using errcode = 'P0001';
  end if;
  for v_silencio in select * from jsonb_array_elements(coalesce(c->'silencios', '[]')) loop
    if not (privado.wa_es_fecha(v_silencio->>'desde') and privado.wa_es_fecha(v_silencio->>'hasta')
       and v_silencio->>'desde' <= v_silencio->>'hasta') then
      raise exception 'Cada silencio necesita fechas de inicio y fin.' using errcode = 'P0001';
    end if;
  end loop;
  if not (jsonb_typeof(f->'intervalo_dias') = 'number' and (f->>'intervalo_dias')::numeric between 1 and 60
     and (f->>'intervalo_dias')::numeric = trunc((f->>'intervalo_dias')::numeric)
     and jsonb_typeof(f->'maximo') = 'number' and (f->>'maximo')::numeric between 1 and 5
     and (f->>'maximo')::numeric = trunc((f->>'maximo')::numeric)) then
    raise exception 'La frecuencia necesita un intervalo de 1 a 60 días y un máximo de 1 a 5 envíos.' using errcode = 'P0001';
  end if;
  if (f->>'maximo')::integer > 1 and v_tipo not in ('vencimiento', 'fecha') then
    raise exception 'Solo los recordatorios por fecha o vencimiento se repiten.' using errcode = 'P0001';
  end if;
  if p->>'plantilla' is null or p->>'plantilla' !~ '^[a-z0-9_]{1,250}$' then
    raise exception 'Elige una plantilla.' using errcode = 'P0001';
  end if;
  perform privado.wa_validar_grupo(p->'audiencia', 1, v_tipo);
  if p->'exclusiones' is not null and jsonb_typeof(p->'exclusiones') <> 'null' then
    perform privado.wa_validar_grupo(p->'exclusiones', 1, v_tipo);
  end if;
  return p;
end;
$$;

revoke all on function privado.wa_auditar(text, text, text, jsonb, uuid, text), privado.wa_mes(timestamptz),
  privado.wa_finalidad(text), privado.wa_consentido(uuid, text), privado.wa_contacto_vigente(uuid),
  privado.wa_variables_permitidas(text), privado.wa_disparadores_permitidos(text), privado.wa_es_uuid(text),
  privado.wa_validar_grupo(jsonb, integer, text), privado.wa_es_hora(text), privado.wa_es_fecha(text),
  privado.wa_validar_definicion(text, jsonb)
  from public, anon, authenticated;

-- ─── Configuración y pausa global (administración) ─────────────────────────

create function public.admin_wa_guardar_configuracion(
  p_version integer, p_alerta_centavos integer, p_tope_centavos integer, p_retencion_dias integer,
  p_sesion_minutos integer, p_numero_visible text, p_portal_url text, p_metodos_pago text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_config public.wa_configuracion;
begin
  select * into v_config from public.wa_configuracion for update;
  if v_config.version <> p_version then
    raise exception 'Otra persona cambió la configuración. Recarga la página.' using errcode = 'P0001';
  end if;
  if p_alerta_centavos is null or p_tope_centavos is null or p_alerta_centavos <= 0 or p_alerta_centavos > p_tope_centavos then
    raise exception 'La alerta debe ser mayor que cero y no superar el tope.' using errcode = 'P0001';
  end if;
  update public.wa_configuracion set
    alerta_centavos = p_alerta_centavos, tope_centavos = p_tope_centavos,
    retencion_dias = p_retencion_dias, sesion_minutos = p_sesion_minutos,
    numero_visible = nullif(btrim(coalesce(p_numero_visible, '')), ''),
    portal_url = nullif(btrim(coalesce(p_portal_url, '')), ''),
    metodos_pago = privado.texto_requerido(p_metodos_pago, 'los métodos de pago', 600),
    version = version + 1, actualizado_por = v_actor, actualizado_en = now();
  perform privado.wa_auditar('configurar', 'configuracion', null, jsonb_build_object(
    'alerta_centavos', p_alerta_centavos, 'tope_centavos', p_tope_centavos, 'retencion_dias', p_retencion_dias), v_actor, 'administracion');
  return p_version + 1;
end;
$$;

create function public.admin_wa_pausar(p_pausar boolean, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text;
begin
  if p_pausar then
    v_motivo := privado.texto_requerido(p_motivo, 'el motivo de la pausa', 200);
  end if;
  update public.wa_configuracion set pausada = p_pausar, pausa_motivo = case when p_pausar then v_motivo end,
    version = version + 1, actualizado_por = v_actor, actualizado_en = now();
  perform privado.wa_auditar(case when p_pausar then 'pausar' else 'reanudar' end, 'configuracion', null,
    jsonb_build_object('motivo', v_motivo), v_actor, 'administracion');
end;
$$;

-- Cambia entre simulación y pruebas. El servidor comprueba antes que las
-- variables de prueba existan; aquí solo se registra el cambio.
create function public.admin_wa_cambiar_modo(p_modo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if p_modo not in ('simulacion', 'pruebas') then
    raise exception 'Producción no está habilitada en este entorno.' using errcode = 'P0001';
  end if;
  update public.wa_configuracion set modo = p_modo, version = version + 1, actualizado_por = v_actor, actualizado_en = now();
  perform privado.wa_auditar('cambiar_modo', 'configuracion', null, jsonb_build_object('modo', p_modo), v_actor, 'administracion');
end;
$$;

-- ─── Plantillas (administración) ───────────────────────────────────────────

create function public.admin_wa_guardar_plantilla(
  p_clave text, p_idioma text, p_categoria text, p_proposito text, p_cuerpo text, p_variables text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_version integer;
  v_id uuid;
  v_marcas integer;
begin
  if p_proposito not in ('cobros', 'pagos', 'agenda', 'tienda', 'prueba') then
    raise exception 'Elige el propósito de la plantilla.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_variables, '{}')) v where not (v = any (privado.wa_variables_permitidas(p_proposito)))) then
    raise exception 'La plantilla usa una variable no permitida para ese propósito.' using errcode = 'P0001';
  end if;
  v_marcas := (select count(*) from regexp_matches(coalesce(p_cuerpo, ''), '\{\{[0-9]+\}\}', 'g'));
  if v_marcas <> cardinality(coalesce(p_variables, '{}')) then
    raise exception 'El texto tiene % marcas {{n}} y la plantilla % variables.', v_marcas, cardinality(coalesce(p_variables, '{}'))
      using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_plantilla:' || coalesce(p_clave, '')));
  v_version := coalesce((select max(version) from public.wa_plantillas where clave = p_clave), 0) + 1;
  insert into public.wa_plantillas (clave, version, idioma, categoria, proposito, cuerpo, variables, creado_por)
  values (p_clave, v_version, p_idioma, p_categoria, p_proposito, btrim(p_cuerpo), coalesce(p_variables, '{}'), v_actor)
  returning id into v_id;
  perform privado.wa_auditar('guardar_plantilla', 'plantilla', v_id::text,
    jsonb_build_object('clave', p_clave, 'version', v_version), v_actor, 'administracion');
  return v_id;
exception when check_violation then
  raise exception 'Revisa el nombre (minúsculas, números y _), el idioma y la categoría.' using errcode = 'P0001';
end;
$$;

create function public.admin_wa_estado_plantilla(p_plantilla uuid, p_estado text, p_nota text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if p_estado not in ('borrador', 'enviada', 'aprobada', 'rechazada', 'pausada', 'deshabilitada') then
    raise exception 'Estado de plantilla desconocido.' using errcode = 'P0001';
  end if;
  update public.wa_plantillas set estado_meta = p_estado, estado_nota = nullif(btrim(coalesce(p_nota, '')), ''),
    estado_cambiado_en = now(), estado_cambiado_por = v_actor
  where id = p_plantilla and archivada_en is null;
  if not found then
    raise exception 'No existe esa plantilla.' using errcode = 'P0002';
  end if;
  perform privado.wa_auditar('estado_plantilla', 'plantilla', p_plantilla::text,
    jsonb_build_object('estado', p_estado), v_actor, 'administracion');
end;
$$;

create function public.admin_wa_archivar_plantilla(p_plantilla uuid, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  update public.wa_plantillas set archivada_en = case when p_archivar then now() end where id = p_plantilla;
  if not found then
    raise exception 'No existe esa plantilla.' using errcode = 'P0002';
  end if;
  perform privado.wa_auditar(case when p_archivar then 'archivar_plantilla' else 'restaurar_plantilla' end,
    'plantilla', p_plantilla::text, '{}', v_actor, 'administracion');
end;
$$;

-- Versión vigente de una plantilla para enviar: la más reciente sin archivar.
create function privado.wa_plantilla_vigente(p_clave text)
returns public.wa_plantillas
language sql stable security definer
set search_path = ''
as $$
  select p.* from public.wa_plantillas p
  where p.clave = p_clave and p.archivada_en is null
  order by p.version desc limit 1
$$;

-- ─── Reglas (administración) ───────────────────────────────────────────────

create function privado.wa_exigir_plantilla_para(p_clave text, p_proposito text, p_aprobada boolean)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v public.wa_plantillas := privado.wa_plantilla_vigente(p_clave);
begin
  if v.id is null then
    raise exception 'No existe la plantilla %.', p_clave using errcode = 'P0001';
  end if;
  if v.proposito <> p_proposito then
    raise exception 'La plantilla % es para otro propósito.', p_clave using errcode = 'P0001';
  end if;
  if p_aprobada and v.estado_meta <> 'aprobada' then
    raise exception 'La plantilla % no está aprobada por Meta. Una regla activa solo usa plantillas aprobadas.', p_clave
      using errcode = 'P0001';
  end if;
end;
$$;

create function public.admin_wa_guardar_regla(p_regla uuid, p_version integer, p_nombre text, p_proposito text, p_definicion jsonb, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_regla public.wa_reglas;
  v_nombre text := privado.texto_requerido(p_nombre, 'el nombre de la regla', 80);
  v_definicion jsonb := privado.wa_validar_definicion(p_proposito, p_definicion);
  v_nueva integer;
begin
  perform privado.wa_exigir_plantilla_para(v_definicion->>'plantilla', p_proposito, false);
  if p_regla is null then
    insert into public.wa_reglas (nombre, proposito, creado_por) values (v_nombre, p_proposito, v_actor) returning * into v_regla;
    insert into public.wa_regla_versiones (regla_id, version, nombre, definicion, nota, creado_por)
    values (v_regla.id, 1, v_nombre, v_definicion, nullif(btrim(coalesce(p_nota, '')), ''), v_actor);
    perform privado.wa_auditar('crear_regla', 'regla', v_regla.id::text, jsonb_build_object('version', 1), v_actor, 'administracion');
    return jsonb_build_object('regla', v_regla.id, 'version', 1);
  end if;
  select * into v_regla from public.wa_reglas where id = p_regla for update;
  if v_regla.id is null then
    raise exception 'No existe esa regla.' using errcode = 'P0002';
  end if;
  if v_regla.version_actual <> p_version then
    raise exception 'Otra persona cambió la regla. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_regla.estado = 'archivada' then
    raise exception 'Restaura la regla antes de editarla.' using errcode = 'P0001';
  end if;
  if v_regla.proposito <> p_proposito then
    raise exception 'El propósito de una regla no cambia. Duplica la regla para otro propósito.' using errcode = 'P0001';
  end if;
  if v_regla.estado = 'activa' then
    perform privado.wa_exigir_plantilla_para(v_definicion->>'plantilla', p_proposito, true);
  end if;
  v_nueva := v_regla.version_actual + 1;
  insert into public.wa_regla_versiones (regla_id, version, nombre, definicion, nota, creado_por)
  values (v_regla.id, v_nueva, v_nombre, v_definicion, nullif(btrim(coalesce(p_nota, '')), ''), v_actor);
  update public.wa_reglas set nombre = v_nombre, version_actual = v_nueva, actualizado_en = now() where id = v_regla.id;
  perform privado.wa_auditar('editar_regla', 'regla', v_regla.id::text, jsonb_build_object('version', v_nueva), v_actor, 'administracion');
  return jsonb_build_object('regla', v_regla.id, 'version', v_nueva);
end;
$$;

-- Crea una versión nueva con la definición de una anterior.
create function public.admin_wa_restaurar_version(p_regla uuid, p_version integer, p_desde integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_regla public.wa_reglas;
  v_origen public.wa_regla_versiones;
begin
  select * into v_regla from public.wa_reglas where id = p_regla for update;
  if v_regla.id is null or v_regla.version_actual <> p_version then
    raise exception 'Otra persona cambió la regla. Recarga la página.' using errcode = 'P0001';
  end if;
  if v_regla.estado = 'archivada' then
    raise exception 'Restaura la regla antes de editarla.' using errcode = 'P0001';
  end if;
  select * into v_origen from public.wa_regla_versiones where regla_id = p_regla and version = p_desde;
  if v_origen.regla_id is null or p_desde = v_regla.version_actual then
    raise exception 'Elige una versión anterior.' using errcode = 'P0001';
  end if;
  perform privado.wa_validar_definicion(v_regla.proposito, v_origen.definicion);
  if v_regla.estado = 'activa' then
    perform privado.wa_exigir_plantilla_para(v_origen.definicion->>'plantilla', v_regla.proposito, true);
  end if;
  insert into public.wa_regla_versiones (regla_id, version, nombre, definicion, nota, creado_por)
  values (p_regla, p_version + 1, v_origen.nombre, v_origen.definicion, format('Restaurada desde la versión %s.', p_desde), v_actor);
  update public.wa_reglas set nombre = v_origen.nombre, version_actual = p_version + 1, actualizado_en = now() where id = p_regla;
  perform privado.wa_auditar('restaurar_version', 'regla', p_regla::text,
    jsonb_build_object('desde', p_desde, 'version', p_version + 1), v_actor, 'administracion');
  return p_version + 1;
end;
$$;

create function public.admin_wa_duplicar_regla(p_regla uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_regla public.wa_reglas;
  v_version public.wa_regla_versiones;
  v_nueva uuid;
  v_nombre text;
begin
  select * into v_regla from public.wa_reglas where id = p_regla;
  if v_regla.id is null then
    raise exception 'No existe esa regla.' using errcode = 'P0002';
  end if;
  select * into v_version from public.wa_regla_versiones where regla_id = p_regla and version = v_regla.version_actual;
  v_nombre := left('Copia de ' || v_regla.nombre, 80);
  insert into public.wa_reglas (nombre, proposito, creado_por) values (v_nombre, v_regla.proposito, v_actor) returning id into v_nueva;
  insert into public.wa_regla_versiones (regla_id, version, nombre, definicion, nota, creado_por)
  values (v_nueva, 1, v_nombre, v_version.definicion, format('Duplicada de la versión %s.', v_version.version), v_actor);
  perform privado.wa_auditar('duplicar_regla', 'regla', v_nueva::text, jsonb_build_object('origen', p_regla), v_actor, 'administracion');
  return v_nueva;
end;
$$;

-- activar · pausar · reanudar · archivar · restaurar. Archivar cancela lo pendiente.
create function public.admin_wa_estado_regla(p_regla uuid, p_version integer, p_accion text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_regla public.wa_reglas;
  v_definicion jsonb;
  v_nuevo text;
  v_cancelados integer := 0;
begin
  select * into v_regla from public.wa_reglas where id = p_regla for update;
  if v_regla.id is null then
    raise exception 'No existe esa regla.' using errcode = 'P0002';
  end if;
  if v_regla.version_actual <> p_version then
    raise exception 'Otra persona cambió la regla. Recarga la página.' using errcode = 'P0001';
  end if;
  v_nuevo := case
    when p_accion = 'activar' and v_regla.estado = 'borrador' then 'activa'
    when p_accion = 'pausar' and v_regla.estado = 'activa' then 'pausada'
    when p_accion = 'reanudar' and v_regla.estado = 'pausada' then 'activa'
    when p_accion = 'archivar' and v_regla.estado <> 'archivada' then 'archivada'
    when p_accion = 'restaurar' and v_regla.estado = 'archivada' then 'borrador'
  end;
  if v_nuevo is null then
    raise exception 'Esa acción no corresponde al estado de la regla.' using errcode = 'P0001';
  end if;
  if v_nuevo = 'activa' then
    select definicion into v_definicion from public.wa_regla_versiones where regla_id = p_regla and version = v_regla.version_actual;
    perform privado.wa_exigir_plantilla_para(v_definicion->>'plantilla', v_regla.proposito, true);
  end if;
  if v_nuevo = 'archivada' then
    update public.wa_envios set estado = 'cancelado', motivo = 'regla_archivada', actualizado_en = now()
    where regla_id = p_regla and estado = 'pendiente';
    get diagnostics v_cancelados = row_count;
  end if;
  update public.wa_reglas set estado = v_nuevo, actualizado_en = now() where id = p_regla;
  perform privado.wa_auditar(p_accion || '_regla', 'regla', p_regla::text,
    jsonb_build_object('estado', v_nuevo, 'cancelados', v_cancelados), v_actor, 'administracion');
  return v_nuevo;
end;
$$;

-- ─── Tarifas (administración) ──────────────────────────────────────────────

create function public.admin_wa_guardar_tarifa(
  p_mercado text, p_prefijo text, p_categoria text, p_micros bigint, p_franquicia integer, p_gratis_en_ventana boolean,
  p_desde date, p_hasta date, p_fuente text, p_verificada date, p_nota text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_id uuid;
begin
  if exists (
    select 1 from public.wa_tarifas t
    where t.prefijo = p_prefijo and t.categoria = p_categoria
      and daterange(t.vigente_desde, t.vigente_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
  ) then
    raise exception 'Ya hay una tarifa vigente en esas fechas para ese mercado y categoría. Cierra la anterior primero.'
      using errcode = 'P0001';
  end if;
  insert into public.wa_tarifas (mercado, prefijo, categoria, micros, franquicia_mensual, gratis_en_ventana,
    vigente_desde, vigente_hasta, fuente_url, verificada_en, nota, creado_por)
  values (privado.texto_requerido(p_mercado, 'el mercado', 80), p_prefijo, p_categoria, p_micros, coalesce(p_franquicia, 0),
    coalesce(p_gratis_en_ventana, false), p_desde, p_hasta, p_fuente, p_verificada, nullif(btrim(coalesce(p_nota, '')), ''), v_actor)
  returning id into v_id;
  perform privado.wa_auditar('guardar_tarifa', 'tarifa', v_id::text, jsonb_build_object(
    'prefijo', p_prefijo, 'categoria', p_categoria, 'micros', p_micros, 'fuente', p_fuente), v_actor, 'administracion');
  return v_id;
exception when check_violation then
  raise exception 'Revisa la tarifa: prefijo +NNN, importe hasta USD 10, fuente https y fechas válidas.' using errcode = 'P0001';
end;
$$;

create function public.admin_wa_cerrar_tarifa(p_tarifa uuid, p_hasta date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  update public.wa_tarifas set vigente_hasta = p_hasta
  where id = p_tarifa and (vigente_hasta is null or vigente_hasta > p_hasta) and vigente_desde <= p_hasta;
  if not found then
    raise exception 'La fecha de cierre debe estar dentro de la vigencia de la tarifa.' using errcode = 'P0001';
  end if;
  perform privado.wa_auditar('cerrar_tarifa', 'tarifa', p_tarifa::text, jsonb_build_object('hasta', p_hasta), v_actor, 'administracion');
end;
$$;

-- Coste de un mensaje a un teléfono en una fecha. Null si no hay tarifa.
-- Aplica la franquicia mensual y la gratuidad en ventana solo si la tarifa
-- registrada lo indica con su fuente.
create function privado.wa_costo(p_telefono text, p_categoria text, p_ts timestamptz, p_simulado boolean)
returns bigint
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_tarifa public.wa_tarifas;
  v_dia date := (p_ts at time zone 'America/Guayaquil')::date;
  v_usados integer;
begin
  select t.* into v_tarifa from public.wa_tarifas t
  where p_telefono like t.prefijo || '%' and t.categoria = p_categoria
    and t.vigente_desde <= v_dia and (t.vigente_hasta is null or t.vigente_hasta >= v_dia)
  order by length(t.prefijo) desc, t.vigente_desde desc limit 1;
  if v_tarifa.id is null then
    return null;
  end if;
  if v_tarifa.gratis_en_ventana and exists (
    select 1 from public.wa_entradas e where e.telefono = p_telefono and e.ocurrido_en > p_ts - interval '24 hours'
  ) then
    return 0;
  end if;
  if v_tarifa.franquicia_mensual > 0 then
    select count(*) into v_usados from public.wa_envios e
    where e.simulado = p_simulado and e.categoria = p_categoria and e.reserva_mes = privado.wa_mes(p_ts)
      and e.reserva_estado in ('reservada', 'consumida');
    if v_usados < v_tarifa.franquicia_mensual then
      return 0;
    end if;
  end if;
  return v_tarifa.micros;
end;
$$;

-- Reserva atómica en el libro del mes. Falso si superaría el tope.
create function privado.wa_reservar(p_mes date, p_simulado boolean, p_micros bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fila public.wa_presupuesto;
  v_config public.wa_configuracion;
begin
  select * into v_config from public.wa_configuracion;
  insert into public.wa_presupuesto (mes, simulado) values (p_mes, p_simulado) on conflict do nothing;
  select * into v_fila from public.wa_presupuesto where mes = p_mes and simulado = p_simulado for update;
  if v_fila.reservado_micros + v_fila.consumido_micros + p_micros > v_config.tope_centavos::bigint * 10000 then
    if v_fila.tope_alcanzado_en is null then
      update public.wa_presupuesto set tope_alcanzado_en = now() where mes = p_mes and simulado = p_simulado;
      perform privado.wa_auditar('tope_alcanzado', 'presupuesto', p_mes::text, jsonb_build_object('simulado', p_simulado), null, 'servidor');
    end if;
    return false;
  end if;
  update public.wa_presupuesto set reservado_micros = reservado_micros + p_micros,
    alerta_en = case when alerta_en is null and reservado_micros + consumido_micros + p_micros >= v_config.alerta_centavos::bigint * 10000
      then now() else alerta_en end
  where mes = p_mes and simulado = p_simulado;
  return true;
end;
$$;

-- Pasa la reserva de un envío a consumida o liberada (una sola vez).
create function privado.wa_cerrar_reserva(p_envio uuid, p_consumir boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.wa_envios;
begin
  select * into v from public.wa_envios where id = p_envio for update;
  if v.reserva_estado is distinct from 'reservada' then
    return;
  end if;
  update public.wa_presupuesto set
    reservado_micros = greatest(reservado_micros - v.costo_micros, 0),
    consumido_micros = consumido_micros + case when p_consumir then v.costo_micros else 0 end
  where mes = v.reserva_mes and simulado = v.simulado;
  update public.wa_envios set reserva_estado = case when p_consumir then 'consumida' else 'liberada' end where id = p_envio;
end;
$$;

revoke all on function privado.wa_plantilla_vigente(text), privado.wa_exigir_plantilla_para(text, text, boolean),
  privado.wa_costo(text, text, timestamptz, boolean), privado.wa_reservar(date, boolean, bigint),
  privado.wa_cerrar_reserva(uuid, boolean)
  from public, anon, authenticated;

-- ─── Vínculo del número (familia y servidor) ───────────────────────────────

create function public.familia_wa_crear_desafio(p_familia uuid, p_telefono text, p_finalidades text[], p_codigo_hash text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := (select auth.uid());
  v_expira timestamptz := now() + interval '15 minutes';
begin
  if v_usuario is null or not (p_familia in (select privado.familias_vigentes_de(v_usuario))) then
    raise exception 'No puedes vincular números a esa familia.' using errcode = '42501';
  end if;
  if p_telefono is null or p_telefono !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Escribe el número con código de país, por ejemplo +593 99 123 4567.' using errcode = 'P0001';
  end if;
  if p_finalidades is null or cardinality(p_finalidades) = 0 then
    raise exception 'Elige al menos un tipo de mensaje.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.wa_contactos c where c.familia_id = p_familia and c.telefono = p_telefono and c.estado = 'verificado') then
    raise exception 'Ese número ya está vinculado a tu familia.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_desafio:' || v_usuario::text));
  if (select count(*) from public.wa_desafios d where d.user_id = v_usuario and d.creado_en > now() - interval '1 hour') >= 5 then
    raise exception 'Pediste demasiados códigos. Espera una hora e inténtalo de nuevo.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.wa_desafios d where d.telefono = p_telefono and d.creado_en > now() - interval '24 hours') >= 5 then
    raise exception 'Ese número recibió demasiados códigos hoy. Inténtalo mañana.' using errcode = 'P0001';
  end if;
  update public.wa_desafios set anulado_en = now()
  where user_id = v_usuario and telefono = p_telefono and usado_en is null and anulado_en is null;
  insert into public.wa_desafios (familia_id, user_id, telefono, codigo_hash, finalidades, expira_en)
  values (p_familia, v_usuario, p_telefono, p_codigo_hash, p_finalidades, v_expira);
  perform privado.wa_auditar('pedir_codigo', 'desafio', null, jsonb_build_object('familia', p_familia), v_usuario, 'familia');
  return v_expira;
exception when check_violation then
  raise exception 'Revisa los tipos de mensaje elegidos.' using errcode = 'P0001';
end;
$$;

-- Llega un código desde un número. Si coincide con un desafío vigente de ese
-- número, crea el contacto con los consentimientos pedidos en el portal.
-- Un código equivocado cuenta un intento; al quinto, el desafío se anula.
create function public.servicio_wa_verificar_codigo(p_telefono text, p_codigo_hash text, p_ahora timestamptz default now())
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.wa_desafios;
  v_contacto uuid;
  v_finalidad text;
begin
  select * into v from public.wa_desafios d
  where d.telefono = p_telefono and d.codigo_hash = p_codigo_hash
  order by d.creado_en desc limit 1 for update;
  if v.id is null then
    update public.wa_desafios set intentos = least(intentos + 1, 5),
      anulado_en = case when intentos + 1 >= 5 then p_ahora else anulado_en end
    where telefono = p_telefono and usado_en is null and anulado_en is null and expira_en > p_ahora;
    return 'incorrecto';
  end if;
  if v.usado_en is not null then return 'usado'; end if;
  if v.anulado_en is not null then return 'anulado'; end if;
  if v.expira_en <= p_ahora then return 'vencido'; end if;
  if not (v.familia_id in (select privado.familias_vigentes_de(v.user_id))) then
    update public.wa_desafios set anulado_en = p_ahora where id = v.id;
    return 'sin_vinculo';
  end if;
  select c.id into v_contacto from public.wa_contactos c
  where c.familia_id = v.familia_id and c.telefono = v.telefono and c.estado = 'verificado';
  if v_contacto is null then
    insert into public.wa_contactos (familia_id, user_id, telefono, verificado_en)
    values (v.familia_id, v.user_id, v.telefono, p_ahora) returning id into v_contacto;
  end if;
  foreach v_finalidad in array v.finalidades loop
    insert into public.wa_consentimientos (contacto_id, finalidad, otorgado, origen, actor, texto_version, registrado_en)
    values (v_contacto, v_finalidad, true, 'portal', v.user_id, 'C1', p_ahora);
  end loop;
  update public.wa_desafios set usado_en = p_ahora, contacto_id = v_contacto where id = v.id;
  perform privado.wa_auditar('verificar_numero', 'contacto', v_contacto::text,
    jsonb_build_object('familia', v.familia_id, 'finalidades', v.finalidades), v.user_id, 'whatsapp');
  return 'verificado';
end;
$$;

create function public.familia_wa_consentimiento(p_contacto uuid, p_finalidad text, p_otorgar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := (select auth.uid());
  v public.wa_contactos;
begin
  select * into v from public.wa_contactos where id = p_contacto for update;
  if v.id is null or v_usuario is null or not (v.familia_id in (select privado.familias_vigentes_de(v_usuario))) then
    raise exception 'No existe ese número.' using errcode = 'P0002';
  end if;
  if v.estado <> 'verificado' then
    raise exception 'Ese número está dado de baja. Vincúlalo de nuevo para recibir mensajes.' using errcode = 'P0001';
  end if;
  if p_otorgar and v.user_id <> v_usuario then
    raise exception 'Solo quien vinculó el número puede autorizar nuevos mensajes.' using errcode = '42501';
  end if;
  insert into public.wa_consentimientos (contacto_id, finalidad, otorgado, origen, actor, texto_version)
  values (p_contacto, p_finalidad, p_otorgar, 'portal', v_usuario, 'C1');
  perform privado.wa_auditar(case when p_otorgar then 'otorgar' else 'retirar' end, 'consentimiento', p_contacto::text,
    jsonb_build_object('finalidad', p_finalidad), v_usuario, 'familia');
exception when check_violation then
  raise exception 'Tipo de mensaje desconocido.' using errcode = 'P0001';
end;
$$;

-- Baja inmediata de un contacto: estado baja, consentimientos retirados y
-- envíos pendientes cancelados.
create function privado.wa_dar_baja(p_contacto uuid, p_origen text, p_motivo text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_finalidad text;
begin
  update public.wa_contactos set estado = 'baja', baja_en = now(), baja_origen = p_origen, baja_motivo = p_motivo
  where id = p_contacto and estado = 'verificado';
  if not found then return; end if;
  foreach v_finalidad in array array['cobros', 'agenda', 'tienda', 'consultas'] loop
    if privado.wa_consentido(p_contacto, v_finalidad) then
      insert into public.wa_consentimientos (contacto_id, finalidad, otorgado, origen, actor, texto_version)
      values (p_contacto, v_finalidad, false,
        case p_origen when 'familia' then 'portal' when 'whatsapp' then 'whatsapp' else 'administracion' end, p_actor, 'C1');
    end if;
  end loop;
  update public.wa_envios set estado = 'cancelado', motivo = 'baja', actualizado_en = now()
  where contacto_id = p_contacto and estado = 'pendiente';
  perform privado.wa_auditar('baja', 'contacto', p_contacto::text, jsonb_build_object('origen', p_origen, 'motivo', p_motivo),
    p_actor, case p_origen when 'familia' then 'familia' when 'whatsapp' then 'whatsapp' else 'administracion' end);
end;
$$;

revoke all on function privado.wa_dar_baja(uuid, text, text, uuid) from public, anon, authenticated;

create function public.familia_wa_baja(p_contacto uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := (select auth.uid());
begin
  if v_usuario is null or not exists (
    select 1 from public.wa_contactos c where c.id = p_contacto and c.familia_id in (select privado.familias_vigentes_de(v_usuario))
  ) then
    raise exception 'No existe ese número.' using errcode = 'P0002';
  end if;
  perform privado.wa_dar_baja(p_contacto, 'familia', 'Baja desde el portal.', v_usuario);
end;
$$;

create function public.admin_wa_baja_contacto(p_contacto uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  if not exists (select 1 from public.wa_contactos where id = p_contacto) then
    raise exception 'No existe ese número.' using errcode = 'P0002';
  end if;
  perform privado.wa_dar_baja(p_contacto, 'administracion', privado.texto_requerido(p_motivo, 'el motivo de la baja', 200), v_actor);
end;
$$;

-- «BAJA» desde WhatsApp: da de baja todos los contactos de ese número.
create function public.servicio_wa_baja_telefono(p_telefono text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total integer := 0;
begin
  for v_id in select id from public.wa_contactos where telefono = p_telefono and estado = 'verificado' loop
    perform privado.wa_dar_baja(v_id, 'whatsapp', 'Baja pedida por WhatsApp.', null);
    v_total := v_total + 1;
  end loop;
  return v_total;
end;
$$;

-- ─── Hechos para el planificador ───────────────────────────────────────────

-- Cargos con saldo de la familia: de academia por alumnos vinculados hoy y de
-- tienda por la cuenta. Nunca mezcla cuentas familiares.
create function privado.wa_cargos_pendientes(p_familia uuid)
returns table (cargo_id uuid, alumno_id uuid, vence_el date, saldo integer)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.alumno_id, c.vence_el, (c.importe_centavos - privado.aplicado_a_cargo(c.id))::integer
  from public.cargos c
  where c.anulado_en is null
    and c.importe_centavos > privado.aplicado_a_cargo(c.id)
    and (
      c.familia_id = p_familia
      or c.alumno_id in (
        select fa.alumno_id from public.familia_alumnos fa
        join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
        where fa.familia_id = p_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
      )
    )
$$;

-- Saldo a favor de la cuenta familiar: pagos validados no aplicados.
create function privado.wa_a_favor(p_familia uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(p.importe_centavos - privado.aplicado_de_pago(p.id)), 0)::integer
  from public.pagos p where p.familia_id = p_familia and p.estado = 'validado'
$$;

-- Deuda neta: lo pendiente menos el saldo a favor. Cero si está liquidada o compensada.
create function privado.wa_deuda_neta(p_familia uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select greatest(coalesce((select sum(saldo) from privado.wa_cargos_pendientes(p_familia)), 0) - privado.wa_a_favor(p_familia), 0)::integer
$$;

revoke all on function privado.wa_cargos_pendientes(uuid), privado.wa_a_favor(uuid), privado.wa_deuda_neta(uuid)
  from public, anon, authenticated;

create function public.servicio_wa_hechos(p_desde timestamptz, p_hasta timestamptz)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with fam as (
    select f.id, f.nombre from public.familias f where f.archivado_en is null
  ),
  alumnos as (
    select fa.familia_id, a.id, a.nombres, a.categoria_id,
      coalesce((
        select jsonb_agg(ag.grupo_id) from public.matriculas m
        join public.asignaciones_grupo ag on ag.matricula_id = m.id and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
        where m.alumno_id = a.id and m.fecha_baja is null
      ), '[]') as grupos,
      exists (select 1 from public.matriculas m where m.alumno_id = a.id and m.fecha_baja is null) as matriculado
    from public.familia_alumnos fa
    join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
    where public.vinculo_vigente(fa.vigente_desde, fa.revocado_en) and fa.familia_id in (select id from fam)
  )
  select jsonb_build_object(
    'familias', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'nombre', f.nombre,
        'alumnos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', split_part(a.nombres, ' ', 1),
          'categoria', a.categoria_id, 'grupos', a.grupos) order by a.nombres)
          from alumnos a where a.familia_id = f.id and a.matriculado), '[]'),
        'contactos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'telefono', c.telefono,
          'finalidades', (select coalesce(jsonb_agg(x.f), '[]') from unnest(array['cobros', 'agenda', 'tienda', 'consultas']) x(f)
            where privado.wa_consentido(c.id, x.f))) order by c.verificado_en)
          from public.wa_contactos c where c.familia_id = f.id and privado.wa_contacto_vigente(c.id)), '[]'),
        'cargos', coalesce((select jsonb_agg(jsonb_build_object('id', p.cargo_id, 'alumno', p.alumno_id, 'vence', p.vence_el, 'saldo', p.saldo))
          from privado.wa_cargos_pendientes(f.id) p), '[]'),
        'a_favor', privado.wa_a_favor(f.id),
        'pedidos', coalesce((select jsonb_agg(jsonb_build_object('id', pe.id, 'numero', pe.numero, 'total', pe.total_centavos,
          'confirmado_en', pe.confirmado_en))
          from public.pedidos pe where pe.familia_id = f.id and pe.estado = 'confirmado'
            and pe.confirmado_en between p_desde - interval '2 days' and p_hasta), '[]'),
        'pagos', coalesce((select jsonb_agg(jsonb_build_object('id', pa.id, 'estado', pa.estado, 'revisado_en', pa.revisado_en,
          'importe', coalesce(pa.importe_centavos, pa.importe_declarado_centavos), 'recibo', pa.recibo_numero, 'fecha', pa.fecha_pago))
          from public.pagos pa where pa.familia_id = f.id and pa.estado in ('validado', 'observado')
            and pa.revisado_en between p_desde - interval '2 days' and p_hasta), '[]')
      ) order by f.nombre, f.id)
      from fam f
    ), '[]'),
    'sesiones', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'tipo', s.tipo, 'grupo', s.grupo_id, 'titulo', s.titulo,
        'inicio', s.inicio, 'estado', s.estado, 'version', s.version, 'actualizado_en', s.actualizado_en,
        'lugar', (select c.nombre from public.canchas c where c.id = s.cancha_id),
        'cambios', coalesce((select jsonb_agg(jsonb_build_object('accion', h.accion, 'en', h.creado_en) order by h.id)
          from public.sesion_historial h where h.sesion_id = s.id and h.accion in ('modificar', 'cancelar')
            and h.creado_en between p_desde - interval '2 days' and p_hasta), '[]')
      ) order by s.inicio, s.id)
      from public.sesiones s
      where s.grupo_id is not null
        and (s.inicio between p_desde - interval '2 days' and p_hasta + interval '31 days'
          or s.actualizado_en between p_desde - interval '2 days' and p_hasta)
    ), '[]')
  )
$$;

-- ─── Encolar (planificador) ────────────────────────────────────────────────

-- Recibe envíos y omisiones calculados por el planificador. Comprueba regla,
-- versión, contacto y máximo por ocurrencia; inserta sin duplicar por clave.
create function public.servicio_wa_encolar(p_envios jsonb, p_omisiones jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_config public.wa_configuracion;
  v jsonb;
  v_regla public.wa_reglas;
  v_definicion jsonb;
  v_plantilla public.wa_plantillas;
  v_insertados integer := 0;
  v_duplicados integer := 0;
  v_rechazados integer := 0;
  v_omisiones integer := 0;
  v_existentes integer;
  v_id uuid;
begin
  select * into v_config from public.wa_configuracion;
  for v in select * from jsonb_array_elements(coalesce(p_envios, '[]')) loop
    select * into v_regla from public.wa_reglas where id = (v->>'regla')::uuid for share;
    if v_regla.id is null or v_regla.estado <> 'activa' or v_regla.version_actual <> (v->>'version')::integer then
      v_rechazados := v_rechazados + 1;
      continue;
    end if;
    select definicion into v_definicion from public.wa_regla_versiones where regla_id = v_regla.id and version = v_regla.version_actual;
    v_plantilla := privado.wa_plantilla_vigente(v_definicion->>'plantilla');
    if v_plantilla.id is null or not exists (
      select 1 from public.wa_contactos c where c.id = (v->>'contacto')::uuid and c.familia_id = (v->>'familia')::uuid
        and c.telefono = v->>'telefono' and c.estado = 'verificado'
    ) then
      v_rechazados := v_rechazados + 1;
      continue;
    end if;
    perform pg_advisory_xact_lock(hashtext('wa_ocurrencia:' || v_regla.id || ':' || (v->>'unidad') || ':' || (v->>'contacto')));
    select count(*) into v_existentes from public.wa_envios e
    where e.regla_id = v_regla.id and e.unidad = v->>'unidad' and e.contacto_id = (v->>'contacto')::uuid
      and e.clave <> v->>'clave';
    if v_existentes >= (v_definicion->'frecuencia'->>'maximo')::integer then
      if not exists (select 1 from public.wa_envios where clave = v->>'clave') then
        v_rechazados := v_rechazados + 1;
      else
        v_duplicados := v_duplicados + 1;
      end if;
      continue;
    end if;
    insert into public.wa_envios (clave, simulado, proposito, regla_id, regla_version, plantilla_id, categoria,
      familia_id, contacto_id, telefono, unidad, ocurrencia, referencias, referencia_inicio, ventana,
      programado_para, caduca_en, contenido)
    values (v->>'clave', v_config.modo = 'simulacion', v_regla.proposito, v_regla.id, v_regla.version_actual, v_plantilla.id,
      v_plantilla.categoria, (v->>'familia')::uuid, (v->>'contacto')::uuid, v->>'telefono', v->>'unidad',
      (v->>'ocurrencia')::timestamptz,
      coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(v->'referencias', '[]')) x), '{}'),
      (v->>'referencia_inicio')::timestamptz, coalesce(v->'ventana', '{}'),
      (v->>'programado_para')::timestamptz, (v->>'caduca_en')::timestamptz,
      jsonb_build_object('tipo', 'plantilla', 'variables', coalesce(v->'variables', '{}')))
    on conflict (clave) do nothing
    returning id into v_id;
    if v_id is null then
      v_duplicados := v_duplicados + 1;
    else
      v_insertados := v_insertados + 1;
    end if;
    v_id := null;
  end loop;
  for v in select * from jsonb_array_elements(coalesce(p_omisiones, '[]')) loop
    insert into public.wa_omisiones (regla_id, regla_version, familia_id, contacto_id, unidad, ocurrencia, motivo)
    select (v->>'regla')::uuid, (v->>'version')::integer, (v->>'familia')::uuid, (v->>'contacto')::uuid,
      v->>'unidad', (v->>'ocurrencia')::timestamptz, v->>'motivo'
    where exists (select 1 from public.wa_reglas r where r.id = (v->>'regla')::uuid)
    on conflict do nothing;
    if found then v_omisiones := v_omisiones + 1; end if;
  end loop;
  return jsonb_build_object('insertados', v_insertados, 'duplicados', v_duplicados, 'rechazados', v_rechazados, 'omisiones', v_omisiones);
end;
$$;

-- Claves ya en cola de una regla, para que la simulación cuente duplicados.
create function public.servicio_wa_claves_en_cola(p_regla uuid, p_desde timestamptz, p_hasta timestamptz)
returns setof text
language sql stable security definer
set search_path = ''
as $$
  select e.clave from public.wa_envios e
  where e.regla_id = p_regla and e.ocurrencia between p_desde - interval '62 days' and p_hasta
$$;

-- ─── Despacho ──────────────────────────────────────────────────────────────

-- El instante está dentro de la ventana de la regla (días, horas y silencios de Quito).
create function privado.wa_en_ventana(p_ventana jsonb, p_ts timestamptz)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  v_local timestamp := p_ts at time zone 'America/Guayaquil';
begin
  if p_ventana is null or p_ventana = '{}'::jsonb then
    return true;
  end if;
  if not (extract(isodow from v_local)::text in (select jsonb_array_elements_text(p_ventana->'dias'))) then
    return false;
  end if;
  if v_local::time < (p_ventana->>'hora_desde')::time or v_local::time >= (p_ventana->>'hora_hasta')::time then
    return false;
  end if;
  return not exists (
    select 1 from jsonb_array_elements(coalesce(p_ventana->'silencios', '[]')) s
    where v_local::date between (s->>'desde')::date and (s->>'hasta')::date
  );
end;
$$;

-- Motivo para no enviar ahora (null si se puede). 'esperar' deja el envío pendiente.
create function privado.wa_motivo_omision(e public.wa_envios, p_ahora timestamptz)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_regla public.wa_reglas;
  v_plantilla public.wa_plantillas;
  v_sesion public.sesiones;
begin
  if p_ahora >= e.caduca_en then
    return 'caducado';
  end if;
  if e.regla_id is not null then
    select * into v_regla from public.wa_reglas where id = e.regla_id;
    if v_regla.estado = 'pausada' then return 'esperar'; end if;
    if v_regla.estado <> 'activa' then return 'regla_inactiva'; end if;
  end if;
  if e.contacto_id is not null then
    if not privado.wa_contacto_vigente(e.contacto_id) then return 'contacto_no_vigente'; end if;
    if not privado.wa_consentido(e.contacto_id, privado.wa_finalidad(e.proposito)) then return 'sin_consentimiento'; end if;
  end if;
  if e.plantilla_id is not null then
    select * into v_plantilla from public.wa_plantillas where id = e.plantilla_id;
    if v_plantilla.estado_meta <> 'aprobada' or v_plantilla.archivada_en is not null then return 'plantilla_no_aprobada'; end if;
  end if;
  if e.proposito = 'cobros' then
    if privado.wa_deuda_neta(e.familia_id) = 0 then return 'deuda_saldada'; end if;
    if cardinality(e.referencias) > 0 and not exists (
      select 1 from privado.wa_cargos_pendientes(e.familia_id) p where p.cargo_id = any (e.referencias)
    ) then
      return 'deuda_saldada';
    end if;
  elsif e.proposito = 'agenda' and cardinality(e.referencias) > 0 then
    select * into v_sesion from public.sesiones where id = e.referencias[1];
    if e.unidad like '%:cancelada' then
      if v_sesion.estado <> 'cancelada' then return 'evento_restaurado'; end if;
    else
      if v_sesion.id is null or v_sesion.estado = 'cancelada' then return 'evento_cancelado'; end if;
      if e.referencia_inicio is not null and v_sesion.inicio <> e.referencia_inicio then return 'evento_cambiado'; end if;
      if v_sesion.inicio <= p_ahora and e.unidad not like '%:despues%' and e.unidad not like '%:v%' then return 'evento_pasado'; end if;
    end if;
  elsif e.proposito = 'tienda' and cardinality(e.referencias) > 0 then
    if not exists (select 1 from public.pedidos p where p.id = e.referencias[1] and p.estado = 'confirmado') then
      return 'pedido_no_listo';
    end if;
  elsif e.proposito = 'pagos' and cardinality(e.referencias) > 0 then
    if not exists (select 1 from public.pagos p where p.id = e.referencias[1]
        and p.estado = case when e.unidad like '%:observado' then 'observado' else 'validado' end) then
      return 'pago_cambiado';
    end if;
  end if;
  if not privado.wa_en_ventana(e.ventana, p_ahora) then
    return 'esperar';
  end if;
  return null;
end;
$$;

revoke all on function privado.wa_en_ventana(jsonb, timestamptz), privado.wa_motivo_omision(public.wa_envios, timestamptz)
  from public, anon, authenticated;

-- Vigila los intentos abiertos: un intento sin cierre vence y queda por
-- conciliar (el mensaje pudo salir); una conciliación sin estado del webhook
-- en su plazo vuelve a la cola con espera creciente o falla al agotar intentos.
create function privado.wa_vigilar(p_ahora timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.wa_envios;
begin
  for e in select * from public.wa_envios where estado = 'enviando' and bloqueado_hasta < p_ahora for update skip locked loop
    update public.wa_intentos set terminado_en = p_ahora, resultado = 'vencido', detalle = 'Sin respuesta del servidor en el plazo.'
    where envio_id = e.id and numero = e.intentos and terminado_en is null;
    update public.wa_envios set estado = 'conciliar', motivo = 'sin_respuesta', bloqueado_hasta = null,
      proximo_intento_en = p_ahora + interval '15 minutes', actualizado_en = p_ahora where id = e.id;
  end loop;
  for e in select * from public.wa_envios where estado = 'conciliar' and proximo_intento_en <= p_ahora for update skip locked loop
    perform privado.wa_cerrar_reserva(e.id, false);
    if e.intentos >= 4 then
      update public.wa_envios set estado = 'fallido', motivo = 'sin_confirmacion', actualizado_en = p_ahora where id = e.id;
    else
      update public.wa_envios set estado = 'pendiente', motivo = 'reintento_tras_conciliar',
        reserva_mes = null, reserva_estado = null, costo_micros = null,
        proximo_intento_en = p_ahora + interval '1 minute' * power(4, e.intentos - 1), actualizado_en = p_ahora
      where id = e.id;
    end if;
  end loop;
end;
$$;

revoke all on function privado.wa_vigilar(timestamptz) from public, anon, authenticated;

-- Toma un lote para enviar. Revalida cada envío, reserva su coste y abre un
-- intento. Dos procesos simultáneos se reparten los envíos sin repetirlos.
create function public.servicio_wa_tomar(p_limite integer, p_ahora timestamptz default now())
returns table (envio_id uuid, intento integer, telefono text, proposito text, categoria text, contenido jsonb,
  plantilla jsonb, simulado boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_config public.wa_configuracion;
  e public.wa_envios;
  v_motivo text;
  v_costo bigint;
  v_tomados integer := 0;
  v_simulado boolean;
  v_plantilla public.wa_plantillas;
  v_vistos uuid[] := '{}';
begin
  perform privado.wa_vigilar(p_ahora);
  select * into v_config from public.wa_configuracion;
  if v_config.pausada then
    return;
  end if;
  v_simulado := v_config.modo = 'simulacion';
  -- Bloquea fila a fila: un bucle sobre la consulta leería y bloquearía un
  -- lote entero, que otro proceso saltaría aunque este no fuera a tomarlo.
  loop
    exit when v_tomados >= least(greatest(p_limite, 1), 100);
    select * into e from public.wa_envios w
    where w.estado = 'pendiente' and w.programado_para <= p_ahora
      and (w.proximo_intento_en is null or w.proximo_intento_en <= p_ahora)
      and w.id <> all (v_vistos)
    order by w.programado_para, w.id
    limit 1
    for update skip locked;
    exit when not found;
    v_vistos := v_vistos || e.id;
    v_motivo := privado.wa_motivo_omision(e, p_ahora);
    if v_motivo = 'esperar' then
      continue;
    end if;
    if v_motivo is not null then
      update public.wa_envios set estado = 'omitido', motivo = v_motivo, actualizado_en = p_ahora where id = e.id;
      continue;
    end if;
    -- Un envío planificado en simulación no sale en modo pruebas ni al revés.
    if e.simulado <> v_simulado then
      update public.wa_envios set estado = 'omitido', motivo = 'modo_distinto', actualizado_en = p_ahora where id = e.id;
      continue;
    end if;
    v_costo := privado.wa_costo(e.telefono, e.categoria, p_ahora, e.simulado);
    if v_costo is null then
      update public.wa_envios set estado = 'omitido', motivo = 'tarifa_desconocida', actualizado_en = p_ahora where id = e.id;
      continue;
    end if;
    if not privado.wa_reservar(privado.wa_mes(p_ahora), e.simulado, v_costo) then
      update public.wa_envios set estado = 'omitido', motivo = 'presupuesto_insuficiente', actualizado_en = p_ahora where id = e.id;
      continue;
    end if;
    update public.wa_envios set estado = 'enviando', motivo = null, intentos = intentos + 1,
      bloqueado_hasta = p_ahora + interval '2 minutes', costo_micros = v_costo,
      reserva_mes = privado.wa_mes(p_ahora), reserva_estado = 'reservada', actualizado_en = p_ahora
    where id = e.id;
    insert into public.wa_intentos (envio_id, numero, iniciado_en) values (e.id, e.intentos + 1, p_ahora);
    select * into v_plantilla from public.wa_plantillas where id = e.plantilla_id;
    v_tomados := v_tomados + 1;
    envio_id := e.id;
    intento := e.intentos + 1;
    telefono := e.telefono;
    proposito := e.proposito;
    categoria := e.categoria;
    contenido := e.contenido;
    plantilla := case when v_plantilla.id is null then null else jsonb_build_object(
      'clave', v_plantilla.clave, 'idioma', v_plantilla.idioma, 'cuerpo', v_plantilla.cuerpo, 'variables', to_jsonb(v_plantilla.variables)) end;
    simulado := e.simulado;
    return next;
  end loop;
end;
$$;

-- Aplica a un envío los estados del webhook que llegaron antes que su respuesta.
create function privado.wa_aplicar_estados(p_envio uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.wa_envios;
  s public.wa_estados;
  v_rango integer;
  v_nuevo text;
begin
  select * into e from public.wa_envios where id = p_envio for update;
  if e.wamid is null then return; end if;
  for s in select * from public.wa_estados where wamid = e.wamid and aplicado_en is null order by ocurrido_en, id loop
    v_rango := case e.estado when 'aceptado' then 1 when 'enviado' then 2 when 'entregado' then 3 when 'leido' then 4
      when 'conciliar' then 0 when 'enviando' then 0 when 'fallido' then 5 else 6 end;
    v_nuevo := case s.estado when 'sent' then 'enviado' when 'delivered' then 'entregado' when 'read' then 'leido' else 'fallido' end;
    if s.estado = 'failed' then
      if v_rango < 3 then
        update public.wa_envios set estado = 'fallido', motivo = coalesce('meta_' || s.codigo_error, 'meta_fallido'),
          actualizado_en = now() where id = e.id;
        perform privado.wa_cerrar_reserva(e.id, false);
        e.estado := 'fallido';
      end if;
    elsif (case v_nuevo when 'enviado' then 2 when 'entregado' then 3 else 4 end) > v_rango and v_rango < 5 then
      update public.wa_envios set estado = v_nuevo, motivo = null, bloqueado_hasta = null, actualizado_en = now() where id = e.id;
      e.estado := v_nuevo;
    end if;
    if s.facturable is not null then
      perform privado.wa_cerrar_reserva(e.id, s.facturable);
    elsif s.estado = 'delivered' then
      perform privado.wa_cerrar_reserva(e.id, true);
    end if;
    update public.wa_estados set aplicado_en = now(), envio_id = e.id where id = s.id;
  end loop;
end;
$$;

revoke all on function privado.wa_aplicar_estados(uuid) from public, anon, authenticated;

-- Cierra un intento con el resultado del canal. Un cierre tardío (intento ya
-- vencido o envío en otro estado) se rechaza.
create function public.servicio_wa_resultado(
  p_envio uuid, p_intento integer, p_resultado text, p_wamid text, p_codigo text, p_detalle text, p_http integer,
  p_ahora timestamptz default now())
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.wa_envios;
begin
  if p_resultado not in ('aceptado', 'transitorio', 'permanente', 'ambiguo') then
    raise exception 'Resultado desconocido.' using errcode = 'P0001';
  end if;
  select * into e from public.wa_envios where id = p_envio for update;
  -- Un «aceptado» tardío de un intento vencido resuelve su conciliación: el
  -- mensaje sí salió y no debe repetirse.
  if e.id is not null and e.estado = 'conciliar' and e.intentos = p_intento and p_resultado = 'aceptado' and e.wamid is null then
    update public.wa_intentos set resultado = 'aceptado', codigo = null, detalle = 'Respuesta recibida tarde.', http = p_http
    where envio_id = p_envio and numero = p_intento;
    update public.wa_envios set estado = 'aceptado', wamid = p_wamid, motivo = null, proximo_intento_en = null, actualizado_en = p_ahora
    where id = p_envio;
    perform privado.wa_aplicar_estados(p_envio);
    return 'ok';
  end if;
  if e.id is null or e.estado <> 'enviando' or e.intentos <> p_intento then
    return 'tardio';
  end if;
  update public.wa_intentos set terminado_en = p_ahora, resultado = p_resultado, codigo = left(p_codigo, 40),
    detalle = left(p_detalle, 300), http = p_http
  where envio_id = p_envio and numero = p_intento;
  if p_resultado = 'aceptado' then
    update public.wa_envios set estado = 'aceptado', wamid = p_wamid, bloqueado_hasta = null, motivo = null, actualizado_en = p_ahora
    where id = p_envio;
    perform privado.wa_aplicar_estados(p_envio);
  elsif p_resultado = 'ambiguo' then
    update public.wa_envios set estado = 'conciliar', motivo = coalesce(left(p_codigo, 40), 'respuesta_ambigua'),
      bloqueado_hasta = null, proximo_intento_en = p_ahora + interval '15 minutes', actualizado_en = p_ahora
    where id = p_envio;
  elsif p_resultado = 'transitorio' and e.intentos < 4 then
    perform privado.wa_cerrar_reserva(p_envio, false);
    update public.wa_envios set estado = 'pendiente', motivo = coalesce(left(p_codigo, 40), 'error_transitorio'),
      bloqueado_hasta = null, reserva_mes = null, reserva_estado = null, costo_micros = null,
      proximo_intento_en = p_ahora + interval '1 minute' * power(4, e.intentos - 1), actualizado_en = p_ahora
    where id = p_envio;
  else
    perform privado.wa_cerrar_reserva(p_envio, false);
    update public.wa_envios set estado = 'fallido',
      motivo = coalesce(left(p_codigo, 40), case when p_resultado = 'transitorio' then 'reintentos_agotados' else 'error_permanente' end),
      bloqueado_hasta = null, actualizado_en = p_ahora
    where id = p_envio;
  end if;
  return 'ok';
end;
$$;

-- ─── Webhook ───────────────────────────────────────────────────────────────

-- Registra un estado de Meta. Devuelve 'duplicado' si ya se recibió.
-- `p_envio` llega por `biz_opaque_callback_data` y resuelve las conciliaciones.
create function public.servicio_wa_estado(
  p_wamid text, p_estado text, p_ocurrido timestamptz, p_envio uuid, p_facturable boolean, p_categoria text, p_codigo_error text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  e public.wa_envios;
begin
  insert into public.wa_estados (wamid, estado, ocurrido_en, facturable, categoria_precio, codigo_error)
  values (p_wamid, p_estado, p_ocurrido, p_facturable, left(p_categoria, 40), left(p_codigo_error, 40))
  on conflict (wamid, estado) do nothing
  returning id into v_id;
  if v_id is null then
    return 'duplicado';
  end if;
  select * into e from public.wa_envios where wamid = p_wamid for update;
  if e.id is null and p_envio is not null then
    -- La respuesta del envío no llegó (conciliación) pero Meta sí lo aceptó.
    select * into e from public.wa_envios where id = p_envio and wamid is null for update;
    if e.id is not null then
      update public.wa_intentos set terminado_en = coalesce(terminado_en, now()), resultado = 'aceptado',
        detalle = 'Confirmado por el webhook.'
      where envio_id = e.id and numero = e.intentos and (resultado is null or resultado in ('ambiguo', 'vencido'));
      update public.wa_envios set wamid = p_wamid, estado = 'aceptado', bloqueado_hasta = null, motivo = null,
        proximo_intento_en = null, actualizado_en = now()
      where id = e.id;
    end if;
  end if;
  if e.id is null then
    return 'pendiente';
  end if;
  perform privado.wa_aplicar_estados(e.id);
  return 'aplicado';
end;
$$;

-- Registra una entrada. Falso si ya se había recibido (reenvío de Meta).
create function public.servicio_wa_entrada(
  p_wamid text, p_telefono text, p_tipo text, p_texto text, p_respuesta_id text, p_ocurrido timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into public.wa_entradas (wamid, telefono, tipo, texto, respuesta_id, ocurrido_en)
  values (p_wamid, p_telefono, left(p_tipo, 40), left(p_texto, 1000), left(p_respuesta_id, 200), p_ocurrido)
  on conflict (wamid) do nothing
  returning id into v_id;
  return v_id is not null;
end;
$$;

create function public.servicio_wa_entrada_procesada(p_wamid text, p_resultado text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.wa_entradas set procesado_en = now(), resultado = left(p_resultado, 80) where wamid = p_wamid
$$;

-- ─── Bot ───────────────────────────────────────────────────────────────────

-- Identidad del número en cada consulta: un único contacto confirmado, familia
-- activa, representante vigente y consentimiento de consultas.
create function public.servicio_wa_bot_identidad(p_telefono text)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_familias uuid[];
  v_contacto uuid;
  v_familia uuid;
begin
  select array_agg(distinct c.familia_id) into v_familias
  from public.wa_contactos c where c.telefono = p_telefono and privado.wa_contacto_vigente(c.id);
  if v_familias is null then
    if exists (select 1 from public.wa_contactos c where c.telefono = p_telefono and c.estado = 'baja') then
      return jsonb_build_object('estado', 'baja');
    end if;
    return jsonb_build_object('estado', 'desconocido');
  end if;
  if cardinality(v_familias) > 1 then
    return jsonb_build_object('estado', 'ambiguo');
  end if;
  v_familia := v_familias[1];
  select c.id into v_contacto from public.wa_contactos c
  where c.telefono = p_telefono and c.familia_id = v_familia and privado.wa_contacto_vigente(c.id)
  order by c.verificado_en limit 1;
  if not privado.wa_consentido(v_contacto, 'consultas') then
    return jsonb_build_object('estado', 'sin_consentimiento', 'contacto', v_contacto);
  end if;
  return jsonb_build_object('estado', 'ok', 'contacto', v_contacto, 'familia', v_familia,
    'alumnos', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', split_part(a.nombres, ' ', 1)) order by a.nombres, a.id)
      from public.familia_alumnos fa
      join public.alumnos a on a.id = fa.alumno_id and a.archivado_en is null
      where fa.familia_id = v_familia and public.vinculo_vigente(fa.vigente_desde, fa.revocado_en)
        and exists (select 1 from public.matriculas m where m.alumno_id = a.id and m.fecha_baja is null)
    ), '[]'));
end;
$$;

-- Consulta del bot. Revalida la identidad dentro de la misma llamada y solo
-- devuelve datos agregados o del alumno elegido de esa familia.
create function public.servicio_wa_bot_consulta(p_telefono text, p_tipo text, p_alumno uuid, p_ahora timestamptz default now())
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_identidad jsonb := public.servicio_wa_bot_identidad(p_telefono);
  v_familia uuid;
  v_alumnos uuid[];
begin
  if v_identidad->>'estado' <> 'ok' then
    return jsonb_build_object('estado', v_identidad->>'estado');
  end if;
  v_familia := (v_identidad->>'familia')::uuid;
  v_alumnos := array(select (x->>'id')::uuid from jsonb_array_elements(v_identidad->'alumnos') x);
  if p_alumno is not null and not (p_alumno = any (v_alumnos)) then
    return jsonb_build_object('estado', 'alumno_ajeno');
  end if;
  if p_alumno is not null then
    v_alumnos := array[p_alumno];
  end if;
  return jsonb_build_object('estado', 'ok', 'datos', case p_tipo
    when 'saldo' then jsonb_build_object(
      'pendiente', coalesce((select sum(saldo) from privado.wa_cargos_pendientes(v_familia)), 0),
      'a_favor', privado.wa_a_favor(v_familia),
      'proximo_vencimiento', (select min(vence_el) from privado.wa_cargos_pendientes(v_familia) where vence_el >= (p_ahora at time zone 'America/Guayaquil')::date),
      'vencidos', (select count(*) from privado.wa_cargos_pendientes(v_familia) where vence_el < (p_ahora at time zone 'America/Guayaquil')::date))
    when 'pagos' then coalesce((
      select jsonb_agg(x order by x->>'fecha' desc) from (
        select jsonb_build_object('fecha', p.fecha_pago, 'importe', coalesce(p.importe_centavos, p.importe_declarado_centavos),
          'estado', p.estado, 'recibo', p.recibo_numero) as x
        from public.pagos p where p.familia_id = v_familia and p.estado <> 'anulado'
        order by p.fecha_pago desc, p.registrado_en desc limit 3) t), '[]')
    when 'partidos' then privado.wa_bot_sesiones(v_alumnos, 'partido', p_ahora)
    when 'entrenamientos' then privado.wa_bot_sesiones(v_alumnos, 'entrenamiento', p_ahora)
    when 'asistencia' then coalesce((
      select jsonb_agg(x order by x->>'inicio' desc) from (
        select jsonb_build_object('inicio', s.inicio, 'tipo', s.tipo, 'estado', a.estado) as x
        from public.asistencias a join public.sesiones s on s.id = a.sesion_id
        where a.alumno_id = any (v_alumnos) and s.inicio <= p_ahora
        order by s.inicio desc limit 5) t), '[]')
    when 'metodos' then to_jsonb((select metodos_pago from public.wa_configuracion))
    when 'pedidos' then coalesce((
      select jsonb_agg(jsonb_build_object('numero', p.numero, 'estado', p.estado, 'total', p.total_centavos) order by p.numero desc)
      from public.pedidos p where p.familia_id = v_familia and p.estado = 'confirmado'), '[]')
    end);
end;
$$;

create function privado.wa_bot_sesiones(p_alumnos uuid[], p_tipo text, p_ahora timestamptz)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x->>'inicio'), '[]') from (
    select jsonb_build_object('inicio', s.inicio, 'titulo', s.titulo, 'lugar', c.nombre, 'estado', s.estado) as x
    from public.sesiones s
    left join public.canchas c on c.id = s.cancha_id
    where s.tipo = p_tipo and s.inicio > p_ahora and s.inicio < p_ahora + interval '30 days'
      and s.grupo_id in (
        select ag.grupo_id from public.matriculas m
        join public.asignaciones_grupo ag on ag.matricula_id = m.id and public.vinculo_vigente(ag.vigente_desde, ag.vigente_hasta)
        where m.alumno_id = any (p_alumnos) and m.fecha_baja is null)
    order by s.inicio limit 3) t
$$;

revoke all on function privado.wa_bot_sesiones(uuid[], text, timestamptz) from public, anon, authenticated;

create function public.servicio_wa_bot_sesion(p_telefono text)
returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select s.estado || jsonb_build_object('expira_en', s.expira_en) from public.wa_sesiones_bot s where s.telefono = p_telefono
$$;

create function public.servicio_wa_bot_guardar_sesion(p_telefono text, p_estado jsonb, p_expira timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.wa_sesiones_bot (telefono, estado, actualizado_en, expira_en)
  values (p_telefono, coalesce(p_estado, '{}'), now(), p_expira)
  on conflict (telefono) do update set estado = excluded.estado, actualizado_en = now(), expira_en = excluded.expira_en
$$;

-- Respuesta del bot: se registra en la cola (proposito consultas) con clave
-- derivada de la entrada, de modo que un reenvío del webhook no responde dos veces.
create function public.servicio_wa_respuesta(p_clave text, p_telefono text, p_contacto uuid, p_familia uuid, p_contenido jsonb,
  p_ahora timestamptz default now())
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_config public.wa_configuracion;
  v_id uuid;
begin
  select * into v_config from public.wa_configuracion;
  insert into public.wa_envios (clave, simulado, proposito, categoria, familia_id, contacto_id, telefono, unidad, ocurrencia,
    programado_para, caduca_en, contenido)
  values (p_clave, v_config.modo = 'simulacion', 'consultas', 'service', p_familia, p_contacto, p_telefono,
    split_part(p_clave, ':', 3) || ':' || split_part(p_clave, ':', 4), p_ahora, p_ahora, p_ahora + interval '23 hours', p_contenido)
  on conflict (clave) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

-- ─── Retención ─────────────────────────────────────────────────────────────

-- Borra o vacía lo que ya no se necesita según la retención configurada.
-- Conserva envíos, intentos y auditoría (sin variables ni textos).
create function public.servicio_wa_depurar(p_ahora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite timestamptz := p_ahora - make_interval(days => (select retencion_dias from public.wa_configuracion));
  v_entradas integer;
  v_envios integer;
  v_desafios integer;
  v_sesiones integer;
begin
  update public.wa_entradas set texto = null, respuesta_id = null where recibido_en < v_limite and texto is not null;
  get diagnostics v_entradas = row_count;
  update public.wa_envios set contenido = jsonb_build_object('tipo', contenido->>'tipo', 'depurado', true)
  where creado_en < v_limite and not (contenido ? 'depurado') and estado in ('aceptado', 'enviado', 'entregado', 'leido', 'fallido', 'omitido', 'cancelado');
  get diagnostics v_envios = row_count;
  delete from public.wa_desafios where creado_en < p_ahora - interval '2 days' and contacto_id is null;
  get diagnostics v_desafios = row_count;
  delete from public.wa_sesiones_bot where expira_en < p_ahora - interval '1 day';
  get diagnostics v_sesiones = row_count;
  return jsonb_build_object('entradas', v_entradas, 'envios', v_envios, 'desafios', v_desafios, 'sesiones', v_sesiones);
end;
$$;

-- ─── Administración: cola e historial ──────────────────────────────────────

create function public.admin_wa_cancelar_envio(p_envio uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
  v_motivo text := privado.texto_requerido(p_motivo, 'el motivo', 120);
begin
  update public.wa_envios set estado = 'cancelado', motivo = v_motivo, actualizado_en = now()
  where id = p_envio and estado = 'pendiente';
  if not found then
    raise exception 'Solo se cancela un envío pendiente.' using errcode = 'P0001';
  end if;
  perform privado.wa_auditar('cancelar_envio', 'envio', p_envio::text, jsonb_build_object('motivo', v_motivo), v_actor, 'administracion');
end;
$$;

-- Un envío fallido u omitido por presupuesto o tarifa vuelve a la cola una vez más.
create function public.admin_wa_reintentar_envio(p_envio uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.exigir_administrador();
begin
  update public.wa_envios set estado = 'pendiente', motivo = 'reintento_manual', proximo_intento_en = null,
    reserva_mes = null, reserva_estado = null, costo_micros = null, actualizado_en = now()
  where id = p_envio and now() < caduca_en and intentos < 10
    and (estado = 'fallido' or (estado = 'omitido' and motivo in ('tarifa_desconocida', 'presupuesto_insuficiente', 'plantilla_no_aprobada')));
  if not found then
    raise exception 'Ese envío no se puede reintentar.' using errcode = 'P0001';
  end if;
  perform privado.wa_auditar('reintentar_envio', 'envio', p_envio::text, '{}', v_actor, 'administracion');
end;
$$;

create function public.admin_wa_historial(
  p_estado text, p_proposito text, p_regla uuid, p_texto text, p_desde date, p_hasta date, p_pagina integer, p_por_pagina integer)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_tamano integer := least(greatest(coalesce(p_por_pagina, 25), 1), 100);
  v_pagina integer := greatest(coalesce(p_pagina, 1), 1);
  v_texto text := nullif(btrim(coalesce(p_texto, '')), '');
begin
  perform privado.exigir_administrador();
  return (
    with filtrados as (
      select e.*, f.nombre as familia, r.nombre as regla
      from public.wa_envios e
      left join public.familias f on f.id = e.familia_id
      left join public.wa_reglas r on r.id = e.regla_id
      where (p_estado is null or e.estado = p_estado)
        and (p_proposito is null or e.proposito = p_proposito)
        and (p_regla is null or e.regla_id = p_regla)
        and (p_desde is null or (e.creado_en at time zone 'America/Guayaquil')::date >= p_desde)
        and (p_hasta is null or (e.creado_en at time zone 'America/Guayaquil')::date <= p_hasta)
        and (v_texto is null or f.nombre ilike '%' || v_texto || '%' or e.telefono like '%' || v_texto || '%'
          or r.nombre ilike '%' || v_texto || '%')
    )
    select jsonb_build_object(
      'total', (select count(*) from filtrados),
      'filas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'creado_en', x.creado_en, 'programado_para', x.programado_para, 'estado', x.estado, 'motivo', x.motivo,
          'proposito', x.proposito, 'familia', x.familia, 'regla', x.regla, 'telefono', x.telefono, 'simulado', x.simulado,
          'intentos', x.intentos, 'costo_micros', x.costo_micros, 'reserva_estado', x.reserva_estado, 'unidad', x.unidad,
          'detalle_intentos', coalesce((select jsonb_agg(jsonb_build_object('numero', i.numero, 'iniciado_en', i.iniciado_en,
            'resultado', i.resultado, 'codigo', i.codigo, 'detalle', i.detalle) order by i.numero)
            from public.wa_intentos i where i.envio_id = x.id), '[]'),
          'estados', coalesce((select jsonb_agg(jsonb_build_object('estado', s.estado, 'en', s.ocurrido_en, 'codigo', s.codigo_error)
            order by s.ocurrido_en) from public.wa_estados s where s.envio_id = x.id), '[]')
        ) order by x.creado_en desc, x.id desc)
        from (select * from filtrados order by creado_en desc, id desc offset (v_pagina - 1) * v_tamano limit v_tamano) x
      ), '[]'),
      'por_estado', coalesce((select jsonb_object_agg(estado, n) from (
        select e.estado, count(*) as n from public.wa_envios e group by e.estado) t), '{}')
    )
  );
end;
$$;

-- ─── Permisos de ejecución ─────────────────────────────────────────────────

revoke all on function
  public.admin_wa_guardar_configuracion(integer, integer, integer, integer, integer, text, text, text),
  public.admin_wa_pausar(boolean, text), public.admin_wa_cambiar_modo(text),
  public.admin_wa_guardar_plantilla(text, text, text, text, text, text[]),
  public.admin_wa_estado_plantilla(uuid, text, text), public.admin_wa_archivar_plantilla(uuid, boolean),
  public.admin_wa_guardar_regla(uuid, integer, text, text, jsonb, text),
  public.admin_wa_restaurar_version(uuid, integer, integer), public.admin_wa_duplicar_regla(uuid),
  public.admin_wa_estado_regla(uuid, integer, text),
  public.admin_wa_guardar_tarifa(text, text, text, bigint, integer, boolean, date, date, text, date, text),
  public.admin_wa_cerrar_tarifa(uuid, date), public.admin_wa_baja_contacto(uuid, text),
  public.admin_wa_cancelar_envio(uuid, text), public.admin_wa_reintentar_envio(uuid),
  public.admin_wa_historial(text, text, uuid, text, date, date, integer, integer),
  public.familia_wa_crear_desafio(uuid, text, text[], text), public.familia_wa_consentimiento(uuid, text, boolean),
  public.familia_wa_baja(uuid)
  from public, anon;

grant execute on function
  public.admin_wa_guardar_configuracion(integer, integer, integer, integer, integer, text, text, text),
  public.admin_wa_pausar(boolean, text), public.admin_wa_cambiar_modo(text),
  public.admin_wa_guardar_plantilla(text, text, text, text, text, text[]),
  public.admin_wa_estado_plantilla(uuid, text, text), public.admin_wa_archivar_plantilla(uuid, boolean),
  public.admin_wa_guardar_regla(uuid, integer, text, text, jsonb, text),
  public.admin_wa_restaurar_version(uuid, integer, integer), public.admin_wa_duplicar_regla(uuid),
  public.admin_wa_estado_regla(uuid, integer, text),
  public.admin_wa_guardar_tarifa(text, text, text, bigint, integer, boolean, date, date, text, date, text),
  public.admin_wa_cerrar_tarifa(uuid, date), public.admin_wa_baja_contacto(uuid, text),
  public.admin_wa_cancelar_envio(uuid, text), public.admin_wa_reintentar_envio(uuid),
  public.admin_wa_historial(text, text, uuid, text, date, date, integer, integer),
  public.familia_wa_crear_desafio(uuid, text, text[], text), public.familia_wa_consentimiento(uuid, text, boolean),
  public.familia_wa_baja(uuid)
  to authenticated;

-- Las funciones de servicio solo las usa el servidor con la clave privilegiada.
revoke all on function
  public.servicio_wa_verificar_codigo(text, text, timestamptz), public.servicio_wa_baja_telefono(text),
  public.servicio_wa_hechos(timestamptz, timestamptz), public.servicio_wa_encolar(jsonb, jsonb),
  public.servicio_wa_claves_en_cola(uuid, timestamptz, timestamptz),
  public.servicio_wa_tomar(integer, timestamptz),
  public.servicio_wa_resultado(uuid, integer, text, text, text, text, integer, timestamptz),
  public.servicio_wa_estado(text, text, timestamptz, uuid, boolean, text, text),
  public.servicio_wa_entrada(text, text, text, text, text, timestamptz), public.servicio_wa_entrada_procesada(text, text),
  public.servicio_wa_bot_identidad(text), public.servicio_wa_bot_consulta(text, text, uuid, timestamptz),
  public.servicio_wa_bot_sesion(text), public.servicio_wa_bot_guardar_sesion(text, jsonb, timestamptz),
  public.servicio_wa_respuesta(text, text, uuid, uuid, jsonb, timestamptz), public.servicio_wa_depurar(timestamptz)
  from public, anon, authenticated;

grant execute on function
  public.servicio_wa_verificar_codigo(text, text, timestamptz), public.servicio_wa_baja_telefono(text),
  public.servicio_wa_hechos(timestamptz, timestamptz), public.servicio_wa_encolar(jsonb, jsonb),
  public.servicio_wa_claves_en_cola(uuid, timestamptz, timestamptz),
  public.servicio_wa_tomar(integer, timestamptz),
  public.servicio_wa_resultado(uuid, integer, text, text, text, text, integer, timestamptz),
  public.servicio_wa_estado(text, text, timestamptz, uuid, boolean, text, text),
  public.servicio_wa_entrada(text, text, text, text, text, timestamptz), public.servicio_wa_entrada_procesada(text, text),
  public.servicio_wa_bot_identidad(text), public.servicio_wa_bot_consulta(text, text, uuid, timestamptz),
  public.servicio_wa_bot_sesion(text), public.servicio_wa_bot_guardar_sesion(text, jsonb, timestamptz),
  public.servicio_wa_respuesta(text, text, uuid, uuid, jsonb, timestamptz), public.servicio_wa_depurar(timestamptz)
  to service_role;

-- Plantillas de ejemplo en borrador: textos editables, sin aprobación de Meta.
insert into public.wa_plantillas (clave, version, idioma, categoria, proposito, cuerpo, variables) values
  ('leones_saldo_pendiente', 1, 'es', 'utility', 'cobros',
   'Hola, {{1}}. La cuenta de {{2}} tiene un saldo pendiente de {{3}} con vencimiento el {{4}}. Puedes revisarlo y pagar desde el portal de familias.',
   array['familia', 'alumnos', 'saldo', 'vence']),
  ('leones_proximo_evento', 1, 'es', 'utility', 'agenda',
   'Hola, {{1}}. Recordatorio: {{2}} tiene {{3}} el {{4}} a las {{5}} en {{6}}.',
   array['familia', 'alumnos', 'evento', 'fecha', 'hora', 'lugar']),
  ('leones_pago_validado', 1, 'es', 'utility', 'pagos',
   'Hola, {{1}}. Validamos tu pago de {{2}} del {{3}}. Recibo n.º {{4}}.',
   array['familia', 'importe', 'fecha_pago', 'recibo']),
  ('leones_pedido_listo', 1, 'es', 'utility', 'tienda',
   'Hola, {{1}}. Tu pedido {{2}} por {{3}} está listo para retirar en la oficina del club.',
   array['familia', 'pedido', 'total']);
