// Adaptador de la WhatsApp Cloud API (Graph). Recibe `fetch` inyectado para
// que las pruebas no usen la red. Nunca registra ni devuelve el token, y los
// detalles de error se recortan sin números de teléfono.

import { paraMeta } from "./telefono";
import type { Mensaje } from "./tipos";

export type EntornoMeta = {
  token: string | null;
  wabaId: string | null;
  phoneNumberId: string | null;
  appSecret: string | null;
  verifyToken: string | null;
  graphVersion: string | null;
  testRecipients: string | null;
  webhookUrl: string | null;
  allowTestSend: boolean;
};

export const variablesMeta = [
  "WA_TEST_TOKEN",
  "WA_TEST_WABA_ID",
  "WA_TEST_PHONE_NUMBER_ID",
  "WA_APP_SECRET",
  "WA_VERIFY_TOKEN",
  "WA_GRAPH_VERSION",
  "WA_TEST_RECIPIENT",
  "WA_WEBHOOK_URL",
  "WA_ALLOW_TEST_SEND",
] as const;

function valor(env: Record<string, string | undefined>, nombre: string): string | null {
  const v = env[nombre]?.trim();
  return v ? v : null;
}

export function leerEntornoMeta(env: Record<string, string | undefined> = process.env): EntornoMeta {
  return {
    token: valor(env, "WA_TEST_TOKEN"),
    wabaId: valor(env, "WA_TEST_WABA_ID"),
    phoneNumberId: valor(env, "WA_TEST_PHONE_NUMBER_ID"),
    appSecret: valor(env, "WA_APP_SECRET"),
    verifyToken: valor(env, "WA_VERIFY_TOKEN"),
    graphVersion: valor(env, "WA_GRAPH_VERSION"),
    testRecipients: valor(env, "WA_TEST_RECIPIENT"),
    webhookUrl: valor(env, "WA_WEBHOOK_URL"),
    allowTestSend: env.WA_ALLOW_TEST_SEND === "true",
  };
}

// Solo presencia: nunca el valor.
export function presencia(env: Record<string, string | undefined> = process.env): Record<string, boolean> {
  return Object.fromEntries(variablesMeta.map((n) => [n, n === "WA_ALLOW_TEST_SEND" ? env[n] === "true" : Boolean(env[n]?.trim())]));
}

export const patronVersion = /^v\d{2,3}\.\d$/;
const patronId = /^\d{5,30}$/;

export function urlGraph(version: string, ruta: string): string {
  if (!patronVersion.test(version)) throw new Error("WA_GRAPH_VERSION debe tener la forma vNN.N.");
  return `https://graph.facebook.com/${version}/${ruta}`;
}

// ─── Mensajes ───────────────────────────────────────────────────────────────

export type Saliente =
  | { tipo: "plantilla"; clave: string; idioma: string; parametros: string[] }
  | Mensaje;

function recortar(texto: string, maximo: number): string {
  return texto.length <= maximo ? texto : `${texto.slice(0, maximo - 1)}…`;
}

// Cuerpo de la llamada /messages. `referencia` vuelve en los estados del
// webhook (biz_opaque_callback_data) y permite conciliar respuestas perdidas.
export function cuerpoMensaje(para: string, mensaje: Saliente, referencia: string): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: paraMeta(para), biz_opaque_callback_data: referencia };
  switch (mensaje.tipo) {
    case "plantilla":
      return {
        ...base,
        type: "template",
        template: {
          name: mensaje.clave,
          language: { code: mensaje.idioma },
          components: mensaje.parametros.length === 0 ? [] : [{ type: "body", parameters: mensaje.parametros.map((p) => ({ type: "text", text: recortar(p, 200) })) }],
        },
      };
    case "texto":
      return { ...base, type: "text", text: { body: recortar(mensaje.texto, 4096), preview_url: false } };
    case "botones":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: recortar(mensaje.texto, 1024) },
          action: { buttons: mensaje.botones.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: recortar(b.titulo, 20) } })) },
        },
      };
    case "lista":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: recortar(mensaje.texto, 1024) },
          action: {
            button: recortar(mensaje.boton, 20),
            sections: [
              {
                title: "Opciones",
                rows: mensaje.filas.slice(0, 10).map((f) => ({
                  id: f.id,
                  title: recortar(f.titulo, 24),
                  ...(f.descripcion ? { description: recortar(f.descripcion, 72) } : {}),
                })),
              },
            ],
          },
        },
      };
  }
}

// ─── Resultado de un envío ─────────────────────────────────────────────────

