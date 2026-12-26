-- HOPE TEAM V2 · Esquema, tablas y secuencias
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

create extension if not exists btree_gist with schema extensions;
create schema if not exists privado;

CREATE FUNCTION privado.texto_busqueda(texto text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO ''
    AS $$
  select lower(btrim(regexp_replace(
    translate(texto,
      'ÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇÝáàâäãåéèêëíìîïóòôöõúùûüñçýÿ',
      'AAAAAAEEEEIIIIOOOOOUUUUNCYaaaaaaeeeeiiiiooooouuuuncyy'),
    '\s+', ' ', 'g')))
$$;

CREATE FUNCTION privado.normalizar_referencia(p_referencia text) RETURNS text LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select nullif(upper(regexp_replace(coalesce(p_referencia, ''), '[^0-9A-Za-z]', '', 'g')), '') $$;

CREATE FUNCTION public.vinculo_vigente(desde timestamp with time zone, hasta timestamp with time zone) RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select desde <= now() and (hasta is null or hasta > now()) $$;

CREATE FUNCTION privado.siguiente_numero(p_clave text) RETURNS integer LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$ update privado.contadores set valor = valor + 1 where clave = p_clave returning valor $$;

CREATE FUNCTION privado.siguiente_matricula() RETURNS text LANGUAGE sql VOLATILE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select 'HOPE-' || lpad(privado.siguiente_numero('matricula')::text, 4, '0')
$$;

-- Áreas financieras: cada obligación y cada peso pertenecen a una, sin excepción.
create table public.areas_financieras (
  id uuid primary key default gen_random_uuid(),
  clave text not null unique check (clave ~ '^[a-z_]{2,20}$'),
  nombre text not null check (length(nombre) between 1 and 60),
  responsable text not null check (length(responsable) between 1 and 60),
  instrucciones_pago text check (length(instrucciones_pago) <= 600),
  bloquea_vencidos boolean not null default true,
  orden integer not null default 0
);
-- Qué área responde por cada módulo. Cambiarlo es configuración, no código.
create table public.modulos_area (
  modulo text primary key check (modulo in ('academia', 'tienda', 'taller')),
  area_id uuid not null references public.areas_financieras (id)
);



CREATE TABLE public.albumes (
    id uuid NOT NULL,
    titulo text NOT NULL,
    fecha_evento date NOT NULL,
    descripcion text,
    portada_id uuid,
    audiencia text,
    audiencia_categoria_id uuid,
    estado text DEFAULT 'borrador'::text NOT NULL,
    publicacion_id uuid,
    archivado_en timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_por uuid,
    actualizado_en timestamp with time zone,
    CONSTRAINT albumes_audiencia_check CHECK ((audiencia = ANY (ARRAY['academia'::text, 'categoria'::text, 'familias'::text]))),
    CONSTRAINT albumes_check CHECK (((audiencia = 'categoria'::text) = (audiencia_categoria_id IS NOT NULL))),
    CONSTRAINT albumes_check1 CHECK (((estado = 'publicado'::text) = (publicacion_id IS NOT NULL))),
    CONSTRAINT albumes_check2 CHECK (((archivado_en IS NULL) OR (estado <> 'publicado'::text))),
    CONSTRAINT albumes_descripcion_check CHECK (((descripcion IS NULL) OR ((length(descripcion) >= 1) AND (length(descripcion) <= 1000)))),
    CONSTRAINT albumes_estado_check CHECK ((estado = ANY (ARRAY['borrador'::text, 'publicado'::text, 'retirado'::text]))),
    CONSTRAINT albumes_titulo_check CHECK (((length(titulo) >= 1) AND (length(titulo) <= 120)))
);

CREATE TABLE public.alumnos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombres text NOT NULL,
    apellidos text NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    categoria_id uuid NOT NULL,
    actualizado_en timestamp with time zone,
    busqueda text GENERATED ALWAYS AS (privado.texto_busqueda(((nombres || ' '::text) || apellidos))) STORED,
    matricula text DEFAULT privado.siguiente_matricula() NOT NULL,
    estado text DEFAULT 'activo'::text NOT NULL,
    CONSTRAINT alumnos_estado_check CHECK (estado IN ('activo', 'suspendido', 'baja')),
    CONSTRAINT alumnos_apellidos_check CHECK ((length(TRIM(BOTH FROM apellidos)) > 0)),
    CONSTRAINT alumnos_nombres_check CHECK ((length(TRIM(BOTH FROM nombres)) > 0))
);

CREATE TABLE public.operaciones_saldo (
    clave_operacion uuid NOT NULL,
    cargo_id uuid NOT NULL,
    familia_id uuid,
    estado text NOT NULL,
    aplicado_centavos integer NOT NULL,
    pendiente_centavos integer NOT NULL,
    motivo text,
    detalle jsonb DEFAULT '[]'::jsonb NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    area_id uuid NOT NULL,
    CONSTRAINT operaciones_saldo_aplicado_centavos_check CHECK ((aplicado_centavos >= 0)),
    CONSTRAINT operaciones_saldo_check CHECK (((estado = 'revision'::text) = (motivo IS NOT NULL))),
    CONSTRAINT operaciones_saldo_check1 CHECK (((estado = 'revision'::text) = (familia_id IS NULL))),
    CONSTRAINT operaciones_saldo_detalle_check CHECK ((jsonb_typeof(detalle) = 'array'::text)),
    CONSTRAINT operaciones_saldo_estado_check CHECK ((estado = ANY (ARRAY['aplicado'::text, 'parcial'::text, 'sin_saldo'::text, 'pagado'::text, 'revision'::text]))),
    CONSTRAINT operaciones_saldo_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 300)))),
    CONSTRAINT operaciones_saldo_pendiente_centavos_check CHECK ((pendiente_centavos >= 0))
);

CREATE TABLE public.pagos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    familia_id uuid NOT NULL,
    origen text NOT NULL,
    medio text NOT NULL,
    importe_declarado_centavos integer NOT NULL,
    importe_centavos integer,
    moneda text DEFAULT 'MXN'::text NOT NULL,
    fecha_pago date NOT NULL,
    referencia text,
    estado text NOT NULL,
    observacion text,
    ruta text,
    nombre_original text,
    huella_archivo text,
    tipo_mime text,
    tamano_bytes bigint,
    registrado_por uuid NOT NULL,
    registrado_en timestamp with time zone DEFAULT now() NOT NULL,
    revisado_por uuid,
    revisado_en timestamp with time zone,
    recibo_numero integer,
    clave_operacion uuid NOT NULL,
    referencia_normalizada text GENERATED ALWAYS AS (privado.normalizar_referencia(referencia)) STORED,
    anulado_en timestamp with time zone,
    anulado_por uuid,
    motivo_anulacion text,
    clave_anulacion uuid,
    vinculado_a uuid,
    area_id uuid NOT NULL,
    CONSTRAINT pagos_anulado_check CHECK ((((estado = 'anulado'::text) = (anulado_en IS NOT NULL)) AND ((anulado_en IS NULL) = (anulado_por IS NULL)) AND ((anulado_en IS NULL) = (motivo_anulacion IS NULL)) AND ((anulado_en IS NULL) = (clave_anulacion IS NULL)))),
    CONSTRAINT pagos_check CHECK ((((ruta IS NULL) = (nombre_original IS NULL)) AND ((ruta IS NULL) = (tipo_mime IS NULL)) AND ((ruta IS NULL) = (tamano_bytes IS NULL)))),
    CONSTRAINT pagos_check1 CHECK (((origen = 'administracion'::text) OR ((ruta IS NOT NULL) AND (huella_archivo IS NOT NULL)))),
    CONSTRAINT pagos_check3 CHECK (((estado = 'observado'::text) = (observacion IS NOT NULL))),
    CONSTRAINT pagos_check4 CHECK ((((estado = 'en_revision'::text) = (revisado_en IS NULL)) AND ((revisado_en IS NULL) = (revisado_por IS NULL)))),
    CONSTRAINT pagos_estado_check CHECK ((estado = ANY (ARRAY['en_revision'::text, 'validado'::text, 'observado'::text, 'anulado'::text, 'vinculado'::text]))),
    CONSTRAINT pagos_huella_archivo_check CHECK (((huella_archivo IS NULL) OR (huella_archivo ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT pagos_importe_centavos_check CHECK (((importe_centavos >= 1) AND (importe_centavos <= 50000000))),
    CONSTRAINT pagos_importe_declarado_centavos_check CHECK (((importe_declarado_centavos >= 1) AND (importe_declarado_centavos <= 50000000))),
    CONSTRAINT pagos_medio_check CHECK ((medio = ANY (ARRAY['transferencia'::text, 'efectivo'::text, 'nota_credito'::text]))),
    CONSTRAINT pagos_moneda_check CHECK ((moneda = 'MXN'::text)),
    CONSTRAINT pagos_motivo_anulacion_check CHECK (((motivo_anulacion IS NULL) OR ((length(motivo_anulacion) >= 1) AND (length(motivo_anulacion) <= 300)))),
    CONSTRAINT pagos_nombre_original_check CHECK (((nombre_original IS NULL) OR ((length(nombre_original) >= 1) AND (length(nombre_original) <= 120)))),
    CONSTRAINT pagos_observacion_check CHECK (((observacion IS NULL) OR ((length(observacion) >= 1) AND (length(observacion) <= 500)))),
    CONSTRAINT pagos_origen_check CHECK ((origen = ANY (ARRAY['familia'::text, 'administracion'::text]))),
    CONSTRAINT pagos_referencia_check CHECK (((referencia IS NULL) OR ((length(referencia) >= 1) AND (length(referencia) <= 80)))),
    CONSTRAINT pagos_tamano_bytes_check CHECK (((tamano_bytes IS NULL) OR ((tamano_bytes >= 1) AND (tamano_bytes <= 4194304)))),
    CONSTRAINT pagos_tipo_mime_check CHECK (((tipo_mime IS NULL) OR (tipo_mime = ANY (ARRAY['application/pdf'::text, 'image/jpeg'::text, 'image/png'::text])))),
    CONSTRAINT pagos_validado_check CHECK ((((estado = ANY (ARRAY['validado'::text, 'anulado'::text])) = (importe_centavos IS NOT NULL)) AND ((estado = ANY (ARRAY['validado'::text, 'anulado'::text])) = (recibo_numero IS NOT NULL)))),
    CONSTRAINT pagos_vinculado_check CHECK ((((estado = 'vinculado'::text) = (vinculado_a IS NOT NULL)) AND (vinculado_a IS DISTINCT FROM id)))
);

CREATE TABLE public.configuraciones_emision (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    vigente_desde date NOT NULL,
    activa boolean NOT NULL,
    inicio date NOT NULL,
    dias_anticipacion smallint NOT NULL,
    dias_vencimiento smallint NOT NULL,
    parciales text NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT configuraciones_emision_dias_anticipacion_check CHECK (((dias_anticipacion >= 0) AND (dias_anticipacion <= 31))),
    CONSTRAINT configuraciones_emision_dias_vencimiento_check CHECK (((dias_vencimiento >= 0) AND (dias_vencimiento <= 60))),
    CONSTRAINT configuraciones_emision_parciales_check CHECK ((parciales = ANY (ARRAY['revision'::text, 'prorrateo'::text])))
);

CREATE TABLE public.cuentas_financieras (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    tipo text NOT NULL,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    area_id uuid NOT NULL,
    CONSTRAINT cuentas_financieras_nombre_check CHECK (((length(TRIM(BOTH FROM nombre)) >= 1) AND (length(TRIM(BOTH FROM nombre)) <= 80))),
    CONSTRAINT cuentas_financieras_tipo_check CHECK ((tipo = ANY (ARRAY['caja'::text, 'banco'::text])))
);

CREATE TABLE public.invitaciones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    familia_id uuid,
    email text NOT NULL,
    token_hash text NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    caduca_en timestamp with time zone NOT NULL,
    usada_en timestamp with time zone,
    usada_por uuid,
    cancelada_en timestamp with time zone,
    personal jsonb,
    CONSTRAINT invitaciones_destino_check CHECK ((familia_id IS NULL) <> (personal IS NULL)),
    CONSTRAINT invitaciones_check CHECK ((caduca_en > creado_en)),
    CONSTRAINT invitaciones_check1 CHECK (((usada_en IS NULL) = (usada_por IS NULL))),
    CONSTRAINT invitaciones_check2 CHECK (((usada_en IS NULL) OR (cancelada_en IS NULL))),
    CONSTRAINT invitaciones_email_check CHECK (((email = lower(email)) AND ((length(email) >= 3) AND (length(email) <= 254))))
);

CREATE TABLE public.sesiones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    serie_id uuid,
    tipo text NOT NULL,
    titulo text,
    inicio timestamp with time zone NOT NULL,
    fin timestamp with time zone NOT NULL,
    ubicacion_id uuid,
    entrenador_id uuid,
    estado text DEFAULT 'programada'::text NOT NULL,
    motivo_cancelacion text,
    excepcion boolean DEFAULT false NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_en timestamp with time zone,
    categoria_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    punto_encuentro text,
    descripcion text,
    CONSTRAINT sesiones_check CHECK ((fin > inicio)),
    CONSTRAINT sesiones_check1 CHECK (((estado = 'cancelada'::text) = (motivo_cancelacion IS NOT NULL))),
    CONSTRAINT sesiones_check2 CHECK (((serie_id IS NOT NULL) OR (NOT excepcion))),
    CONSTRAINT sesiones_estado_check CHECK ((estado = ANY (ARRAY['programada'::text, 'cancelada'::text]))),
    CONSTRAINT sesiones_motivo_cancelacion_check CHECK (((motivo_cancelacion IS NULL) OR ((length(motivo_cancelacion) >= 1) AND (length(motivo_cancelacion) <= 200)))),
    CONSTRAINT sesiones_tipo_check CHECK ((tipo = ANY (ARRAY['entrenamiento'::text, 'rodada'::text, 'carrera'::text, 'competencia'::text, 'campamento'::text, 'evento'::text]))),
    CONSTRAINT sesiones_titulo_check CHECK (((titulo IS NULL) OR ((length(titulo) >= 1) AND (length(titulo) <= 120))))
);

