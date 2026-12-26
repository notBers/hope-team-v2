import "server-only";

// Conexión del núcleo con la base. Solo en el servidor y con la clave
// privilegiada: webhook, programador, despacho y bot. Las acciones de la
// administración comprueban antes el rol con la sesión de quien las usa.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { responder, type Consulta, type DatosBot, type Identidad, type SesionBot } from "./bot";
import { despachar, type Cola, type ResumenDespacho, type Tomado } from "./despacho";
import { leerEntornoMeta, type EntornoMeta } from "./meta";
import { planificar, type Hechos, type ReglaPlan } from "./planificador";
import { crearTransporte, type Transporte } from "./transporte";
import type { Definicion, Proposito } from "./tipos";
import type { LecturaWebhook } from "./webhook";

export type Configuracion = {
  modo: "simulacion" | "pruebas";
  pausada: boolean;
  pausa_motivo: string | null;
  alerta_centavos: number;
  tope_centavos: number;
  retencion_dias: number;
  sesion_minutos: number;
  numero_visible: string | null;
  portal_url: string | null;
  metodos_pago: string;
  version: number;
};

export function hashCodigo(telefono: string, codigo: string): string {
  return createHash("sha256").update(`${telefono}:${codigo}`).digest("hex");
}

export async function leerConfiguracion(supabase: SupabaseClient): Promise<Configuracion> {
  const { data, error } = await supabase.from("wa_configuracion").select("*").single();
  if (error) throw new Error(`No se pudo leer la configuración de WhatsApp (${error.code}).`);
  return data as Configuracion;
}

export function colaDeBase(supabase: SupabaseClient): Cola {
  return {
    tomar: async (limite, ahora) => {
      const r = await supabase.rpc("servicio_wa_tomar", { p_limite: limite, p_ahora: ahora.toISOString() });
      return { data: r.data as Tomado[] | null, error: r.error };
    },
    resultado: async (envio, intento, r, ahora) => {
      const x = await supabase.rpc("servicio_wa_resultado", {
        p_envio: envio,
        p_intento: intento,
        p_resultado: r.resultado,
        p_wamid: r.resultado === "aceptado" ? r.wamid : null,
        p_codigo: r.resultado === "aceptado" ? null : r.codigo,
        p_detalle: r.resultado === "aceptado" ? null : r.detalle,
        p_http: r.http ?? null,
        p_ahora: ahora.toISOString(),
      });
      return { error: x.error };
    },
    estado: async (wamid, estado, ahora, envio, facturable, categoria) => {
      const x = await supabase.rpc("servicio_wa_estado", {
        p_wamid: wamid,
        p_estado: estado,
        p_ocurrido: ahora.toISOString(),
        p_envio: envio,
        p_facturable: facturable,
        p_categoria: categoria,
        p_codigo_error: null,
      });
      return { error: x.error };
    },
  };
}

export function transporteDe(config: Configuracion, entorno: EntornoMeta = leerEntornoMeta()): Transporte {
  return crearTransporte(config.modo, entorno, fetch);
}

export async function despacharAhora(supabase: SupabaseClient, ahora = () => new Date(), limite = 50): Promise<ResumenDespacho> {
  const config = await leerConfiguracion(supabase);
  return despachar(colaDeBase(supabase), transporteDe(config), { limite, ahora });
}

type FilaRegla = { id: string; proposito: Proposito; estado: string; version_actual: number };

export async function reglasParaPlanificar(supabase: SupabaseClient, soloActivas = true): Promise<(ReglaPlan & { nombre: string; plantillaCategoria: string })[]> {
  let consulta = supabase.from("wa_reglas").select("id, nombre, proposito, estado, version_actual");
  if (soloActivas) consulta = consulta.eq("estado", "activa");
  const { data: reglas, error } = await consulta;
  if (error) throw new Error(`No se pudieron leer las reglas (${error.code}).`);
  const resultado = [];
  for (const r of (reglas ?? []) as (FilaRegla & { nombre: string })[]) {
    const { data: v } = await supabase.from("wa_regla_versiones").select("definicion").eq("regla_id", r.id).eq("version", r.version_actual).single();
    if (!v) continue;
    const definicion = v.definicion as Definicion;
    const { data: p } = await supabase
      .from("wa_plantillas")
      .select("variables, categoria")
      .eq("clave", definicion.plantilla)
      .is("archivada_en", null)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!p) continue;
    resultado.push({ id: r.id, nombre: r.nombre, version: r.version_actual, proposito: r.proposito, definicion, variables: p.variables as string[], plantillaCategoria: p.categoria as string });
  }
  return resultado;
}

