"use server";

// Acciones de la administración y de las familias. Cada una valida el
// formulario y llama a una función `admin_*` o `familia_*` con la sesión de
// quien la usa: la base comprueba el rol, bloquea filas y audita. Planificar,
// procesar, diagnosticar y simular usan la clave privilegiada solo después de
// comprobar que la cuenta administra el área de la academia.

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirArea } from "../areas/areas";
import { exigirSesionFamiliar } from "../cuenta/sesion";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { responder } from "./bot";
import { simularRegla, categoriasReales } from "./datos";
import { validarDefinicion } from "./definicion";
import { crearMundoFicticio, datosBotFicticios, type EstadoSimulador } from "./ficticio";
import { diagnosticar, leerEntornoMeta, patronVersion, type Diagnostico } from "./meta";
import { planDePrueba, type PlanPrueba } from "./prueba";
import { planificar } from "./planificador";
import { despacharAhora, hashCodigo, planificarAhora, reglasParaPlanificar } from "./servidor";
import type { ResumenSimulacion } from "./simulacion";
import { normalizarTelefono } from "./telefono";
import { desdeMexico } from "./tiempo";
import { categoriasPlantilla, estadosMeta, finalidades, type CategoriaPrecio, type Mensaje } from "./tipos";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RUTA = "/admin/whatsapp";

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function deBase(e: { code?: string; message: string }): EstadoFormulario {
  if (e.code === "P0001" || e.code === "P0002") return error(e.message);
  if (e.code === "42501") return error("Esta cuenta no tiene permisos para hacer este cambio.");
  return error("No se pudo guardar el cambio. Inténtalo de nuevo; si se repite, avisa al responsable técnico.");
}

function texto(form: FormData, campo: string): string {
  const v = form.get(campo);
  return typeof v === "string" ? v.trim() : "";
}

function entero(form: FormData, campo: string): number | null {
  const v = texto(form, campo);
  return /^-?\d{1,9}$/.test(v) ? Number(v) : null;
}

// Pesos escritos con punto o coma a centavos enteros.
function centavos(form: FormData, campo: string): number | null {
  const v = texto(form, campo).replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
}

// Tarifa en pesos con hasta 6 decimales a micro-pesos enteros.
function micros(form: FormData, campo: string): number | null {
  const v = texto(form, campo).replace(",", ".");
  const m = /^(\d{1,2})(?:\.(\d{1,6}))?$/.exec(v);
  if (!m) return null;
  return Number(m[1]) * 1_000_000 + Number((m[2] ?? "").padEnd(6, "0"));
}

// El canal es del área con el módulo de academia: otra cuenta recibe 404.
function contexto(ruta: string = RUTA) {
  return exigirArea(ruta, "academia");
}

const soloConsulta = "Tu cuenta solo puede consultar esta área.";

async function admin(rpc: string, args: Record<string, unknown>, ok: string, rutas: string[] = [RUTA]): Promise<EstadoFormulario> {
  const { supabase } = await contexto();
  const { error: e } = await supabase.rpc(rpc, args);
  if (e) return deBase(e);
  for (const r of rutas) revalidatePath(r, "layout");
  return { ok, vez: Date.now() };
}

// ─── Configuración, pausa y modo ────────────────────────────────────────────

export async function guardarConfiguracion(_p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const alerta = centavos(form, "alerta");
  const tope = centavos(form, "tope");
  const retencion = entero(form, "retencion");
  const sesion = entero(form, "sesion");
  const version = entero(form, "version");
  if (alerta === null || tope === null || alerta <= 0 || tope <= 0) return error("Escribe la alerta y el tope en pesos, por ejemplo 300.00.");
  if (alerta > tope) return error("La alerta no puede superar el tope.");
  if (retencion === null || retencion < 7 || retencion > 730) return error("La retención va de 7 a 730 días.");
  if (sesion === null || sesion < 2 || sesion > 60) return error("La sesión del bot dura de 2 a 60 minutos.");
  const numero = texto(form, "numero");
  const numeroE164 = numero ? normalizarTelefono(numero) : null;
  if (numero && !numeroE164) return error("Escribe el número del equipo, por ejemplo 55 1234 5678.");
  const portal = texto(form, "portal");
  if (portal && !/^https:\/\/\S{3,200}$/.test(portal)) return error("El enlace del portal debe empezar por https://.");
  const metodos = texto(form, "metodos");
  if (!metodos || metodos.length > 600) return error("Describe los métodos de pago (hasta 600 caracteres).");
  return admin(
    "admin_wa_guardar_configuracion",
    { p_version: version, p_alerta_centavos: alerta, p_tope_centavos: tope, p_retencion_dias: retencion, p_sesion_minutos: sesion, p_numero_visible: numeroE164, p_portal_url: portal || null, p_metodos_pago: metodos },
    "Configuración guardada.",
  );
}