CREATE TABLE public.operaciones_cobro (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    clave_operacion uuid NOT NULL,
    huella text NOT NULL,
    tipo text NOT NULL,
    familia_id uuid NOT NULL,
    pago_id uuid,
    propuesta_id uuid,
    pago_vinculado_id uuid,
    recibido_centavos integer,
    credito_centavos integer,
    aplicado_centavos integer DEFAULT 0 NOT NULL,
    liberado_centavos integer DEFAULT 0 NOT NULL,
    movimiento_id uuid,
    motivo_sin_asiento text,
    explicacion text,
    nota text,
    resultado jsonb NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    area_id uuid NOT NULL,
    CONSTRAINT operaciones_cobro_aplicado_centavos_check CHECK ((aplicado_centavos >= 0)),
    CONSTRAINT operaciones_cobro_check CHECK (((tipo = 'credito'::text) = (pago_id IS NULL))),
    CONSTRAINT operaciones_cobro_check1 CHECK (((propuesta_id IS NULL) OR (tipo = 'comprobante'::text))),
    CONSTRAINT operaciones_cobro_check2 CHECK (((tipo = ANY (ARRAY['evidencia'::text, 'reapertura'::text])) = (pago_vinculado_id IS NOT NULL))),
    CONSTRAINT operaciones_cobro_check3 CHECK (((tipo = ANY (ARRAY['comprobante'::text, 'oficina'::text])) = (recibido_centavos IS NOT NULL))),
    CONSTRAINT operaciones_cobro_check4 CHECK (((recibido_centavos IS NULL) = (credito_centavos IS NULL))),
    CONSTRAINT operaciones_cobro_check5 CHECK (((recibido_centavos IS NULL) OR ((aplicado_centavos + credito_centavos) = recibido_centavos))),
    CONSTRAINT operaciones_cobro_check6 CHECK (((recibido_centavos IS NOT NULL) = ((movimiento_id IS NULL) <> (motivo_sin_asiento IS NULL)))),
    CONSTRAINT operaciones_cobro_check7 CHECK (((tipo = 'reasignacion'::text) OR (liberado_centavos = 0))),
    CONSTRAINT operaciones_cobro_credito_centavos_check CHECK ((credito_centavos >= 0)),
    CONSTRAINT operaciones_cobro_explicacion_check CHECK (((length(explicacion) >= 1) AND (length(explicacion) <= 300))),
    CONSTRAINT operaciones_cobro_huella_check CHECK ((huella ~ '^[0-9a-f]{32}$'::text)),
    CONSTRAINT operaciones_cobro_liberado_centavos_check CHECK ((liberado_centavos >= 0)),
    CONSTRAINT operaciones_cobro_motivo_sin_asiento_check CHECK (((length(motivo_sin_asiento) >= 1) AND (length(motivo_sin_asiento) <= 300))),
    CONSTRAINT operaciones_cobro_nota_check CHECK (((length(nota) >= 1) AND (length(nota) <= 300))),
    CONSTRAINT operaciones_cobro_recibido_centavos_check CHECK (((recibido_centavos >= 1) AND (recibido_centavos <= 50000000))),
    CONSTRAINT operaciones_cobro_resultado_check CHECK ((jsonb_typeof(resultado) = 'object'::text)),
    CONSTRAINT operaciones_cobro_tipo_check CHECK ((tipo = ANY (ARRAY['comprobante'::text, 'oficina'::text, 'credito'::text, 'reasignacion'::text, 'evidencia'::text, 'reapertura'::text])))
);

CREATE TABLE public.envios (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    clave text NOT NULL,
    tipo text NOT NULL,
    aviso_id uuid,
    familia_id uuid NOT NULL,
    periodo date,
    canal text DEFAULT 'simulado'::text NOT NULL,
    estado text DEFAULT 'pendiente'::text NOT NULL,
    intentos integer DEFAULT 0 NOT NULL,
    max_intentos integer DEFAULT 3 NOT NULL,
    proximo_intento timestamp with time zone DEFAULT now() NOT NULL,
    bloqueado_hasta timestamp with time zone,
    ultimo_error text,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_en timestamp with time zone,
    area_id uuid,
    CONSTRAINT envios_canal_check CHECK ((canal = 'simulado'::text)),
    CONSTRAINT envios_check CHECK (((tipo = 'aviso'::text) = (aviso_id IS NOT NULL))),
    CONSTRAINT envios_check1 CHECK ((((tipo = 'recordatorio'::text) = (periodo IS NOT NULL)) AND ((periodo IS NULL) = (area_id IS NULL)))),
    CONSTRAINT envios_check2 CHECK (((estado = 'en_curso'::text) = (bloqueado_hasta IS NOT NULL))),
    CONSTRAINT envios_check3 CHECK ((intentos <= max_intentos)),
    CONSTRAINT envios_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'en_curso'::text, 'enviado'::text, 'fallido'::text, 'omitido'::text]))),
    CONSTRAINT envios_intentos_check CHECK ((intentos >= 0)),
    CONSTRAINT envios_max_intentos_check CHECK (((max_intentos >= 1) AND (max_intentos <= 10))),
    CONSTRAINT envios_tipo_check CHECK ((tipo = ANY (ARRAY['aviso'::text, 'recordatorio'::text])))
);

CREATE TABLE public.wa_envios (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    clave text NOT NULL,
    simulado boolean NOT NULL,
    proposito text NOT NULL,
    regla_id uuid,
    regla_version integer,
    plantilla_id uuid,
    categoria text NOT NULL,
    familia_id uuid,
    contacto_id uuid,
    telefono text NOT NULL,
    unidad text NOT NULL,
    ocurrencia timestamp with time zone NOT NULL,
    referencias uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    referencia_inicio timestamp with time zone,
    ventana jsonb DEFAULT '{}'::jsonb NOT NULL,
    programado_para timestamp with time zone NOT NULL,
    caduca_en timestamp with time zone NOT NULL,
    contenido jsonb NOT NULL,
    estado text DEFAULT 'pendiente'::text NOT NULL,
    motivo text,
    intentos integer DEFAULT 0 NOT NULL,
    proximo_intento_en timestamp with time zone,
    bloqueado_hasta timestamp with time zone,
    wamid text,
    costo_micros bigint,
    reserva_mes date,
    reserva_estado text,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_envios_categoria_check CHECK ((categoria = ANY (ARRAY['utility'::text, 'marketing'::text, 'authentication'::text, 'service'::text]))),
    CONSTRAINT wa_envios_check CHECK (((reserva_estado IS NULL) = (reserva_mes IS NULL))),
    CONSTRAINT wa_envios_check1 CHECK (((regla_id IS NULL) OR (proposito = ANY (ARRAY['cobros'::text, 'pagos'::text, 'agenda'::text, 'tienda'::text])))),
    CONSTRAINT wa_envios_clave_check CHECK ((clave ~~ 'whatsapp:%'::text)),
    CONSTRAINT wa_envios_costo_micros_check CHECK (((costo_micros IS NULL) OR (costo_micros >= 0))),
    CONSTRAINT wa_envios_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'enviando'::text, 'conciliar'::text, 'aceptado'::text, 'enviado'::text, 'entregado'::text, 'leido'::text, 'fallido'::text, 'omitido'::text, 'cancelado'::text]))),
    CONSTRAINT wa_envios_intentos_check CHECK (((intentos >= 0) AND (intentos <= 10))),
    CONSTRAINT wa_envios_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 120)))),
    CONSTRAINT wa_envios_proposito_check CHECK ((proposito = ANY (ARRAY['cobros'::text, 'pagos'::text, 'agenda'::text, 'tienda'::text, 'consultas'::text, 'prueba'::text]))),
    CONSTRAINT wa_envios_reserva_estado_check CHECK ((reserva_estado = ANY (ARRAY['reservada'::text, 'consumida'::text, 'liberada'::text]))),
    CONSTRAINT wa_envios_telefono_check CHECK ((telefono ~ '^\+[1-9][0-9]{7,14}$'::text)),
    CONSTRAINT wa_envios_unidad_check CHECK (((length(unidad) >= 1) AND (length(unidad) <= 200)))
);