export type ResultadoEnvio =
  | { resultado: "aceptado"; wamid: string; http?: number }
  | { resultado: "transitorio" | "permanente" | "ambiguo"; codigo: string; detalle: string; http?: number };

const transitorios = new Set([1, 2, 4, 17, 80007, 130429, 131000, 131016, 131048, 131056, 133004]);

function limpiarDetalle(texto: string): string {
  return texto.replace(/\+?\d{8,15}/g, "[número]").replace(/EAA[A-Za-z0-9]+/g, "[token]").slice(0, 300);
}

export function clasificarRespuesta(http: number, cuerpo: unknown): ResultadoEnvio {
  const datos = (cuerpo ?? {}) as { messages?: { id?: string }[]; error?: { code?: number; message?: string; error_subcode?: number } };
  if (http >= 200 && http < 300) {
    const wamid = datos.messages?.[0]?.id;
    if (typeof wamid === "string" && wamid.length > 0) return { resultado: "aceptado", wamid, http };
    return { resultado: "ambiguo", codigo: "respuesta_sin_id", detalle: "Respuesta correcta sin identificador del mensaje.", http };
  }
  const codigo = datos.error?.code;
  const detalle = limpiarDetalle(datos.error?.message ?? `HTTP ${http}`);
  if (http === 502 || http === 503 || http === 504) return { resultado: "ambiguo", codigo: `http_${http}`, detalle, http };
  if (http === 429 || (codigo !== undefined && transitorios.has(codigo)) || http >= 500) {
    return { resultado: "transitorio", codigo: codigo !== undefined ? `meta_${codigo}` : `http_${http}`, detalle, http };
  }
  return { resultado: "permanente", codigo: codigo === 190 ? "token_invalido" : codigo !== undefined ? `meta_${codigo}` : `http_${http}`, detalle, http };
}