export async function pausarCanal(_p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const motivo = texto(form, "motivo");
  if (!motivo || motivo.length > 200) return error("Escribe el motivo de la pausa (hasta 200 caracteres).");
  return admin("admin_wa_pausar", { p_pausar: true, p_motivo: motivo }, "Canal en pausa: no sale ningún mensaje.");
}

export async function reanudarCanal(): Promise<EstadoFormulario> {
  return admin("admin_wa_pausar", { p_pausar: false, p_motivo: null }, "Canal reanudado.");
}

export async function cambiarModo(_p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const modo = texto(form, "modo");
  if (modo !== "simulacion" && modo !== "pruebas") return error("Ese modo no existe. Producción no está disponible.");
  if (modo === "pruebas") {
    const e = leerEntornoMeta();
    const faltan = [
      !e.token && "WA_TEST_TOKEN",
      !e.phoneNumberId && "WA_TEST_PHONE_NUMBER_ID",
      !(e.graphVersion && patronVersion.test(e.graphVersion)) && "WA_GRAPH_VERSION",
      !e.testRecipients && "WA_TEST_RECIPIENT",
      !e.appSecret && "WA_APP_SECRET",
    ].filter(Boolean);
    if (faltan.length > 0) return error(`Faltan variables del servidor para el modo de pruebas: ${faltan.join(", ")}.`);
  }
  return admin("admin_wa_cambiar_modo", { p_modo: modo }, modo === "pruebas" ? "Modo de pruebas: solo se envía a la lista autorizada." : "Modo de simulación: ningún mensaje sale del servidor.");
}

// ─── Plantillas ─────────────────────────────────────────────────────────────

export async function guardarPlantilla(_p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const clave = texto(form, "clave");
  if (!/^[a-z0-9_]{1,250}$/.test(clave)) return error("El nombre de la plantilla usa minúsculas, números y guiones bajos, igual que en Meta.");
  const idioma = texto(form, "idioma") || "es";
  if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(idioma)) return error("El idioma va como en Meta: es, es_MX o en_US.");
  const categoria = texto(form, "categoria");
  if (!(categoriasPlantilla as readonly string[]).includes(categoria)) return error("Elige la categoría de Meta.");
  const proposito = texto(form, "proposito");
  if (!["cobros", "pagos", "agenda", "tienda"].includes(proposito)) return error("Elige el propósito.");
  const cuerpo = texto(form, "cuerpo");
  if (!cuerpo || cuerpo.length > 1024) return error("Escribe el texto de la plantilla (hasta 1024 caracteres).");
  const variables = form.getAll("variables").map(String).filter(Boolean);
  return admin("admin_wa_guardar_plantilla", { p_clave: clave, p_idioma: idioma, p_categoria: categoria, p_proposito: proposito, p_cuerpo: cuerpo, p_variables: variables }, "Plantilla guardada como nueva versión en borrador.", [`${RUTA}/plantillas`]);
}

export async function estadoPlantilla(id: string, _p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const estado = texto(form, "estado");
  if (!(estadosMeta as readonly string[]).includes(estado)) return error("Elige el estado que indica Meta.");
  const nota = texto(form, "nota");
  if (nota.length > 200) return error("La nota admite hasta 200 caracteres.");
  return admin("admin_wa_estado_plantilla", { p_plantilla: id, p_estado: estado, p_nota: nota || null }, "Estado registrado.", [`${RUTA}/plantillas`]);
}