CREATE TABLE public.wa_plantillas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    clave text NOT NULL,
    version integer NOT NULL,
    idioma text DEFAULT 'es'::text NOT NULL,
    categoria text NOT NULL,
    proposito text NOT NULL,
    cuerpo text NOT NULL,
    variables text[] DEFAULT '{}'::text[] NOT NULL,
    estado_meta text DEFAULT 'borrador'::text NOT NULL,
    estado_nota text,
    estado_cambiado_en timestamp with time zone,
    estado_cambiado_por uuid,
    archivada_en timestamp with time zone,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_plantillas_categoria_check CHECK ((categoria = ANY (ARRAY['utility'::text, 'marketing'::text, 'authentication'::text]))),
    CONSTRAINT wa_plantillas_clave_check CHECK ((clave ~ '^[a-z0-9_]{1,250}$'::text)),
    CONSTRAINT wa_plantillas_cuerpo_check CHECK (((length(cuerpo) >= 1) AND (length(cuerpo) <= 1024))),
    CONSTRAINT wa_plantillas_estado_meta_check CHECK ((estado_meta = ANY (ARRAY['borrador'::text, 'enviada'::text, 'aprobada'::text, 'rechazada'::text, 'pausada'::text, 'deshabilitada'::text]))),
    CONSTRAINT wa_plantillas_estado_nota_check CHECK (((estado_nota IS NULL) OR ((length(estado_nota) >= 1) AND (length(estado_nota) <= 200)))),
    CONSTRAINT wa_plantillas_idioma_check CHECK ((idioma ~ '^[a-z]{2}(_[A-Z]{2})?$'::text)),
    CONSTRAINT wa_plantillas_proposito_check CHECK ((proposito = ANY (ARRAY['cobros'::text, 'pagos'::text, 'agenda'::text, 'tienda'::text, 'prueba'::text]))),
    CONSTRAINT wa_plantillas_variables_check CHECK ((cardinality(variables) <= 8)),
    CONSTRAINT wa_plantillas_version_check CHECK ((version > 0))
);

CREATE TABLE public.tarifas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    importe_centavos integer NOT NULL,
    moneda text DEFAULT 'MXN'::text NOT NULL,
    vigente_desde date NOT NULL,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    anulada_en timestamp with time zone,
    anulada_por uuid,
    motivo_anulacion text,
    CONSTRAINT tarifas_check CHECK ((((anulada_en IS NULL) = (motivo_anulacion IS NULL)) AND ((anulada_en IS NULL) = (anulada_por IS NULL)))),
    CONSTRAINT tarifas_importe_centavos_check CHECK (((importe_centavos > 0) AND (importe_centavos <= 50000000))),
    CONSTRAINT tarifas_moneda_check CHECK ((moneda = 'MXN'::text))
);

CREATE TABLE privado.contadores (
    clave text NOT NULL,
    valor integer DEFAULT 0 NOT NULL
);

CREATE TABLE privado.politicas_cobro (
    unica boolean DEFAULT true NOT NULL,
    asiento_pendiente boolean DEFAULT true NOT NULL,
    pausar_reclamos boolean DEFAULT true NOT NULL,
    CONSTRAINT politicas_cobro_unica_check CHECK (unica)
);

CREATE TABLE public.administradores (
    user_id uuid NOT NULL,
    vigente_desde timestamp with time zone DEFAULT now() NOT NULL,
    revocado_en timestamp with time zone,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    nombre text,
    general boolean DEFAULT false NOT NULL,
    CONSTRAINT administradores_check CHECK (((revocado_en IS NULL) OR (revocado_en >= vigente_desde)))
);

CREATE TABLE public.album_destinatarios (
    publicacion_id uuid NOT NULL,
    familia_id uuid NOT NULL,
    alumnos uuid[] DEFAULT '{}'::uuid[] NOT NULL
);

CREATE TABLE public.album_familias (
    album_id uuid NOT NULL,
    familia_id uuid NOT NULL
);

CREATE TABLE public.album_publicaciones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    album_id uuid NOT NULL,
    accion text NOT NULL,
    album_version integer NOT NULL,
    titulo text,
    fecha_evento date,
    descripcion text,
    portada_id uuid,
    audiencia text,
    audiencia_categoria_id uuid,
    audiencia_nombre text,
    familias integer,
    fotos integer,
    autorizacion_confirmada boolean,
    motivo text,
    actor uuid NOT NULL,
    creada_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT album_publicaciones_accion_check CHECK ((accion = ANY (ARRAY['publicar'::text, 'retirar'::text]))),
    CONSTRAINT album_publicaciones_audiencia_check CHECK ((audiencia = ANY (ARRAY['academia'::text, 'categoria'::text, 'familias'::text]))),
    CONSTRAINT album_publicaciones_check CHECK (((accion = 'publicar'::text) = ((titulo IS NOT NULL) AND (fecha_evento IS NOT NULL) AND (audiencia IS NOT NULL) AND (familias IS NOT NULL) AND (fotos IS NOT NULL) AND (autorizacion_confirmada IS TRUE)))),
    CONSTRAINT album_publicaciones_check1 CHECK (((accion = 'retirar'::text) = (motivo IS NOT NULL))),
    CONSTRAINT album_publicaciones_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 300))))
);

CREATE TABLE public.aplicaciones_pago (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pago_id uuid NOT NULL,
    cargo_id uuid NOT NULL,
    importe_centavos integer NOT NULL,
    corrige_id uuid,
    motivo text,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    clave_operacion uuid NOT NULL,
    origen text DEFAULT 'manual'::text NOT NULL,
    area_id uuid NOT NULL,
    CONSTRAINT aplicaciones_pago_check CHECK (((importe_centavos < 0) = (corrige_id IS NOT NULL))),
    CONSTRAINT aplicaciones_pago_check1 CHECK (((corrige_id IS NULL) = (motivo IS NULL))),
    CONSTRAINT aplicaciones_pago_importe_centavos_check CHECK (((importe_centavos <> 0) AND (abs(importe_centavos) <= 50000000))),
    CONSTRAINT aplicaciones_pago_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 300)))),
    CONSTRAINT aplicaciones_pago_origen_check CHECK ((origen = ANY (ARRAY['manual'::text, 'automatica'::text, 'anulacion'::text, 'cancelacion'::text]))),
    CONSTRAINT aplicaciones_pago_origen_check2 CHECK ((((origen = 'automatica'::text) AND (importe_centavos > 0)) OR ((origen = ANY (ARRAY['anulacion'::text, 'cancelacion'::text])) AND (importe_centavos < 0)) OR (origen = 'manual'::text)))
);

CREATE TABLE public.aviso_destinatarios (
    aviso_id uuid NOT NULL,
    familia_id uuid NOT NULL,
    alumnos uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    visto_en timestamp with time zone,
    visto_por uuid,
    CONSTRAINT aviso_destinatarios_check CHECK (((visto_en IS NULL) = (visto_por IS NULL)))
);

CREATE TABLE public.avisos (
    id uuid NOT NULL,
    titulo text NOT NULL,
    cuerpo text NOT NULL,
    audiencia text NOT NULL,
    audiencia_id uuid,
    audiencia_nombre text,
    estado text DEFAULT 'borrador'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_por uuid,
    actualizado_en timestamp with time zone,
    publicado_por uuid,
    publicado_en timestamp with time zone,
    archivado_en timestamp with time zone,
    CONSTRAINT avisos_audiencia_check CHECK ((audiencia = ANY (ARRAY['academia'::text, 'categoria'::text, 'familia'::text]))),
    CONSTRAINT avisos_check CHECK (((audiencia = 'academia'::text) = (audiencia_id IS NULL))),
    CONSTRAINT avisos_check1 CHECK ((((estado = 'publicado'::text) = (publicado_en IS NOT NULL)) AND ((publicado_en IS NULL) = (publicado_por IS NULL)))),
    CONSTRAINT avisos_check2 CHECK (((estado = 'archivado'::text) = (archivado_en IS NOT NULL))),
    CONSTRAINT avisos_cuerpo_check CHECK (((length(cuerpo) >= 1) AND (length(cuerpo) <= 4000))),
    CONSTRAINT avisos_estado_check CHECK ((estado = ANY (ARRAY['borrador'::text, 'publicado'::text, 'archivado'::text]))),
    CONSTRAINT avisos_titulo_check CHECK (((length(titulo) >= 1) AND (length(titulo) <= 120)))
);

CREATE TABLE public.beneficios (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    asignacion_id uuid NOT NULL,
    matricula_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    tipo text NOT NULL,
    modalidad text NOT NULL,
    porcentaje smallint,
    importe_centavos integer,
    motivo text NOT NULL,
    vigente_desde date NOT NULL,
    vigente_hasta date,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    anulado_en timestamp with time zone,
    anulado_por uuid,
    motivo_anulacion text,
    CONSTRAINT beneficios_check CHECK (((vigente_hasta IS NULL) OR (vigente_hasta >= vigente_desde))),
    CONSTRAINT beneficios_check1 CHECK ((((anulado_en IS NULL) = (motivo_anulacion IS NULL)) AND ((anulado_en IS NULL) = (anulado_por IS NULL)))),
    CONSTRAINT beneficios_check2 CHECK ((((modalidad = 'porcentaje'::text) AND (porcentaje IS NOT NULL) AND (importe_centavos IS NULL)) OR ((modalidad = 'descuento'::text) AND (porcentaje IS NULL) AND (importe_centavos > 0)) OR ((modalidad = 'precio'::text) AND (porcentaje IS NULL) AND (importe_centavos IS NOT NULL)))),
    CONSTRAINT beneficios_importe_centavos_check CHECK (((importe_centavos >= 0) AND (importe_centavos <= 50000000))),
    CONSTRAINT beneficios_modalidad_check CHECK ((modalidad = ANY (ARRAY['porcentaje'::text, 'descuento'::text, 'precio'::text]))),
    CONSTRAINT beneficios_motivo_check CHECK (((length(TRIM(BOTH FROM motivo)) >= 1) AND (length(TRIM(BOTH FROM motivo)) <= 300))),
    CONSTRAINT beneficios_porcentaje_check CHECK (((porcentaje >= 1) AND (porcentaje <= 100))),
    CONSTRAINT beneficios_tipo_check CHECK ((tipo = ANY (ARRAY['beca'::text, 'hermanos'::text, 'acuerdo'::text, 'excepcion'::text])))
);