export async function leerHechos(supabase: SupabaseClient, desde: Date, hasta: Date): Promise<Hechos> {
  const { data, error } = await supabase.rpc("servicio_wa_hechos", { p_desde: desde.toISOString(), p_hasta: hasta.toISOString() });
  if (error) throw new Error(`No se pudieron leer los datos para planificar (${error.code}).`);
  return data as Hechos;
}

export type ResumenPlan = { reglas: number; insertados: number; duplicados: number; rechazados: number; omisiones: number };

// Planifica lo que toca entre hace dos días (recupera caídas) y mañana.
export async function planificarAhora(supabase: SupabaseClient, ahora = new Date()): Promise<ResumenPlan> {
  const config = await leerConfiguracion(supabase);
  const reglas = await reglasParaPlanificar(supabase);
  const resumen: ResumenPlan = { reglas: reglas.length, insertados: 0, duplicados: 0, rechazados: 0, omisiones: 0 };
  if (reglas.length === 0) return resumen;
  const desde = new Date(ahora.getTime() - 2 * 24 * 3600 * 1000);
  const hasta = new Date(ahora.getTime() + 24 * 3600 * 1000);
  const hechos = await leerHechos(supabase, desde, hasta);
  for (const regla of reglas) {
    const plan = planificar(regla, hechos, { desde, hasta, ahora, portal: config.portal_url });
    for (let i = 0; i < Math.max(plan.candidatos.length, plan.omisiones.length); i += 200) {
      const envios = plan.candidatos.slice(i, i + 200).map((c) => ({
        clave: c.clave,
        regla: c.regla,
        version: c.version,
        familia: c.familia,
        contacto: c.contacto,
        telefono: c.telefono,
        unidad: c.unidad,
        ocurrencia: c.ocurrencia,
        referencias: c.referencias,
        referencia_inicio: c.referencia_inicio,
        ventana: c.ventana,
        programado_para: c.programado_para,
        caduca_en: c.caduca_en,
        variables: c.variables,
      }));
      const omisiones = plan.omisiones.slice(i, i + 200);
      const { data, error } = await supabase.rpc("servicio_wa_encolar", { p_envios: envios, p_omisiones: omisiones });
      if (error) throw new Error(`No se pudo encolar (${error.code}).`);
      const r = data as Omit<ResumenPlan, "reglas">;
      resumen.insertados += r.insertados;
      resumen.duplicados += r.duplicados;
      resumen.rechazados += r.rechazados;
      resumen.omisiones += r.omisiones;
    }
  }
  return resumen;
}

function datosBotDeBase(supabase: SupabaseClient, ahora: Date, wamid: string, guardar: DatosBot["guardarSesion"]): DatosBot {
  return {
    identidad: async (telefono) => {
      const { data, error } = await supabase.rpc("servicio_wa_bot_identidad", { p_telefono: telefono });
      if (error) throw new Error(`Identidad no disponible (${error.code}).`);
      return data as Identidad;
    },
    consulta: async (telefono, tipo: Consulta, alumno) => {
      const { data, error } = await supabase.rpc("servicio_wa_bot_consulta", { p_telefono: telefono, p_tipo: tipo, p_alumno: alumno, p_ahora: ahora.toISOString() });
      if (error) throw new Error(`Consulta no disponible (${error.code}).`);
      return data as { estado: string; datos?: unknown };
    },
    verificarCodigo: async (telefono, codigo) => {
      const { data, error } = await supabase.rpc("servicio_wa_efecto", { p_wamid: wamid, p_hash: hashCodigo(telefono, codigo) });
      if (error) throw new Error(`Verificación no disponible (${error.code}).`);
      return data as string;
    },
    baja: async () => {
      const { data, error } = await supabase.rpc("servicio_wa_efecto", { p_wamid: wamid, p_hash: null });
      if (error) throw new Error(`Baja no disponible (${error.code}).`);
      return Number(data);
    },
    leerSesion: async (telefono) => {
      const { data, error } = await supabase.rpc("servicio_wa_bot_sesion", { p_telefono: telefono });
      if (error) throw new Error("Sesión no disponible.");
      return (data as SesionBot | null) ?? null;
    },
    guardarSesion: guardar,
  };
}