export async function archivarPlantilla(id: string, archivar: boolean): Promise<EstadoFormulario> {
  return admin("admin_wa_archivar_plantilla", { p_plantilla: id, p_archivar: archivar }, archivar ? "Plantilla archivada." : "Plantilla restaurada.", [`${RUTA}/plantillas`]);
}

// ─── Reglas ─────────────────────────────────────────────────────────────────

function leerRegla(form: FormData) {
  const nombre = texto(form, "nombre");
  if (!nombre || nombre.length > 80) return { error: "Escribe el nombre de la regla (hasta 80 caracteres)." } as const;
  let definicion: unknown;
  try {
    definicion = JSON.parse(texto(form, "definicion"));
  } catch {
    return { error: "La regla está incompleta. Recarga la página." } as const;
  }
  const v = validarDefinicion(texto(form, "proposito"), definicion);
  if ("error" in v) return { error: v.error } as const;
  const nota = texto(form, "nota");
  if (nota.length > 200) return { error: "La nota admite hasta 200 caracteres." } as const;
  return { nombre, nota: nota || null, ...v.datos } as const;
}

export async function guardarRegla(id: string | null, _p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerRegla(form);
  if ("error" in leido) return error(leido.error!);
  const { supabase } = await contexto();
  const { data, error: e } = await supabase.rpc("admin_wa_guardar_regla", {
    p_regla: id,
    p_version: id ? entero(form, "version") : null,
    p_nombre: leido.nombre,
    p_proposito: leido.proposito,
    p_definicion: leido.definicion,
    p_nota: leido.nota,
  });
  if (e) return deBase(e);
  const r = data as { regla: string; version: number };
  revalidatePath(`${RUTA}/reglas`, "layout");
  if (!id) redirect(`${RUTA}/reglas/${r.regla}`);
  return { ok: `Guardada como versión ${r.version}.`, vez: Date.now() };
}

export type EstadoSimulacion = { error?: string; resumen?: ResumenSimulacion & { categoria: CategoriaPrecio | null; plantillaAprobada: boolean }; vez?: number };

export async function simularDefinicion(id: string | null, _p: EstadoSimulacion, form: FormData): Promise<EstadoSimulacion> {
  const leido = leerRegla(form);
  if ("error" in leido) return { error: leido.error, vez: Date.now() };
  const { supabase } = await contexto();
  try {
    const resumen = await simularRegla(supabase, { id: id ?? "00000000-0000-4000-8000-000000000000", version: 0, proposito: leido.proposito, definicion: leido.definicion });
    return { resumen, vez: Date.now() };
  } catch {
    return { error: "No se pudo simular. Inténtalo de nuevo.", vez: Date.now() };
  }
}

export async function estadoRegla(id: string, version: number, accion: "activar" | "pausar" | "reanudar" | "archivar" | "restaurar"): Promise<EstadoFormulario> {
  const textos = { activar: "Regla activa.", pausar: "Regla en pausa.", reanudar: "Regla reanudada.", archivar: "Regla archivada; sus envíos pendientes se cancelaron.", restaurar: "Regla restaurada como borrador." };
  return admin("admin_wa_estado_regla", { p_regla: id, p_version: version, p_accion: accion }, textos[accion], [`${RUTA}/reglas`]);
}

export async function restaurarVersion(id: string, actual: number, desde: number): Promise<EstadoFormulario> {
  return admin("admin_wa_restaurar_version", { p_regla: id, p_version: actual, p_desde: desde }, `Versión ${desde} restaurada como nueva versión.`, [`${RUTA}/reglas`]);
}

export async function duplicarRegla(id: string): Promise<EstadoFormulario> {
  const { supabase } = await contexto();
  const { data, error: e } = await supabase.rpc("admin_wa_duplicar_regla", { p_regla: id });
  if (e) return deBase(e);
  revalidatePath(`${RUTA}/reglas`, "layout");
  redirect(`${RUTA}/reglas/${data as string}`);
}

// ─── Tarifas ────────────────────────────────────────────────────────────────