CREATE TABLE public.cargos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    matricula_id uuid,
    alumno_id uuid,
    asignacion_id uuid,
    plan_id uuid,
    plan_nombre text NOT NULL,
    periodo_desde date NOT NULL,
    periodo_hasta date NOT NULL,
    vence_el date NOT NULL,
    tarifa_id uuid,
    tarifa_centavos integer,
    beneficios jsonb DEFAULT '[]'::jsonb NOT NULL,
    modo text NOT NULL,
    motivo_importe text,
    importe_centavos integer NOT NULL,
    moneda text DEFAULT 'MXN'::text NOT NULL,
    emitido_por uuid NOT NULL,
    emitido_en timestamp with time zone DEFAULT now() NOT NULL,
    clave_operacion uuid NOT NULL,
    anulado_en timestamp with time zone,
    anulado_por uuid,
    motivo_anulacion text,
    origen text DEFAULT 'academia'::text NOT NULL,
    familia_id uuid,
    pedido_id uuid,
    area_id uuid NOT NULL,
    voucher_id uuid,
    solicitud_id uuid,
    CONSTRAINT cargos_beneficios_check CHECK ((jsonb_typeof(beneficios) = 'array'::text)),
    CONSTRAINT cargos_check CHECK (((periodo_hasta >= periodo_desde) AND ((periodo_hasta - periodo_desde) <= 366))),
    CONSTRAINT cargos_check1 CHECK ((vence_el >= periodo_desde)),
    CONSTRAINT cargos_check2 CHECK (((tarifa_id IS NULL) = (tarifa_centavos IS NULL))),
    CONSTRAINT cargos_check3 CHECK (((modo = 'manual'::text) = (motivo_importe IS NOT NULL))),
    CONSTRAINT cargos_check4 CHECK (((modo = 'manual'::text) OR (tarifa_id IS NOT NULL))),
    CONSTRAINT cargos_check5 CHECK ((((anulado_en IS NULL) = (motivo_anulacion IS NULL)) AND ((anulado_en IS NULL) = (anulado_por IS NULL)))),
    CONSTRAINT cargos_importe_centavos_check CHECK (((importe_centavos >= 1) AND (importe_centavos <= 50000000))),
    CONSTRAINT cargos_modo_check CHECK ((modo = ANY (ARRAY['calculado'::text, 'manual'::text]))),
    CONSTRAINT cargos_moneda_check CHECK ((moneda = 'MXN'::text)),
    CONSTRAINT cargos_motivo_importe_check CHECK (((motivo_importe IS NULL) OR ((length(motivo_importe) >= 1) AND (length(motivo_importe) <= 300)))),
    CONSTRAINT cargos_origen_check CHECK ((origen = ANY (ARRAY['academia'::text, 'tienda'::text, 'taller'::text, 'servicio'::text, 'manual'::text]))),
    CONSTRAINT cargos_origen_datos_check CHECK ((
        (origen = 'academia' AND matricula_id IS NOT NULL AND alumno_id IS NOT NULL AND asignacion_id IS NOT NULL AND plan_id IS NOT NULL AND familia_id IS NULL)
        OR (origen <> 'academia' AND matricula_id IS NULL AND alumno_id IS NULL AND asignacion_id IS NULL AND plan_id IS NULL AND familia_id IS NOT NULL AND modo = 'manual'))
      AND (origen = 'tienda') = (pedido_id IS NOT NULL) AND (origen = 'taller') = (voucher_id IS NOT NULL) AND (origen = 'servicio') = (solicitud_id IS NOT NULL)),
    CONSTRAINT cargos_tarifa_centavos_check CHECK ((tarifa_centavos > 0))
);

CREATE TABLE public.categorias (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    orden integer DEFAULT 0 NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    descripcion text,
    CONSTRAINT categorias_nombre_check CHECK (((length(TRIM(BOTH FROM nombre)) >= 1) AND (length(TRIM(BOTH FROM nombre)) <= 80)))
);

CREATE TABLE public.cola_envios (
    id boolean DEFAULT true NOT NULL,
    pausada boolean DEFAULT false NOT NULL,
    motivo text,
    cambiado_por uuid,
    cambiado_en timestamp with time zone,
    CONSTRAINT cola_envios_id_check CHECK (id)
);

CREATE TABLE public.cola_eventos (
    id bigint NOT NULL,
    accion text NOT NULL,
    envio_id uuid,
    motivo text,
    actor uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cola_eventos_accion_check CHECK ((accion = ANY (ARRAY['pausar'::text, 'reanudar'::text, 'reintentar'::text])))
);

CREATE TABLE public.cronograma_historial (
    id bigint NOT NULL,
    sesion_id uuid NOT NULL,
    anterior text,
    nuevo text NOT NULL,
    actor uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.cronogramas (
    sesion_id uuid NOT NULL,
    contenido text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    actualizado_por uuid NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cronogramas_contenido_check CHECK (((length(contenido) >= 1) AND (length(contenido) <= 2000)))
);

CREATE TABLE public.documento_versiones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    documento_id uuid NOT NULL,
    numero integer NOT NULL,
    ruta text NOT NULL,
    nombre_original text NOT NULL,
    tipo_mime text NOT NULL,
    tamano_bytes bigint NOT NULL,
    subido_por uuid NOT NULL,
    subido_en timestamp with time zone DEFAULT now() NOT NULL,
    estado text DEFAULT 'pendiente'::text NOT NULL,
    observacion text,
    revisado_por uuid,
    revisado_en timestamp with time zone,
    sustituida_en timestamp with time zone,
    CONSTRAINT documento_versiones_check CHECK ((((estado = 'observada'::text) = (observacion IS NOT NULL)) OR (estado = 'sustituida'::text))),
    CONSTRAINT documento_versiones_check1 CHECK (((revisado_en IS NULL) = (revisado_por IS NULL))),
    CONSTRAINT documento_versiones_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'aprobada'::text, 'observada'::text, 'sustituida'::text]))),
    CONSTRAINT documento_versiones_nombre_original_check CHECK (((length(nombre_original) >= 1) AND (length(nombre_original) <= 120))),
    CONSTRAINT documento_versiones_numero_check CHECK ((numero > 0)),
    CONSTRAINT documento_versiones_observacion_check CHECK (((observacion IS NULL) OR ((length(observacion) >= 1) AND (length(observacion) <= 500)))),
    CONSTRAINT documento_versiones_tamano_bytes_check CHECK (((tamano_bytes >= 1) AND (tamano_bytes <= 4194304))),
    CONSTRAINT documento_versiones_tipo_mime_check CHECK ((tipo_mime = ANY (ARRAY['application/pdf'::text, 'image/jpeg'::text, 'image/png'::text])))
);

CREATE TABLE public.documentos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    alumno_id uuid NOT NULL,
    tipo_id uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.emisiones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    lote_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    alumno_id uuid NOT NULL,
    asignacion_id uuid NOT NULL,
    configuracion_id uuid,
    periodo_desde date NOT NULL,
    periodo_hasta date NOT NULL,
    estado text DEFAULT 'pendiente'::text NOT NULL,
    motivo text,
    cargo_id uuid,
    importe_centavos integer,
    aplicado_centavos integer,
    pendiente_centavos integer,
    intentos smallint DEFAULT 0 NOT NULL,
    procesado_en timestamp with time zone,
    procesado_por uuid,
    CONSTRAINT emisiones_check CHECK (((estado = ANY (ARRAY['emitido'::text, 'cubierto'::text])) = (cargo_id IS NOT NULL))),
    CONSTRAINT emisiones_check1 CHECK (((estado = ANY (ARRAY['omitido'::text, 'revision'::text, 'fallido'::text])) = (motivo IS NOT NULL))),
    CONSTRAINT emisiones_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'emitido'::text, 'cubierto'::text, 'beca'::text, 'omitido'::text, 'revision'::text, 'fallido'::text]))),
    CONSTRAINT emisiones_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 500))))
);

CREATE TABLE public.entrenadores (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    user_id uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    CONSTRAINT entrenadores_nombre_check CHECK (((length(TRIM(BOTH FROM nombre)) >= 1) AND (length(TRIM(BOTH FROM nombre)) <= 80)))
);

CREATE TABLE public.envio_intentos (
    id bigint NOT NULL,
    envio_id uuid NOT NULL,
    numero integer NOT NULL,
    iniciado_en timestamp with time zone DEFAULT now() NOT NULL,
    iniciado_por uuid NOT NULL,
    asunto text,
    contenido text,
    terminado_en timestamp with time zone,
    resultado text,
    detalle text,
    CONSTRAINT envio_intentos_check CHECK (((terminado_en IS NULL) = (resultado IS NULL))),
    CONSTRAINT envio_intentos_detalle_check CHECK (((detalle IS NULL) OR (length(detalle) <= 300))),
    CONSTRAINT envio_intentos_numero_check CHECK ((numero >= 1)),
    CONSTRAINT envio_intentos_resultado_check CHECK ((resultado = ANY (ARRAY['enviado'::text, 'fallido'::text, 'omitido'::text, 'vencido'::text])))
);

CREATE TABLE public.familia_alumnos (
    familia_id uuid NOT NULL,
    alumno_id uuid NOT NULL,
    vigente_desde timestamp with time zone DEFAULT now() NOT NULL,
    revocado_en timestamp with time zone,
    CONSTRAINT familia_alumnos_check CHECK (((revocado_en IS NULL) OR (revocado_en >= vigente_desde)))
);

CREATE TABLE public.familia_miembros (
    familia_id uuid NOT NULL,
    user_id uuid NOT NULL,
    vigente_desde timestamp with time zone DEFAULT now() NOT NULL,
    revocado_en timestamp with time zone,
    CONSTRAINT familia_miembros_check CHECK (((revocado_en IS NULL) OR (revocado_en >= vigente_desde)))
);

CREATE TABLE public.familias (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    busqueda text GENERATED ALWAYS AS (privado.texto_busqueda(nombre)) STORED,
    CONSTRAINT familias_nombre_check CHECK ((length(TRIM(BOTH FROM nombre)) > 0))
);