// Error de red: si la conexión no llegó a establecerse, no salió nada
// (transitorio); si pudo salir (tiempo agotado, corte), queda por conciliar.
export function clasificarFallo(error: unknown): ResultadoEnvio {
  const causa = (error as { cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code;
  if (causa && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ERR_INVALID_URL"].includes(causa)) {
    return { resultado: "transitorio", codigo: "red_sin_conexion", detalle: "No se pudo conectar con Meta." };
  }
  return { resultado: "ambiguo", codigo: "red_incierta", detalle: "Se perdió la respuesta de Meta; se concilia antes de repetir." };
}

export async function enviarAMeta(entorno: EntornoMeta, para: string, mensaje: Saliente, referencia: string, f: typeof fetch): Promise<ResultadoEnvio> {
  if (!entorno.token || !entorno.phoneNumberId || !entorno.graphVersion) {
    return { resultado: "permanente", codigo: "configuracion_incompleta", detalle: "Faltan variables de Meta en el servidor." };
  }
  if (!patronId.test(entorno.phoneNumberId) || !patronVersion.test(entorno.graphVersion)) {
    return { resultado: "permanente", codigo: "configuracion_invalida", detalle: "Revisa WA_TEST_PHONE_NUMBER_ID y WA_GRAPH_VERSION." };
  }
  let respuesta: Response;
  try {
    respuesta = await f(urlGraph(entorno.graphVersion, `${entorno.phoneNumberId}/messages`), {
      method: "POST",
      headers: { authorization: `Bearer ${entorno.token}`, "content-type": "application/json" },
      body: JSON.stringify(cuerpoMensaje(para, mensaje, referencia)),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (e) {
    return clasificarFallo(e);
  }
  let cuerpo: unknown = null;
  try {
    cuerpo = await respuesta.json();
  } catch {
    cuerpo = null;
  }
  return clasificarRespuesta(respuesta.status, cuerpo);
}

// ─── Diagnóstico de solo lectura ───────────────────────────────────────────

export type Comprobacion = { nombre: string; estado: "ok" | "aviso" | "error" | "pendiente"; detalle: string };
export type Diagnostico = {
  ejecutado_en: string;
  variables: Record<string, boolean>;
  acceso: Comprobacion[];
  caducidad: Comprobacion[];
  permisos: Comprobacion[];
  remitente: Comprobacion[];
  webhook: Comprobacion[];
  plantillas: { nombre: string; idioma: string; categoria: string; estado: string }[];
  pendientes: string[];
};

async function leer(f: typeof fetch, url: string, token: string): Promise<{ ok: boolean; status: number; datos: Record<string, unknown> }> {
  try {
    const r = await f(url, { method: "GET", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    let datos: Record<string, unknown> = {};
    try {
      datos = (await r.json()) as Record<string, unknown>;
    } catch {
      datos = {};
    }
    return { ok: r.ok, status: r.status, datos };
  } catch (e) {
    const causa = (e as { cause?: { code?: string } })?.cause?.code;
    return { ok: false, status: 0, datos: { error: { message: causa ? `Sin conexión (${causa}).` : "Sin conexión con graph.facebook.com." } } };
  }
}

function mensajeError(datos: Record<string, unknown>): string {
  const e = datos.error as { message?: string; code?: number } | undefined;
  return limpiarDetalle(e?.message ? `${e.message}${e.code ? ` (código ${e.code})` : ""}` : "Respuesta sin detalle.");
}

export async function diagnosticar(entorno: EntornoMeta, env: Record<string, string | undefined>, f: typeof fetch, ahora = new Date()): Promise<Diagnostico> {
  const d: Diagnostico = {
    ejecutado_en: ahora.toISOString(),
    variables: presencia(env),
    acceso: [],
    caducidad: [],
    permisos: [],
    remitente: [],
    webhook: [],
    plantillas: [],
    pendientes: [],
  };
  const faltan = variablesMeta.filter((n) => n !== "WA_ALLOW_TEST_SEND" && !d.variables[n]);
  if (faltan.length > 0) {
    d.acceso.push({ nombre: "Variables del servidor", estado: "error", detalle: `Faltan: ${faltan.join(", ")}.` });
  } else {
    d.acceso.push({ nombre: "Variables del servidor", estado: "ok", detalle: "Todas presentes (valores no mostrados)." });
  }
  if (entorno.graphVersion && !patronVersion.test(entorno.graphVersion)) {
    d.acceso.push({ nombre: "Versión de Graph", estado: "error", detalle: "WA_GRAPH_VERSION debe tener la forma vNN.N." });
  }
  // Webhook: lo que se puede comprobar sin llamar a Meta.
  d.webhook.push(
    entorno.webhookUrl && /^https:\/\/[^\s/]+\/api\/whatsapp\/webhook$/.test(entorno.webhookUrl)
      ? { nombre: "URL del webhook", estado: "ok", detalle: "HTTPS y ruta /api/whatsapp/webhook." }
      : { nombre: "URL del webhook", estado: entorno.webhookUrl ? "error" : "pendiente", detalle: "Debe ser https://<dominio>/api/whatsapp/webhook." },
    { nombre: "Firma X-Hub-Signature-256", estado: entorno.appSecret ? "ok" : "pendiente", detalle: entorno.appSecret ? "Secreto de la app presente." : "Falta WA_APP_SECRET." },
    { nombre: "Token de verificación", estado: entorno.verifyToken ? "ok" : "pendiente", detalle: entorno.verifyToken ? "Presente." : "Falta WA_VERIFY_TOKEN." },
  );

  const puedeLlamar = entorno.token && entorno.graphVersion && patronVersion.test(entorno.graphVersion);
  if (!puedeLlamar) {
    d.pendientes.push("Configurar token y versión de Graph para comprobar acceso, caducidad, permisos y remitente.");
  } else {
    const v = entorno.graphVersion as string;
    const token = entorno.token as string;
    const dbg = await leer(f, `${urlGraph(v, "debug_token")}?input_token=${encodeURIComponent(token)}`, token);
    let appId: string | undefined;
    if (!dbg.ok) {
      d.acceso.push({ nombre: "Token", estado: "error", detalle: mensajeError(dbg.datos) });
      d.caducidad.push({ nombre: "Caducidad", estado: "pendiente", detalle: "No se pudo leer con este token." });
    } else {
      const info = (dbg.datos.data ?? {}) as { app_id?: string; is_valid?: boolean; expires_at?: number; data_access_expires_at?: number; scopes?: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[]; type?: string };
      d.acceso.push({ nombre: "Token", estado: info.is_valid ? "ok" : "error", detalle: info.is_valid ? `Válido (${info.type ?? "tipo no indicado"}).` : "Meta indica que el token no es válido." });
      if (info.is_valid && typeof info.app_id === "string" && patronId.test(info.app_id)) appId = info.app_id;
      const expira = info.expires_at ?? 0;
      d.caducidad.push(
        expira === 0
          ? { nombre: "Caducidad", estado: "ok", detalle: "No caduca (token de usuario del sistema)." }
          : {
              nombre: "Caducidad",
              estado: expira * 1000 - ahora.getTime() < 7 * 24 * 3600 * 1000 ? "aviso" : "ok",
              detalle: `Caduca el ${new Date(expira * 1000).toISOString().slice(0, 10)}. Un token temporal sirve solo para pruebas.`,
            },
      );
      const scopes = info.scopes ?? [];
      for (const s of ["whatsapp_business_messaging", "whatsapp_business_management"]) {
        d.permisos.push({ nombre: s, estado: scopes.includes(s) ? "ok" : "error", detalle: scopes.includes(s) ? "Concedido." : "No concedido." });
      }
      if (entorno.wabaId) {
        const objetivo = (info.granular_scopes ?? []).find((g) => g.scope === "whatsapp_business_messaging");
        const incluye = !objetivo?.target_ids || objetivo.target_ids.includes(entorno.wabaId);
        d.permisos.push({ nombre: "Alcance sobre la WABA", estado: incluye ? "ok" : "error", detalle: incluye ? "El token alcanza la WABA configurada." : "El token no incluye la WABA configurada." });
      }
    }
    if (entorno.phoneNumberId && patronId.test(entorno.phoneNumberId)) {
      const tel = await leer(f, `${urlGraph(v, entorno.phoneNumberId)}?fields=verified_name,code_verification_status,quality_rating,platform_type,name_status`, token);
      if (tel.ok) {
        d.remitente.push({ nombre: "Remitente", estado: "ok", detalle: `Nombre verificado: ${String(tel.datos.verified_name ?? "sin nombre")}. Calidad: ${String(tel.datos.quality_rating ?? "sin dato")}.` });
        d.remitente.push({ nombre: "Verificación del número", estado: tel.datos.code_verification_status === "VERIFIED" ? "ok" : "aviso", detalle: String(tel.datos.code_verification_status ?? "sin dato") });
      } else {
        d.remitente.push({ nombre: "Remitente", estado: "error", detalle: mensajeError(tel.datos) });
      }
    }
    if (entorno.wabaId && patronId.test(entorno.wabaId)) {
      const numeros = await leer(f, `${urlGraph(v, `${entorno.wabaId}/phone_numbers`)}?fields=id`, token);
      if (numeros.ok) {
        const ids = ((numeros.datos.data ?? []) as { id: string }[]).map((n) => n.id);
        const pertenece = entorno.phoneNumberId ? ids.includes(entorno.phoneNumberId) : false;
        d.remitente.push({ nombre: "Pertenencia a la WABA", estado: pertenece ? "ok" : "error", detalle: pertenece ? "El remitente pertenece a la WABA." : "El remitente no figura en la WABA." });
      } else {
        d.remitente.push({ nombre: "Pertenencia a la WABA", estado: "error", detalle: mensajeError(numeros.datos) });
      }
      const apps = await leer(f, urlGraph(v, `${entorno.wabaId}/subscribed_apps`), token);
      const nombreSuscripcion = "Suscripción de la app a la WABA";
      if (!apps.ok) {
        d.webhook.push({ nombre: nombreSuscripcion, estado: "error", detalle: mensajeError(apps.datos) });
      } else if (!appId || !Array.isArray(apps.datos.data)) {
        d.webhook.push({ nombre: nombreSuscripcion, estado: "pendiente", detalle: "Meta no devolvió la identidad de la app del token o la lista de suscripciones." });
      } else {
        const suscrita = apps.datos.data.some((app: { whatsapp_business_api_data?: { id?: string } } | null) =>
          app?.whatsapp_business_api_data?.id === appId,
        );
        const hayOtraPagina = Boolean((apps.datos.paging as { next?: string } | undefined)?.next);
        d.webhook.push({
          nombre: nombreSuscripcion,
          estado: suscrita ? "ok" : hayOtraPagina ? "pendiente" : "error",
          detalle: suscrita ? "La app del token está suscrita a la WABA." : hayOtraPagina
            ? "La app del token no figura en la primera página; revisa la lista completa en Meta."
            : "La app del token no figura entre las suscripciones a la WABA.",
        });
      }
      const plantillas = await leer(f, `${urlGraph(v, `${entorno.wabaId}/message_templates`)}?fields=name,status,language,category&limit=50`, token);
      if (plantillas.ok) {
        d.plantillas = ((plantillas.datos.data ?? []) as { name: string; status: string; language: string; category: string }[]).map((p) => ({
          nombre: p.name,
          idioma: p.language,
          categoria: p.category,
          estado: p.status,
        }));
      }
    }
  }
  d.pendientes.push(
    "La URL de retorno y los campos suscritos del webhook se revisan en el panel de la app de Meta (requiere token de app).",
    "Envío real de prueba: requiere WA_ALLOW_TEST_SEND=true, destinatario autorizado y la orden explícita del propietario.",
  );
  return d;
}