export type ResumenWebhook = { entradas: number; repetidas: number; estados: number; estadosRepetidos: number; respuestas: number; despacho: ResumenDespacho | null };

// Procesa una lectura ya verificada: estados primero (concilian envíos),
// después cada entrada nueva pasa por el bot y sus respuestas por la cola.
export async function procesarWebhook(supabase: SupabaseClient, lectura: LecturaWebhook, ahora = new Date()): Promise<ResumenWebhook> {
  const resumen: ResumenWebhook = { entradas: 0, repetidas: 0, estados: 0, estadosRepetidos: 0, respuestas: 0, despacho: null };
  for (const s of lectura.estados) {
    const { data, error } = await supabase.rpc("servicio_wa_estado", {
      p_wamid: s.wamid,
      p_estado: s.estado,
      p_ocurrido: s.ocurrido.toISOString(),
      p_envio: s.envio,
      p_facturable: s.facturable,
      p_categoria: s.categoria,
      p_codigo_error: s.codigoError,
    });
    if (error) throw new Error(`No se pudo registrar un estado (${error.code}).`);
    if (data === "duplicado") resumen.estadosRepetidos += 1;
    else resumen.estados += 1;
  }
  const config = await leerConfiguracion(supabase);
  for (const e of lectura.entradas) {
    const { data: nueva, error } = await supabase.rpc("servicio_wa_entrada", {
      p_wamid: e.wamid,
      p_telefono: e.telefono,
      p_tipo: e.tipo,
      p_texto: e.texto,
      p_respuesta_id: e.respuestaId,
      p_ocurrido: e.ocurrido.toISOString(),
    });
    if (error) throw new Error(`No se pudo registrar una entrada (${error.code}).`);
    if (nueva !== true) {
      const { data: previa, error: fallo } = await supabase.from("wa_entradas")
        .select("procesado_en, telefono, tipo, texto, respuesta_id").eq("wamid", e.wamid).single();
      if (fallo) throw new Error("Entrada no disponible.");
      if (previa.procesado_en || previa.telefono !== e.telefono || previa.tipo !== e.tipo ||
          previa.texto !== e.texto || previa.respuesta_id !== e.respuestaId) {
        resumen.repetidas += 1;
        continue;
      }
    }
    const cambio: { sesion: SesionBot | null; expira: string | null } = { sesion: null, expira: null };
    const datos = datosBotDeBase(supabase, ahora, e.wamid, async (_, sesion, expira) => {
      cambio.sesion = sesion;
      cambio.expira = expira.toISOString();
    });
    const respuesta = await responder({ telefono: e.telefono, tipo: e.tipo, texto: e.texto, respuestaId: e.respuestaId, ahora }, datos, { sesionMinutos: config.sesion_minutos });
    const identificado = respuesta.identificado?.estado === "ok" ? respuesta.identificado : null;
    const { data: completada, error: fallo } = await supabase.rpc("servicio_wa_completar", {
      p_wamid: e.wamid, p_resultado: respuesta.accion, p_contacto: identificado?.contacto ?? null,
      p_familia: identificado?.familia ?? null, p_mensajes: respuesta.mensajes,
      p_sesion: cambio.sesion, p_expira: cambio.expira,
    });
    if (fallo) throw new Error(`No se pudo preparar la respuesta (${fallo.code}).`);
    if (!completada) resumen.repetidas += 1;
    else {
      resumen.entradas += 1;
      resumen.respuestas += respuesta.mensajes.length;
    }
  }
  if (resumen.respuestas > 0) resumen.despacho = await despacharAhora(supabase, () => new Date(), 20);
  return resumen;
}