CREATE TABLE public.fotos_perfil (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    alumno_id uuid NOT NULL,
    ruta text NOT NULL,
    ancho integer NOT NULL,
    alto integer NOT NULL,
    tamano_bytes bigint NOT NULL,
    subida_por uuid NOT NULL,
    subida_en timestamp with time zone DEFAULT now() NOT NULL,
    estado text DEFAULT 'vigente'::text NOT NULL,
    cerrada_en timestamp with time zone,
    cerrada_por uuid,
    motivo text,
    CONSTRAINT fotos_perfil_alto_check CHECK (((alto >= 1) AND (alto <= 640))),
    CONSTRAINT fotos_perfil_ancho_check CHECK (((ancho >= 1) AND (ancho <= 480))),
    CONSTRAINT fotos_perfil_check CHECK (((estado = 'vigente'::text) = (cerrada_en IS NULL))),
    CONSTRAINT fotos_perfil_check1 CHECK (((cerrada_en IS NULL) = (cerrada_por IS NULL))),
    CONSTRAINT fotos_perfil_check2 CHECK (((motivo IS NULL) OR (estado = 'retirada'::text))),
    CONSTRAINT fotos_perfil_estado_check CHECK ((estado = ANY (ARRAY['vigente'::text, 'sustituida'::text, 'retirada'::text]))),
    CONSTRAINT fotos_perfil_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 300)))),
    CONSTRAINT fotos_perfil_tamano_bytes_check CHECK (((tamano_bytes >= 1) AND (tamano_bytes <= 1048576)))
);

CREATE TABLE public.galeria_fotos (
    id uuid NOT NULL,
    album_id uuid NOT NULL,
    orden bigint NOT NULL,
    ruta text NOT NULL,
    ruta_miniatura text NOT NULL,
    ancho integer NOT NULL,
    alto integer NOT NULL,
    tamano_bytes bigint NOT NULL,
    nombre_original text,
    publicada boolean DEFAULT false NOT NULL,
    estado text DEFAULT 'activa'::text NOT NULL,
    subida_por uuid NOT NULL,
    subida_en timestamp with time zone DEFAULT now() NOT NULL,
    retirada_por uuid,
    retirada_en timestamp with time zone,
    motivo text,
    CONSTRAINT galeria_fotos_alto_check CHECK (((alto >= 1) AND (alto <= 2048))),
    CONSTRAINT galeria_fotos_ancho_check CHECK (((ancho >= 1) AND (ancho <= 2048))),
    CONSTRAINT galeria_fotos_check CHECK (((estado = 'retirada'::text) = (retirada_en IS NOT NULL))),
    CONSTRAINT galeria_fotos_check1 CHECK (((retirada_en IS NULL) = (retirada_por IS NULL))),
    CONSTRAINT galeria_fotos_check2 CHECK (((estado = 'retirada'::text) = (motivo IS NOT NULL))),
    CONSTRAINT galeria_fotos_estado_check CHECK ((estado = ANY (ARRAY['activa'::text, 'retirada'::text]))),
    CONSTRAINT galeria_fotos_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 300)))),
    CONSTRAINT galeria_fotos_nombre_original_check CHECK (((nombre_original IS NULL) OR ((length(nombre_original) >= 1) AND (length(nombre_original) <= 200)))),
    CONSTRAINT galeria_fotos_tamano_bytes_check CHECK (((tamano_bytes >= 1) AND (tamano_bytes <= 5242880)))
);

CREATE TABLE public.inventario_movimientos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    variante_id uuid NOT NULL,
    tipo text NOT NULL,
    cantidad integer NOT NULL,
    existencias_despues integer NOT NULL,
    pedido_id uuid,
    motivo text,
    clave_operacion uuid,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    voucher_id uuid,
    CONSTRAINT inventario_voucher_check CHECK ((tipo IN ('taller', 'devolucion_taller')) = (voucher_id IS NOT NULL)),
    CONSTRAINT inventario_movimientos_check CHECK (((cantidad <> 0) OR (tipo = 'alta'::text))),
    CONSTRAINT inventario_movimientos_check1 CHECK (((tipo = ANY (ARRAY['reserva'::text, 'liberacion'::text, 'entrega'::text])) = (pedido_id IS NOT NULL))),
    CONSTRAINT inventario_movimientos_check2 CHECK (((tipo <> 'ajuste'::text) OR (motivo IS NOT NULL))),
    CONSTRAINT inventario_movimientos_existencias_despues_check CHECK ((existencias_despues >= 0)),
    CONSTRAINT inventario_movimientos_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 300)))),
    CONSTRAINT inventario_movimientos_tipo_check CHECK ((tipo = ANY (ARRAY['alta'::text, 'ajuste'::text, 'reserva'::text, 'liberacion'::text, 'entrega'::text, 'taller'::text, 'devolucion_taller'::text])))
);

CREATE TABLE public.lotes_emision (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    origen text NOT NULL,
    fecha_referencia date NOT NULL,
    plan_id uuid,
    periodo_desde date,
    candidatos integer DEFAULT 0 NOT NULL,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    clave_operacion uuid NOT NULL,
    area_id uuid,
    CONSTRAINT lotes_emision_check CHECK (((origen = 'recuperacion'::text) = ((plan_id IS NOT NULL) AND (periodo_desde IS NOT NULL)))),
    CONSTRAINT lotes_emision_origen_check CHECK ((origen = ANY (ARRAY['programado'::text, 'manual'::text, 'recuperacion'::text])))
);

CREATE TABLE public.matricula_planes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    matricula_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    vigente_desde date NOT NULL,
    vigente_hasta date,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    anulado_en timestamp with time zone,
    anulado_por uuid,
    motivo_anulacion text,
    CONSTRAINT matricula_planes_check CHECK (((vigente_hasta IS NULL) OR (vigente_hasta >= vigente_desde))),
    CONSTRAINT matricula_planes_check1 CHECK ((((anulado_en IS NULL) = (motivo_anulacion IS NULL)) AND ((anulado_en IS NULL) = (anulado_por IS NULL))))
);

CREATE TABLE public.matriculas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    alumno_id uuid NOT NULL,
    fecha_alta timestamp with time zone DEFAULT now() NOT NULL,
    fecha_baja timestamp with time zone,
    creado_por uuid,
    CONSTRAINT matriculas_check CHECK (((fecha_baja IS NULL) OR (fecha_baja >= fecha_alta)))
);

CREATE TABLE public.movimientos_financieros (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cuenta_id uuid NOT NULL,
    tipo text NOT NULL,
    fecha date NOT NULL,
    concepto text NOT NULL,
    referencia text,
    importe_centavos integer NOT NULL,
    moneda text DEFAULT 'MXN'::text NOT NULL,
    pago_id uuid,
    revierte_id uuid,
    reemplaza_id uuid,
    motivo text,
    registrado_por uuid NOT NULL,
    registrado_en timestamp with time zone DEFAULT now() NOT NULL,
    clave_operacion uuid NOT NULL,
    area_id uuid NOT NULL,
    CONSTRAINT movimientos_financieros_check CHECK (((importe_centavos > 0) = ((tipo = 'ingreso'::text) = (revierte_id IS NULL)))),
    CONSTRAINT movimientos_financieros_check1 CHECK (((pago_id IS NULL) OR (tipo = 'ingreso'::text))),
    CONSTRAINT movimientos_financieros_check2 CHECK (((revierte_id IS NULL) OR (reemplaza_id IS NULL))),
    CONSTRAINT movimientos_financieros_check3 CHECK ((((revierte_id IS NULL) AND (reemplaza_id IS NULL)) = (motivo IS NULL))),
    CONSTRAINT movimientos_financieros_concepto_check CHECK (((length(concepto) >= 1) AND (length(concepto) <= 120))),
    CONSTRAINT movimientos_financieros_importe_centavos_check CHECK (((importe_centavos <> 0) AND (abs(importe_centavos) <= 50000000))),
    CONSTRAINT movimientos_financieros_moneda_check CHECK ((moneda = 'MXN'::text)),
    CONSTRAINT movimientos_financieros_motivo_check CHECK (((motivo IS NULL) OR ((length(motivo) >= 1) AND (length(motivo) <= 300)))),
    CONSTRAINT movimientos_financieros_referencia_check CHECK (((referencia IS NULL) OR ((length(referencia) >= 1) AND (length(referencia) <= 80)))),
    CONSTRAINT movimientos_financieros_tipo_check CHECK ((tipo = ANY (ARRAY['ingreso'::text, 'gasto'::text])))
);

CREATE TABLE public.operacion_cobro_aplicaciones (
    aplicacion_id uuid NOT NULL,
    operacion_id uuid NOT NULL
);

CREATE TABLE public.pagos_confirmaciones (
    pago_id uuid NOT NULL,
    motivo text NOT NULL,
    coincide_con uuid[] NOT NULL,
    confirmado_por uuid NOT NULL,
    confirmado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pagos_confirmaciones_coincide_con_check CHECK ((cardinality(coincide_con) > 0)),
    CONSTRAINT pagos_confirmaciones_motivo_check CHECK (((length(motivo) >= 1) AND (length(motivo) <= 300)))
);

CREATE TABLE public.pedido_lineas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pedido_id uuid NOT NULL,
    variante_id uuid NOT NULL,
    producto_nombre text NOT NULL,
    variante_nombre text NOT NULL,
    precio_centavos integer NOT NULL,
    cantidad integer NOT NULL,
    subtotal_centavos integer NOT NULL,
    CONSTRAINT pedido_lineas_cantidad_check CHECK (((cantidad >= 1) AND (cantidad <= 20))),
    CONSTRAINT pedido_lineas_check CHECK ((subtotal_centavos = (precio_centavos * cantidad))),
    CONSTRAINT pedido_lineas_precio_centavos_check CHECK ((precio_centavos > 0))
);