export async function guardarTarifa(_p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const mercado = texto(form, "mercado");
  if (!mercado || mercado.length > 80) return error("Escribe el mercado como lo nombra Meta.");
  const prefijo = texto(form, "prefijo").replace(/\s/g, "");
  if (!/^\+[1-9]\d{0,3}$/.test(prefijo)) return error("El prefijo va con +, por ejemplo +52.");
  const categoria = texto(form, "categoria");
  if (![...categoriasPlantilla, "service"].includes(categoria)) return error("Elige la categoría.");
  const precio = micros(form, "precio");
  if (precio === null || precio > 10_000_000) return error("Escribe el precio por mensaje en pesos, con hasta 6 decimales.");
  const franquicia = entero(form, "franquicia") ?? 0;
  if (franquicia < 0 || franquicia > 100000) return error("La franquicia mensual va de 0 a 100 000 mensajes.");
  const desde = texto(form, "desde");
  const hasta = texto(form, "hasta");
  const verificada = texto(form, "verificada");
  const fecha = /^\d{4}-\d{2}-\d{2}$/;
  if (!fecha.test(desde) || (hasta && !fecha.test(hasta)) || !fecha.test(verificada)) return error("Revisa las fechas de vigencia y de verificación.");
  const fuente = texto(form, "fuente");
  if (!/^https:\/\/\S{3,250}$/.test(fuente)) return error("Indica el enlace oficial de Meta donde comprobaste el precio.");
  const nota = texto(form, "nota");
  return admin(
    "admin_wa_guardar_tarifa",
    { p_mercado: mercado, p_prefijo: prefijo, p_categoria: categoria, p_micros: precio, p_franquicia: franquicia, p_gratis_en_ventana: form.get("gratis_en_ventana") === "si", p_desde: desde, p_hasta: hasta || null, p_fuente: fuente, p_verificada: verificada, p_nota: nota || null },
    "Tarifa guardada.",
    [`${RUTA}/tarifas`],
  );
}

export async function cerrarTarifa(id: string, _p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const hasta = texto(form, "hasta");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return error("Indica el último día de vigencia.");
  return admin("admin_wa_cerrar_tarifa", { p_tarifa: id, p_hasta: hasta }, "Vigencia cerrada.", [`${RUTA}/tarifas`]);
}

// ─── Contactos y cola ───────────────────────────────────────────────────────

export async function bajaContacto(id: string, _p: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const motivo = texto(form, "motivo");
  if (!motivo || motivo.length > 200) return error("Escribe el motivo de la baja.");
  return admin("admin_wa_baja_contacto", { p_contacto: id, p_motivo: motivo }, "Número dado de baja; sus envíos pendientes se cancelaron.", [`${RUTA}/contactos`]);
}

export async function cancelarEnvio(id: string): Promise<EstadoFormulario> {
  return admin("admin_wa_cancelar_envio", { p_envio: id, p_motivo: "cancelado_por_administracion" }, "Envío cancelado.", [`${RUTA}/historial`]);
}

export async function reintentarEnvio(id: string): Promise<EstadoFormulario> {
  return admin("admin_wa_reintentar_envio", { p_envio: id }, "El envío vuelve a la cola.", [`${RUTA}/historial`]);
}

export async function planificarYProcesar(): Promise<EstadoFormulario> {
  if (!(await contexto()).puedeGestionar) return error(soloConsulta);
  const servicio = createPrivilegedSupabaseClient();
  try {
    const plan = await planificarAhora(servicio);
    const despacho = await despacharAhora(servicio);
    revalidatePath(RUTA, "layout");
    return {
      ok: `${plan.reglas} reglas activas: ${plan.insertados} envíos nuevos, ${plan.duplicados} ya estaban, ${plan.omisiones} omisiones. Cola: ${despacho.tomados} tomados, ${despacho.aceptados} aceptados, ${despacho.conciliar} por conciliar.`,
      vez: Date.now(),
    };
  } catch {
    return error("No se pudo procesar la cola. Revisa el estado y vuelve a intentarlo.");
  }
}

// ─── Diagnóstico y prueba externa ───────────────────────────────────────────

export type EstadoDiagnostico = { diagnostico?: Diagnostico; prueba?: PlanPrueba; error?: string; vez?: number };