CREATE TABLE public.pedidos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    numero bigint NOT NULL,
    familia_id uuid NOT NULL,
    total_centavos integer NOT NULL,
    estado text DEFAULT 'confirmado'::text NOT NULL,
    reserva text DEFAULT 'reservada'::text NOT NULL,
    reserva_vence_en timestamp with time zone NOT NULL,
    confirmado_en timestamp with time zone DEFAULT now() NOT NULL,
    confirmado_por uuid NOT NULL,
    clave_operacion uuid NOT NULL,
    entregado_en timestamp with time zone,
    entregado_por uuid,
    cancelado_en timestamp with time zone,
    cancelado_por uuid,
    motivo_cancelacion text,
    clave_cancelacion uuid,
    cancelado_por_vencimiento boolean DEFAULT false NOT NULL,
    area_id uuid NOT NULL,
    CONSTRAINT pedidos_check CHECK (((NOT cancelado_por_vencimiento) OR (estado = 'cancelado'::text))),
    CONSTRAINT pedidos_check1 CHECK (((estado = 'entregado'::text) = (reserva = 'entregada'::text))),
    CONSTRAINT pedidos_check2 CHECK (((estado = 'cancelado'::text) = (reserva = 'liberada'::text))),
    CONSTRAINT pedidos_check3 CHECK ((((estado = 'entregado'::text) = (entregado_en IS NOT NULL)) AND ((entregado_en IS NULL) = (entregado_por IS NULL)))),
    CONSTRAINT pedidos_check4 CHECK ((((estado = 'cancelado'::text) = (cancelado_en IS NOT NULL)) AND ((cancelado_en IS NULL) = (cancelado_por IS NULL)) AND ((cancelado_en IS NULL) = (motivo_cancelacion IS NULL)) AND ((cancelado_en IS NULL) = (clave_cancelacion IS NULL)))),
    CONSTRAINT pedidos_estado_check CHECK ((estado = ANY (ARRAY['confirmado'::text, 'entregado'::text, 'cancelado'::text]))),
    CONSTRAINT pedidos_motivo_cancelacion_check CHECK (((motivo_cancelacion IS NULL) OR ((length(motivo_cancelacion) >= 1) AND (length(motivo_cancelacion) <= 300)))),
    CONSTRAINT pedidos_reserva_check CHECK ((reserva = ANY (ARRAY['reservada'::text, 'entregada'::text, 'liberada'::text]))),
    CONSTRAINT pedidos_total_centavos_check CHECK (((total_centavos >= 1) AND (total_centavos <= 50000000)))
);

CREATE TABLE public.planes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    tipo text NOT NULL,
    periodicidad text NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    area_id uuid NOT NULL,
    descripcion text,
    solicitable boolean DEFAULT false NOT NULL,
    modo_solicitud text DEFAULT 'aprobacion'::text NOT NULL,
    CONSTRAINT planes_modo_check CHECK (modo_solicitud IN ('directo', 'aprobacion', 'voucher')),
    CONSTRAINT planes_descripcion_check CHECK (length(descripcion) <= 400),
    CONSTRAINT planes_nombre_check CHECK (((length(TRIM(BOTH FROM nombre)) >= 1) AND (length(TRIM(BOTH FROM nombre)) <= 80))),
    CONSTRAINT planes_periodicidad_check CHECK ((periodicidad = ANY (ARRAY['mensual'::text, 'semanal'::text, 'unica'::text, 'sin_confirmar'::text]))),
    CONSTRAINT planes_tipo_check CHECK ((tipo = ANY (ARRAY['mensualidad'::text, 'servicio'::text])))
);

CREATE TABLE public.productos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    descripcion text,
    imagen_ruta text,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    creado_por uuid NOT NULL,
    archivado_en timestamp with time zone,
    archivado_por uuid,
    marca text,
    categoria_id uuid,
    CONSTRAINT productos_check CHECK (((archivado_en IS NULL) = (archivado_por IS NULL))),
    CONSTRAINT productos_descripcion_check CHECK (((descripcion IS NULL) OR ((length(descripcion) >= 1) AND (length(descripcion) <= 600)))),
    CONSTRAINT productos_nombre_check CHECK (((length(nombre) >= 1) AND (length(nombre) <= 120)))
);

CREATE TABLE public.programador_emision (
    id boolean DEFAULT true NOT NULL,
    pausado boolean DEFAULT true NOT NULL,
    lote_maximo smallint DEFAULT 25 NOT NULL,
    ultima_ejecucion_en timestamp with time zone,
    ultima_fecha_referencia date,
    actualizado_por uuid,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT programador_emision_id_check CHECK (id),
    CONSTRAINT programador_emision_lote_maximo_check CHECK (((lote_maximo >= 1) AND (lote_maximo <= 200)))
);

CREATE TABLE public.propuesta_lineas (
    propuesta_id uuid NOT NULL,
    cargo_id uuid NOT NULL,
    importe_centavos integer NOT NULL,
    cargo_importe_centavos integer NOT NULL,
    pendiente_centavos integer NOT NULL,
    CONSTRAINT propuesta_lineas_cargo_importe_centavos_check CHECK ((cargo_importe_centavos > 0)),
    CONSTRAINT propuesta_lineas_check CHECK ((pendiente_centavos >= importe_centavos)),
    CONSTRAINT propuesta_lineas_importe_centavos_check CHECK (((importe_centavos >= 1) AND (importe_centavos <= 50000000)))
);

CREATE TABLE public.propuestas_pago (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pago_id uuid NOT NULL,
    modo text NOT NULL,
    declarado_centavos integer NOT NULL,
    lineas_centavos integer NOT NULL,
    credito_centavos integer NOT NULL,
    por_asignar_centavos integer NOT NULL,
    sustituye_pago_id uuid,
    huella text NOT NULL,
    enviada_por uuid NOT NULL,
    enviada_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT propuestas_pago_check CHECK ((((lineas_centavos + credito_centavos) + por_asignar_centavos) = declarado_centavos)),
    CONSTRAINT propuestas_pago_check1 CHECK (((modo <> 'cargos'::text) OR ((lineas_centavos > 0) AND (por_asignar_centavos = 0)))),
    CONSTRAINT propuestas_pago_check2 CHECK (((modo <> 'anticipo'::text) OR (credito_centavos = declarado_centavos))),
    CONSTRAINT propuestas_pago_check3 CHECK (((modo <> 'ayuda'::text) OR (por_asignar_centavos = declarado_centavos))),
    CONSTRAINT propuestas_pago_check4 CHECK ((sustituye_pago_id IS DISTINCT FROM pago_id)),
    CONSTRAINT propuestas_pago_credito_centavos_check CHECK ((credito_centavos >= 0)),
    CONSTRAINT propuestas_pago_declarado_centavos_check CHECK (((declarado_centavos >= 1) AND (declarado_centavos <= 50000000))),
    CONSTRAINT propuestas_pago_huella_check CHECK ((huella ~ '^[0-9a-f]{32}$'::text)),
    CONSTRAINT propuestas_pago_lineas_centavos_check CHECK ((lineas_centavos >= 0)),
    CONSTRAINT propuestas_pago_modo_check CHECK ((modo = ANY (ARRAY['cargos'::text, 'anticipo'::text, 'ayuda'::text]))),
    CONSTRAINT propuestas_pago_por_asignar_centavos_check CHECK ((por_asignar_centavos >= 0))
);

CREATE TABLE public.registro_cambios (
    id bigint NOT NULL,
    entidad text NOT NULL,
    entidad_id uuid NOT NULL,
    alumno_id uuid,
    accion text NOT NULL,
    detalle jsonb DEFAULT '{}'::jsonb NOT NULL,
    actor uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    area_id uuid
);

CREATE TABLE public.reglas_cobro (
    clave text NOT NULL,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    porcentaje smallint,
    opcion text,
    actualizado_en timestamp with time zone,
    actualizado_por uuid,
    CONSTRAINT reglas_cobro_check CHECK (((clave = 'acumulacion_beneficios'::text) OR (opcion IS NULL))),
    CONSTRAINT reglas_cobro_check1 CHECK (((clave <> 'acumulacion_beneficios'::text) OR (porcentaje IS NULL))),
    CONSTRAINT reglas_cobro_clave_check CHECK ((clave = ANY (ARRAY['descuento_segundo_hermano'::text, 'descuento_tercer_hermano'::text, 'acumulacion_beneficios'::text]))),
    CONSTRAINT reglas_cobro_opcion_check CHECK ((opcion = ANY (ARRAY['no_acumula'::text, 'acumula'::text]))),
    CONSTRAINT reglas_cobro_porcentaje_check CHECK (((porcentaje >= 0) AND (porcentaje <= 100)))
);

CREATE TABLE public.series_actividad (
    id uuid NOT NULL,
    tipo text NOT NULL,
    titulo text,
    dias smallint[] NOT NULL,
    desde date NOT NULL,
    hasta date NOT NULL,
    hora time without time zone NOT NULL,
    duracion_min integer NOT NULL,
    ubicacion_id uuid,
    entrenador_id uuid,
    creado_por uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    categoria_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    punto_encuentro text,
    descripcion text,
    CONSTRAINT series_actividad_check CHECK ((hasta >= desde)),
    CONSTRAINT series_actividad_dias_check CHECK ((((cardinality(dias) >= 1) AND (cardinality(dias) <= 7)) AND (dias <@ ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint, (7)::smallint]))),
    CONSTRAINT series_actividad_duracion_min_check CHECK (((duracion_min >= 15) AND (duracion_min <= 20160))),
    CONSTRAINT series_actividad_tipo_check CHECK ((tipo = ANY (ARRAY['entrenamiento'::text, 'rodada'::text, 'carrera'::text, 'competencia'::text, 'campamento'::text, 'evento'::text]))),
    CONSTRAINT series_actividad_titulo_check CHECK (((titulo IS NULL) OR ((length(titulo) >= 1) AND (length(titulo) <= 120))))
);

CREATE TABLE public.sesion_historial (
    id bigint NOT NULL,
    sesion_id uuid NOT NULL,
    accion text NOT NULL,
    alcance text,
    anterior jsonb,
    nuevo jsonb NOT NULL,
    motivo text,
    actor uuid NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sesion_historial_accion_check CHECK ((accion = ANY (ARRAY['programar'::text, 'modificar'::text, 'cancelar'::text, 'restaurar'::text]))),
    CONSTRAINT sesion_historial_alcance_check CHECK ((alcance = ANY (ARRAY['una'::text, 'futuras'::text])))
);

CREATE TABLE public.tienda_configuracion (
    id boolean DEFAULT true NOT NULL,
    dias_reserva integer DEFAULT 3 NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_por uuid,
    CONSTRAINT tienda_configuracion_dias_reserva_check CHECK (((dias_reserva >= 1) AND (dias_reserva <= 30))),
    CONSTRAINT tienda_configuracion_id_check CHECK (id)
);

CREATE TABLE public.tipos_documento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    orden integer DEFAULT 0 NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    CONSTRAINT tipos_documento_nombre_check CHECK (((length(TRIM(BOTH FROM nombre)) >= 1) AND (length(TRIM(BOTH FROM nombre)) <= 80)))
);

CREATE TABLE public.variantes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    producto_id uuid NOT NULL,
    nombre text NOT NULL,
    precio_centavos integer NOT NULL,
    existencias integer DEFAULT 0 NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    sku text,
    minimo integer DEFAULT 2 NOT NULL,
    CONSTRAINT variantes_existencias_check CHECK ((existencias >= 0)),
    CONSTRAINT variantes_nombre_check CHECK (((length(nombre) >= 1) AND (length(nombre) <= 80))),
    CONSTRAINT variantes_precio_centavos_check CHECK (((precio_centavos >= 1) AND (precio_centavos <= 50000000)))
);

CREATE TABLE public.wa_auditoria (
    id bigint NOT NULL,
    accion text NOT NULL,
    entidad text NOT NULL,
    entidad_id text,
    detalle jsonb DEFAULT '{}'::jsonb NOT NULL,
    actor uuid,
    origen text NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_auditoria_origen_check CHECK ((origen = ANY (ARRAY['administracion'::text, 'familia'::text, 'whatsapp'::text, 'servidor'::text])))
);

CREATE TABLE public.wa_configuracion (
    id boolean DEFAULT true NOT NULL,
    modo text DEFAULT 'simulacion'::text NOT NULL,
    pausada boolean DEFAULT false NOT NULL,
    pausa_motivo text,
    alerta_centavos integer DEFAULT 1500 NOT NULL,
    tope_centavos integer DEFAULT 2500 NOT NULL,
    retencion_dias integer DEFAULT 90 NOT NULL,
    sesion_minutos integer DEFAULT 10 NOT NULL,
    numero_visible text,
    portal_url text,
    metodos_pago text DEFAULT 'Transferencia bancaria: registra el comprobante en el portal de familias. Efectivo: en la oficina del club.'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    actualizado_por uuid,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_configuracion_alerta_centavos_check CHECK ((alerta_centavos > 0)),
    CONSTRAINT wa_configuracion_check CHECK ((alerta_centavos <= tope_centavos)),
    CONSTRAINT wa_configuracion_check1 CHECK ((pausada = (pausa_motivo IS NOT NULL))),
    CONSTRAINT wa_configuracion_id_check CHECK (id),
    CONSTRAINT wa_configuracion_metodos_pago_check CHECK (((length(metodos_pago) >= 1) AND (length(metodos_pago) <= 600))),
    CONSTRAINT wa_configuracion_modo_check CHECK ((modo = ANY (ARRAY['simulacion'::text, 'pruebas'::text]))),
    CONSTRAINT wa_configuracion_numero_visible_check CHECK (((numero_visible IS NULL) OR (numero_visible ~ '^\+[1-9][0-9]{7,14}$'::text))),
    CONSTRAINT wa_configuracion_pausa_motivo_check CHECK (((pausa_motivo IS NULL) OR ((length(pausa_motivo) >= 1) AND (length(pausa_motivo) <= 200)))),
    CONSTRAINT wa_configuracion_portal_url_check CHECK (((portal_url IS NULL) OR (portal_url ~ '^https://[^\s]{3,200}$'::text))),
    CONSTRAINT wa_configuracion_retencion_dias_check CHECK (((retencion_dias >= 7) AND (retencion_dias <= 730))),
    CONSTRAINT wa_configuracion_sesion_minutos_check CHECK (((sesion_minutos >= 2) AND (sesion_minutos <= 60))),
    CONSTRAINT wa_configuracion_tope_centavos_check CHECK ((tope_centavos > 0))
);

CREATE TABLE public.wa_consentimientos (
    id bigint NOT NULL,
    contacto_id uuid NOT NULL,
    finalidad text NOT NULL,
    otorgado boolean NOT NULL,
    origen text NOT NULL,
    actor uuid,
    texto_version text NOT NULL,
    registrado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_consentimientos_check CHECK (((otorgado = false) OR (origen = 'portal'::text))),
    CONSTRAINT wa_consentimientos_finalidad_check CHECK ((finalidad = ANY (ARRAY['cobros'::text, 'agenda'::text, 'tienda'::text, 'consultas'::text]))),
    CONSTRAINT wa_consentimientos_origen_check CHECK ((origen = ANY (ARRAY['portal'::text, 'whatsapp'::text, 'administracion'::text]))),
    CONSTRAINT wa_consentimientos_texto_version_check CHECK ((texto_version ~ '^C[0-9]{1,3}$'::text))
);

CREATE TABLE public.wa_contactos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    familia_id uuid NOT NULL,
    user_id uuid NOT NULL,
    telefono text NOT NULL,
    estado text DEFAULT 'verificado'::text NOT NULL,
    verificado_en timestamp with time zone DEFAULT now() NOT NULL,
    baja_en timestamp with time zone,
    baja_origen text,
    baja_motivo text,
    CONSTRAINT wa_contactos_baja_motivo_check CHECK (((baja_motivo IS NULL) OR ((length(baja_motivo) >= 1) AND (length(baja_motivo) <= 200)))),
    CONSTRAINT wa_contactos_baja_origen_check CHECK ((baja_origen = ANY (ARRAY['familia'::text, 'whatsapp'::text, 'administracion'::text]))),
    CONSTRAINT wa_contactos_check CHECK ((((estado = 'baja'::text) = (baja_en IS NOT NULL)) AND ((baja_en IS NULL) = (baja_origen IS NULL)))),
    CONSTRAINT wa_contactos_estado_check CHECK ((estado = ANY (ARRAY['verificado'::text, 'baja'::text]))),
    CONSTRAINT wa_contactos_telefono_check CHECK ((telefono ~ '^\+[1-9][0-9]{7,14}$'::text))
);

CREATE TABLE public.wa_desafios (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    familia_id uuid NOT NULL,
    user_id uuid NOT NULL,
    telefono text NOT NULL,
    codigo_hash text NOT NULL,
    finalidades text[] NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    expira_en timestamp with time zone NOT NULL,
    intentos integer DEFAULT 0 NOT NULL,
    usado_en timestamp with time zone,
    anulado_en timestamp with time zone,
    contacto_id uuid,
    CONSTRAINT wa_desafios_codigo_hash_check CHECK ((codigo_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT wa_desafios_finalidades_check CHECK ((((cardinality(finalidades) >= 1) AND (cardinality(finalidades) <= 4)) AND (finalidades <@ ARRAY['cobros'::text, 'agenda'::text, 'tienda'::text, 'consultas'::text]))),
    CONSTRAINT wa_desafios_intentos_check CHECK (((intentos >= 0) AND (intentos <= 5))),
    CONSTRAINT wa_desafios_telefono_check CHECK ((telefono ~ '^\+[1-9][0-9]{7,14}$'::text))
);

CREATE TABLE public.wa_entradas (
    id bigint NOT NULL,
    wamid text NOT NULL,
    telefono text NOT NULL,
    tipo text NOT NULL,
    texto text,
    respuesta_id text,
    ocurrido_en timestamp with time zone NOT NULL,
    recibido_en timestamp with time zone DEFAULT now() NOT NULL,
    procesado_en timestamp with time zone,
    resultado text,
    efecto text,
    CONSTRAINT wa_entradas_respuesta_id_check CHECK (((respuesta_id IS NULL) OR (length(respuesta_id) <= 200))),
    CONSTRAINT wa_entradas_resultado_check CHECK (((resultado IS NULL) OR (length(resultado) <= 80))),
    CONSTRAINT wa_entradas_telefono_check CHECK ((telefono ~ '^\+[1-9][0-9]{7,14}$'::text)),
    CONSTRAINT wa_entradas_texto_check CHECK (((texto IS NULL) OR (length(texto) <= 1000))),
    CONSTRAINT wa_entradas_tipo_check CHECK (((length(tipo) >= 1) AND (length(tipo) <= 40))),
    CONSTRAINT wa_entradas_wamid_check CHECK (((length(wamid) >= 1) AND (length(wamid) <= 200)))
);

CREATE TABLE public.wa_estados (
    id bigint NOT NULL,
    wamid text NOT NULL,
    estado text NOT NULL,
    ocurrido_en timestamp with time zone NOT NULL,
    recibido_en timestamp with time zone DEFAULT now() NOT NULL,
    envio_id uuid,
    facturable boolean,
    categoria_precio text,
    codigo_error text,
    aplicado_en timestamp with time zone,
    CONSTRAINT wa_estados_categoria_precio_check CHECK (((categoria_precio IS NULL) OR (length(categoria_precio) <= 40))),
    CONSTRAINT wa_estados_codigo_error_check CHECK (((codigo_error IS NULL) OR (length(codigo_error) <= 40))),
    CONSTRAINT wa_estados_estado_check CHECK ((estado = ANY (ARRAY['sent'::text, 'delivered'::text, 'read'::text, 'failed'::text]))),
    CONSTRAINT wa_estados_wamid_check CHECK (((length(wamid) >= 1) AND (length(wamid) <= 200)))
);

CREATE TABLE public.wa_intentos (
    envio_id uuid NOT NULL,
    numero integer NOT NULL,
    iniciado_en timestamp with time zone NOT NULL,
    terminado_en timestamp with time zone,
    resultado text,
    codigo text,
    detalle text,
    http integer,
    CONSTRAINT wa_intentos_codigo_check CHECK (((codigo IS NULL) OR (length(codigo) <= 40))),
    CONSTRAINT wa_intentos_detalle_check CHECK (((detalle IS NULL) OR (length(detalle) <= 300))),
    CONSTRAINT wa_intentos_numero_check CHECK ((numero > 0)),
    CONSTRAINT wa_intentos_resultado_check CHECK ((resultado = ANY (ARRAY['aceptado'::text, 'transitorio'::text, 'permanente'::text, 'ambiguo'::text, 'vencido'::text])))
);

CREATE TABLE public.wa_omisiones (
    id bigint NOT NULL,
    regla_id uuid NOT NULL,
    regla_version integer NOT NULL,
    familia_id uuid,
    contacto_id uuid,
    unidad text NOT NULL,
    ocurrencia timestamp with time zone NOT NULL,
    motivo text NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_omisiones_motivo_check CHECK (((length(motivo) >= 1) AND (length(motivo) <= 80)))
);

CREATE TABLE public.wa_presupuesto (
    mes date NOT NULL,
    simulado boolean NOT NULL,
    reservado_micros bigint DEFAULT 0 NOT NULL,
    consumido_micros bigint DEFAULT 0 NOT NULL,
    alerta_en timestamp with time zone,
    tope_alcanzado_en timestamp with time zone,
    CONSTRAINT wa_presupuesto_consumido_micros_check CHECK ((consumido_micros >= 0)),
    CONSTRAINT wa_presupuesto_mes_check CHECK ((EXTRACT(day FROM mes) = (1)::numeric)),
    CONSTRAINT wa_presupuesto_reservado_micros_check CHECK ((reservado_micros >= 0))
);

CREATE TABLE public.wa_regla_versiones (
    regla_id uuid NOT NULL,
    version integer NOT NULL,
    nombre text NOT NULL,
    definicion jsonb NOT NULL,
    nota text,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_regla_versiones_nota_check CHECK (((nota IS NULL) OR ((length(nota) >= 1) AND (length(nota) <= 200)))),
    CONSTRAINT wa_regla_versiones_version_check CHECK ((version > 0))
);

CREATE TABLE public.wa_reglas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    proposito text NOT NULL,
    estado text DEFAULT 'borrador'::text NOT NULL,
    version_actual integer DEFAULT 1 NOT NULL,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_reglas_estado_check CHECK ((estado = ANY (ARRAY['borrador'::text, 'activa'::text, 'pausada'::text, 'archivada'::text]))),
    CONSTRAINT wa_reglas_nombre_check CHECK (((length(nombre) >= 1) AND (length(nombre) <= 80))),
    CONSTRAINT wa_reglas_proposito_check CHECK ((proposito = ANY (ARRAY['cobros'::text, 'pagos'::text, 'agenda'::text, 'tienda'::text])))
);

CREATE TABLE public.wa_sesiones_bot (
    telefono text NOT NULL,
    estado jsonb DEFAULT '{}'::jsonb NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    expira_en timestamp with time zone NOT NULL,
    CONSTRAINT wa_sesiones_bot_telefono_check CHECK ((telefono ~ '^\+[1-9][0-9]{7,14}$'::text))
);

CREATE TABLE public.wa_tarifas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mercado text NOT NULL,
    prefijo text NOT NULL,
    categoria text NOT NULL,
    moneda text DEFAULT 'MXN'::text NOT NULL,
    micros bigint NOT NULL,
    franquicia_mensual integer DEFAULT 0 NOT NULL,
    gratis_en_ventana boolean DEFAULT false NOT NULL,
    vigente_desde date NOT NULL,
    vigente_hasta date,
    fuente_url text NOT NULL,
    verificada_en date NOT NULL,
    nota text,
    creado_por uuid,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wa_tarifas_categoria_check CHECK ((categoria = ANY (ARRAY['utility'::text, 'marketing'::text, 'authentication'::text, 'service'::text]))),
    CONSTRAINT wa_tarifas_check CHECK (((vigente_hasta IS NULL) OR (vigente_hasta >= vigente_desde))),
    CONSTRAINT wa_tarifas_franquicia_mensual_check CHECK (((franquicia_mensual >= 0) AND (franquicia_mensual <= 100000))),
    CONSTRAINT wa_tarifas_fuente_url_check CHECK ((fuente_url ~ '^https://[^\s]{3,250}$'::text)),
    CONSTRAINT wa_tarifas_mercado_check CHECK (((length(mercado) >= 1) AND (length(mercado) <= 80))),
    CONSTRAINT wa_tarifas_micros_check CHECK (((micros >= 0) AND (micros <= 50000000))),
    CONSTRAINT wa_tarifas_moneda_check CHECK ((moneda = 'MXN'::text)),
    CONSTRAINT wa_tarifas_nota_check CHECK (((nota IS NULL) OR ((length(nota) >= 1) AND (length(nota) <= 300)))),
    CONSTRAINT wa_tarifas_prefijo_check CHECK ((prefijo ~ '^\+[1-9][0-9]{0,3}$'::text))
);