export async function ejecutarDiagnostico(): Promise<EstadoDiagnostico> {
  if (!(await contexto()).puedeGestionar) return { error: soloConsulta, vez: Date.now() };
  return { diagnostico: await diagnosticar(leerEntornoMeta(), process.env, fetch), vez: Date.now() };
}

// Solo envía si se cumplen todas las condiciones (variables, lista autorizada
// y WA_ALLOW_TEST_SEND=true); si no, devuelve el plan sin tocar la red.
export async function ejecutarPrueba(_p: EstadoDiagnostico, form: FormData): Promise<EstadoDiagnostico> {
  if (!(await contexto()).puedeGestionar) return { error: soloConsulta, vez: Date.now() };
  const enviar = form.get("confirmar") === "si";
  return { prueba: await planDePrueba(leerEntornoMeta(), null, enviar, fetch), vez: Date.now() };
}

// ─── Simulador del bot (mundo ficticio, sin base ni red) ────────────────────

export type Conversacion = { de: "familia" | "bot"; texto: string; mensaje?: Mensaje; en: string; accion?: string };
export type EstadoSimuladorBot = { telefono: string; reloj: string; familias: number; conversacion: Conversacion[]; estado: EstadoSimulador; error?: string };

export async function simularMensaje(previo: EstadoSimuladorBot, form: FormData): Promise<EstadoSimuladorBot> {
  const { supabase } = await contexto(`${RUTA}/simulador`);
  if (form.get("reiniciar") === "si") return { ...previo, conversacion: [], estado: { bajas: [], sesiones: {} }, error: undefined };
  const telefono = normalizarTelefono(texto(form, "telefono"));
  const reloj = texto(form, "reloj");
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(reloj);
  if (!telefono || !m) return { ...previo, error: "Revisa el número y la hora simulada." };
  const familias = Math.min(Math.max(entero(form, "familias") ?? 6, 6), 200);
  const mensaje = texto(form, "mensaje").slice(0, 300);
  const respuestaId = texto(form, "respuesta").slice(0, 120) || null;
  const adjunto = form.get("adjunto") === "si";
  if (!mensaje && !respuestaId && !adjunto) return { ...previo, telefono, reloj, familias, error: "Escribe un mensaje o elige una opción." };
  const ahora = desdeMexico(m[1], m[2]);
  // El estado vuelve del navegador: se valida su forma y solo afecta a este simulador.
  const estado: EstadoSimulador = {
    bajas: (previo.estado?.bajas ?? []).filter((x) => uuid.test(x)).slice(0, 300),
    sesiones: Object.fromEntries(Object.entries(previo.estado?.sesiones ?? {}).filter(([k]) => /^\+\d{8,15}$/.test(k)).slice(0, 50)),
  };
  const mundo = crearMundoFicticio(ahora, await categoriasReales(supabase), familias);
  const datos = datosBotFicticios(mundo, estado, ahora);
  const r = await responder({ telefono, tipo: adjunto ? "image" : respuestaId ? "interactive" : "text", texto: mensaje || null, respuestaId, ahora }, datos, { sesionMinutos: 10 });
  const visible = adjunto ? "[imagen adjunta]" : respuestaId ? `[opción ${respuestaId}]` : mensaje;
  const conversacion: Conversacion[] = [
    ...previo.conversacion,
    { de: "familia" as const, texto: visible, en: ahora.toISOString() },
    ...r.mensajes.map((x, i) => ({ de: "bot" as const, texto: x.texto, mensaje: x, en: ahora.toISOString(), accion: i === 0 ? r.accion : undefined })),
  ].slice(-40);
  return { telefono, reloj, familias, conversacion, estado };
}

// ─── Familias: vincular número, autorizaciones y baja ───────────────────────

export type EstadoVinculo = EstadoFormulario & { codigo?: string; telefono?: string; expira?: string };