CREATE TABLE public.ubicaciones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nombre text NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    archivado_en timestamp with time zone,
    enlace text,
    CONSTRAINT ubicaciones_nombre_check CHECK (((length(TRIM(BOTH FROM nombre)) >= 1) AND (length(TRIM(BOTH FROM nombre)) <= 80)))
);

ALTER TABLE public.cola_eventos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.cola_eventos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.cronograma_historial ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.cronograma_historial_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.envio_intentos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.envio_intentos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.galeria_fotos ALTER COLUMN orden ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.galeria_fotos_orden_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.pedidos ALTER COLUMN numero ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.pedidos_numero_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.registro_cambios ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.registro_cambios_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.sesion_historial ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.sesion_historial_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.wa_auditoria ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.wa_auditoria_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.wa_consentimientos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.wa_consentimientos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.wa_entradas ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.wa_entradas_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.wa_estados ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.wa_estados_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.wa_omisiones ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.wa_omisiones_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

create table public.administrador_areas (
  user_id uuid not null, area_id uuid not null references public.areas_financieras (id),
  nivel text not null default 'gestion' check (nivel in ('consulta', 'gestion')), primary key (user_id, area_id));
create table public.entrenador_categorias (entrenador_id uuid not null, categoria_id uuid not null, primary key (entrenador_id, categoria_id));
create table public.mecanicos (
  id uuid primary key default gen_random_uuid(), nombre text not null check (length(nombre) between 1 and 80), user_id uuid unique references auth.users (id),
  puede_cotizar boolean not null default false, creado_en timestamptz not null default now(), archivado_en timestamptz);
create table public.alumno_datos (
  alumno_id uuid primary key, fecha_nacimiento date, telefono text, emergencia_nombre text, emergencia_telefono text, emergencia_parentesco text,
  actualizado_por uuid references auth.users (id), actualizado_en timestamptz not null default now());
create table public.alumno_medico (
  alumno_id uuid primary key, tipo_sangre text, alergias text, condiciones text, medicamentos text, seguro text,
  actualizado_por uuid references auth.users (id), actualizado_en timestamptz not null default now());
create table public.pausas_plan (
  id uuid primary key default gen_random_uuid(), asignacion_id uuid not null, desde date not null, hasta date not null check (hasta >= desde), motivo text not null,
  creado_por uuid not null references auth.users (id), creado_en timestamptz not null default now(), anulada_en timestamptz, anulada_por uuid references auth.users (id),
  exclude using gist (asignacion_id with =, daterange(desde, hasta, '[]') with &&) where (anulada_en is null));
create table public.devoluciones (
  id uuid primary key default gen_random_uuid(), area_id uuid not null, pago_id uuid not null, movimiento_id uuid not null unique,
  importe_centavos integer not null check (importe_centavos between 1 and 50000000), fecha date not null, motivo text not null,
  creado_por uuid not null references auth.users (id), creado_en timestamptz not null default now(), clave_operacion uuid not null unique,
  anulada_en timestamptz, anulada_por uuid references auth.users (id), motivo_anulacion text, clave_anulacion uuid unique,
  check ((anulada_en is null) = (motivo_anulacion is null)));
create table public.categorias_producto (
  id uuid primary key default gen_random_uuid(), nombre text not null unique check (length(nombre) between 1 and 60), orden integer not null default 0, archivada_en timestamptz);
create table public.bicicletas (
  id uuid primary key, familia_id uuid not null, alumno_id uuid, marca text not null, modelo text not null,
  tipo text not null default 'trail' check (tipo in ('xc', 'trail', 'enduro', 'dh', 'dirt', 'electrica', 'infantil', 'otra')), anio integer, talla text, rodada text, color text, serie text, notas text,
  creado_por uuid not null references auth.users (id), creado_en timestamptz not null default now(), archivada_en timestamptz);
create table public.taller_configuracion (id boolean primary key default true check (id), dias_vencimiento_taller integer not null default 7 check (dias_vencimiento_taller between 0 and 60));
create table public.vouchers (
  id uuid primary key default gen_random_uuid(), numero integer not null unique default privado.siguiente_numero('voucher'), area_id uuid not null, familia_id uuid not null, alumno_id uuid, bicicleta_id uuid, plan_id uuid,
  tipo text not null default 'mecanico' check (tipo in ('mecanico', 'servicio_especial', 'producto', 'otro')), titulo text not null, descripcion text not null,
  estado text not null default 'solicitado' check (estado in ('solicitado', 'en_revision', 'cotizado', 'aprobado', 'en_proceso', 'listo', 'entregado', 'cancelado')),
  mecanico_id uuid references public.mecanicos (id), cargo_id uuid unique, fecha_deseada date, prometido_para date, version integer not null default 1,
  creado_por uuid not null references auth.users (id), creado_en timestamptz not null default now(), actualizado_en timestamptz not null default now(), clave_operacion uuid not null unique,
  motivo_cancelacion text, clave_cancelacion uuid unique, entregado_en timestamptz, entregado_por uuid references auth.users (id), entregado_a text,
  check ((estado = 'cancelado') = (motivo_cancelacion is not null)), check ((estado = 'entregado') = (entregado_en is not null)),
  check (estado not in ('aprobado', 'en_proceso', 'listo', 'entregado') or cargo_id is not null), check (estado not in ('solicitado', 'en_revision', 'cotizado', 'cancelado') or cargo_id is null));
create table public.voucher_presupuestos (
  id uuid primary key default gen_random_uuid(), voucher_id uuid not null references public.vouchers (id), numero integer not null,
  estado text not null check (estado in ('borrador', 'enviado', 'aprobado', 'rechazado', 'sustituido')), diagnostico text not null, nota text, total_centavos integer not null check (total_centavos >= 0),
  creado_por uuid not null references auth.users (id), creado_en timestamptz not null default now(), enviado_en timestamptz, respondido_por uuid references auth.users (id), respondido_en timestamptz, motivo_respuesta text,
  clave_operacion uuid not null unique, clave_respuesta uuid unique, unique (voucher_id, numero));
create table public.voucher_presupuesto_lineas (
  id uuid primary key default gen_random_uuid(), presupuesto_id uuid not null references public.voucher_presupuestos (id), orden integer not null, tipo text not null check (tipo in ('mano_obra', 'refaccion')),
  descripcion text not null, variante_id uuid, cantidad integer not null check (cantidad between 1 and 100), precio_centavos integer not null check (precio_centavos >= 0), subtotal_centavos integer not null check (subtotal_centavos = cantidad * precio_centavos));
create table public.voucher_eventos (
  id bigint generated always as identity primary key, voucher_id uuid not null references public.vouchers (id), tipo text not null check (tipo in ('estado', 'avance', 'nota_interna', 'presupuesto', 'asignacion')),
  estado_de text, estado_a text, mensaje text, visible_cliente boolean not null, autor uuid not null references auth.users (id), autor_nombre text not null, autor_rol text not null, creado_en timestamptz not null default clock_timestamp());
create table public.voucher_fotos (
  id uuid primary key default gen_random_uuid(), voucher_id uuid not null references public.vouchers (id), ruta text not null unique, momento text not null check (momento in ('solicitud', 'recepcion', 'diagnostico', 'trabajo', 'entrega')),
  ancho integer not null check (ancho between 1 and 2400), alto integer not null check (alto between 1 and 2400), subida_por uuid not null references auth.users (id), creado_en timestamptz not null default clock_timestamp());
create table public.solicitudes_servicio (
  id uuid primary key default gen_random_uuid(), area_id uuid not null, familia_id uuid not null, alumno_id uuid, plan_id uuid not null, servicio text not null, cantidad integer not null check (cantidad between 1 and 20),
  importe_centavos integer, fecha_deseada date, nota text, estado text not null default 'solicitada' check (estado in ('solicitada', 'aprobada', 'rechazada', 'cancelada', 'atendida')), motivo text,
  cargo_id uuid, asignacion_id uuid, voucher_id uuid references public.vouchers (id), creado_por uuid not null references auth.users (id), creado_en timestamptz not null default now(),
  resuelta_por uuid references auth.users (id), resuelta_en timestamptz, clave_operacion uuid not null unique, check ((estado = 'rechazada') = (motivo is not null)));