export async function pedirCodigo(_p: EstadoVinculo, form: FormData): Promise<EstadoVinculo> {
  const { supabase } = await exigirSesionFamiliar("/portal/whatsapp");
  const familia = texto(form, "familia");
  if (!uuid.test(familia)) return error("Elige la cuenta.");
  const telefono = normalizarTelefono(texto(form, "telefono"));
  if (!telefono) return error("Escribe tu número a 10 dígitos o con código de país, por ejemplo 55 1234 5678.");
  const elegidas = form.getAll("finalidades").map(String).filter((f) => (finalidades as readonly string[]).includes(f));
  if (elegidas.length === 0) return error("Elige al menos un tipo de mensaje.");
  if (form.get("acepto") !== "si") return error("Confirma que este número es tuyo y que autorizas los mensajes elegidos.");
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { data, error: e } = await supabase.rpc("familia_wa_crear_desafio", { p_familia: familia, p_telefono: telefono, p_finalidades: elegidas, p_codigo_hash: hashCodigo(telefono, codigo) });
  if (e) return deBase(e);
  return { ok: "Código listo.", codigo, telefono, expira: data as string, vez: Date.now() };
}

export async function cambiarConsentimiento(contacto: string, finalidad: string, otorgar: boolean): Promise<EstadoFormulario> {
  const { supabase } = await exigirSesionFamiliar("/portal/whatsapp");
  const { error: e } = await supabase.rpc("familia_wa_consentimiento", { p_contacto: contacto, p_finalidad: finalidad, p_otorgar: otorgar });
  if (e) return deBase(e);
  revalidatePath("/portal/whatsapp");
  return { ok: otorgar ? "Autorización registrada." : "Autorización retirada.", vez: Date.now() };
}

export async function darDeBaja(contacto: string): Promise<EstadoFormulario> {
  const { supabase } = await exigirSesionFamiliar("/portal/whatsapp");
  const { error: e } = await supabase.rpc("familia_wa_baja", { p_contacto: contacto });
  if (e) return deBase(e);
  revalidatePath("/portal/whatsapp");
  return { ok: "Número dado de baja. No recibirá más mensajes.", vez: Date.now() };
}

// Las reglas vigentes evaluadas sobre el mundo ficticio a la hora simulada:
// mismo planificador que la cola, sin escribir nada.
export type EstadoReglasFicticias = {
  error?: string;
  reglas?: { nombre: string; estado: string; mensajes: number; familias: number; omisiones: { motivo: string; total: number }[]; ejemplos: { familia: string; cuando: string; variables: Record<string, string> }[] }[];
  vez?: number;
};

export async function simularReglasFicticias(_p: EstadoReglasFicticias, form: FormData): Promise<EstadoReglasFicticias> {
  const { supabase } = await contexto(`${RUTA}/simulador`);
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(texto(form, "reloj"));
  if (!m) return { error: "Revisa la hora simulada.", vez: Date.now() };
  const familias = Math.min(Math.max(entero(form, "familias") ?? 6, 6), 200);
  const horas = Math.min(Math.max(entero(form, "horas") ?? 24, 1), 720);
  const ahora = desdeMexico(m[1], m[2]);
  const reglas = await reglasParaPlanificar(supabase, false);
  const { data: estados } = await supabase.from("wa_reglas").select("id, estado");
  const estadoDe = new Map(((estados ?? []) as { id: string; estado: string }[]).map((r) => [r.id, r.estado]));
  const mundo = crearMundoFicticio(ahora, await categoriasReales(supabase), familias);
  const hasta = new Date(ahora.getTime() + horas * 3600_000);
  return {
    reglas: reglas
      .filter((r) => estadoDe.get(r.id) !== "archivada")
      .map((r) => {
        const plan = planificar(r, mundo, { desde: ahora, hasta, ahora, portal: null });
        const omisiones = new Map<string, number>();
        for (const o of plan.omisiones) omisiones.set(o.motivo, (omisiones.get(o.motivo) ?? 0) + 1);
        return {
          nombre: r.nombre,
          estado: estadoDe.get(r.id) ?? "",
          mensajes: plan.candidatos.length,
          familias: new Set(plan.candidatos.map((c) => c.familia)).size,
          omisiones: [...omisiones.entries()].map(([motivo, total]) => ({ motivo, total })),
          ejemplos: plan.candidatos.slice(0, 3).map((c) => ({ familia: c.familiaNombre, cuando: c.programado_para, variables: c.variables })),
        };
      }),
    vez: Date.now(),
  };
}
