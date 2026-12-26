import "server-only";

// Lecturas de la administración con la sesión de quien consulta: la RLS
// limita cada tabla a la administración. Los hechos para simular (deudas,
// contactos, agenda) se leen con la clave privilegiada solo después de
// comprobar el rol, igual que la cola.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { crearMundoFicticio, type GrupoReal } from "./ficticio";
import { leerConfiguracion, leerHechos, type Configuracion } from "./servidor";
import { simular30Dias, type ResumenSimulacion, type TarifaSimulacion } from "./simulacion";
import { enMexico } from "./tiempo";
import type { CategoriaPlantilla, CategoriaPrecio, Definicion, EstadoEnvio, EstadoMeta, Proposito } from "./tipos";

function fallo(que: string, error: { code?: string; message: string }): never {
  throw new Error(`No se pudo leer ${que} (${error.code ?? "sin código"}).`);
}

export type Presupuesto = { mes: string; simulado: boolean; reservado_micros: number; consumido_micros: number; alerta_en: string | null; tope_alcanzado_en: string | null };

export function mesActual(ahora = new Date()): string {
  return `${enMexico(ahora).fecha.slice(0, 7)}-01`;
}

export async function leerResumen(supabase: SupabaseClient) {
  const mes = mesActual();
  const [config, presupuesto, reglas, contactos, porEstado] = await Promise.all([
    leerConfiguracion(supabase),
    supabase.from("wa_presupuesto").select("*").eq("mes", mes),
    supabase.from("wa_reglas").select("estado"),
    supabase.from("wa_contactos").select("estado"),
    supabase.rpc("admin_wa_historial", { p_estado: null, p_proposito: null, p_regla: null, p_texto: null, p_desde: null, p_hasta: null, p_pagina: 1, p_por_pagina: 1 }),
  ]);
  if (presupuesto.error) fallo("el presupuesto", presupuesto.error);
  if (reglas.error) fallo("las reglas", reglas.error);
  if (contactos.error) fallo("los contactos", contactos.error);
  if (porEstado.error) fallo("la cola", porEstado.error);
  const filas = (presupuesto.data ?? []) as Presupuesto[];
  const vacio = (simulado: boolean): Presupuesto => ({ mes, simulado, reservado_micros: 0, consumido_micros: 0, alerta_en: null, tope_alcanzado_en: null });
  const cuenta = <T extends string>(lista: { estado: T }[]) => lista.reduce<Record<string, number>>((t, x) => ({ ...t, [x.estado]: (t[x.estado] ?? 0) + 1 }), {});
  return {
    config,
    mes,
    real: filas.find((p) => !p.simulado) ?? vacio(false),
    simulado: filas.find((p) => p.simulado) ?? vacio(true),
    reglas: cuenta(reglas.data as { estado: string }[]),
    contactos: cuenta(contactos.data as { estado: string }[]),
    cola: ((porEstado.data as { por_estado: Record<string, number> }).por_estado ?? {}) as Partial<Record<EstadoEnvio, number>>,
  };
}

export type ReglaListado = { id: string; nombre: string; proposito: Proposito; estado: string; version_actual: number; actualizado_en: string };

export async function listarReglas(supabase: SupabaseClient, archivadas: boolean): Promise<ReglaListado[]> {
  let q = supabase.from("wa_reglas").select("id, nombre, proposito, estado, version_actual, actualizado_en").order("actualizado_en", { ascending: false });
  q = archivadas ? q.eq("estado", "archivada") : q.neq("estado", "archivada");
  const { data, error } = await q;
  if (error) fallo("las reglas", error);
  return data as ReglaListado[];
}

export type VersionRegla = { version: number; nombre: string; definicion: Definicion; nota: string | null; creado_en: string };

export async function leerRegla(supabase: SupabaseClient, id: string) {
  const { data: regla, error } = await supabase.from("wa_reglas").select("id, nombre, proposito, estado, version_actual, actualizado_en").eq("id", id).maybeSingle();
  if (error) fallo("la regla", error);
  if (!regla) return null;
  const { data: versiones, error: e2 } = await supabase
    .from("wa_regla_versiones")
    .select("version, nombre, definicion, nota, creado_en")
    .eq("regla_id", id)
    .order("version", { ascending: false });
  if (e2) fallo("las versiones", e2);
  return { regla: regla as ReglaListado, versiones: versiones as VersionRegla[] };
}

export type Plantilla = {
  id: string;
  clave: string;
  version: number;
  idioma: string;
  categoria: CategoriaPlantilla;
  proposito: Proposito | "prueba";
  cuerpo: string;
  variables: string[];
  estado_meta: EstadoMeta;
  estado_nota: string | null;
  estado_cambiado_en: string | null;
  archivada_en: string | null;
  creado_en: string;
};

export async function listarPlantillas(supabase: SupabaseClient): Promise<Plantilla[]> {
  const { data, error } = await supabase.from("wa_plantillas").select("*").order("clave").order("version", { ascending: false });
  if (error) fallo("las plantillas", error);
  return data as Plantilla[];
}

// Última versión no archivada de cada clave.
export function plantillasVigentes(plantillas: Plantilla[]): Plantilla[] {
  const vistas = new Set<string>();
  return plantillas.filter((p) => {
    if (p.archivada_en || vistas.has(p.clave)) return false;
    vistas.add(p.clave);
    return true;
  });
}

export type Tarifa = TarifaSimulacion & {
  id: string;
  mercado: string;
  moneda: string;
  franquicia_mensual: number;
  gratis_en_ventana: boolean;
  fuente_url: string;
  verificada_en: string;
  nota: string | null;
};

export async function listarTarifas(supabase: SupabaseClient): Promise<Tarifa[]> {
  const { data, error } = await supabase.from("wa_tarifas").select("*").order("prefijo").order("categoria").order("vigente_desde", { ascending: false });
  if (error) fallo("las tarifas", error);
  return data as Tarifa[];
}

export type Opciones = { grupos: { id: string; nombre: string; categoria: string }[]; categorias: { id: string; nombre: string }[]; familias: { id: string; nombre: string }[] };

export async function opcionesAudiencia(supabase: SupabaseClient): Promise<Opciones> {
  const [g, c, f] = await Promise.all([
    supabase.from("grupos").select("id, nombre, categoria:categorias(nombre)").is("archivado_en", null).order("nombre"),
    supabase.from("categorias").select("id, nombre").is("archivado_en", null).order("orden"),
    supabase.from("familias").select("id, nombre").is("archivado_en", null).order("nombre"),
  ]);
  if (g.error) fallo("los grupos", g.error);
  if (c.error) fallo("las categorías", c.error);
  if (f.error) fallo("las familias", f.error);
  return {
    grupos: (g.data as unknown as { id: string; nombre: string; categoria: { nombre: string } | null }[]).map((x) => ({ id: x.id, nombre: x.nombre, categoria: x.categoria?.nombre ?? "" })),
    categorias: c.data as { id: string; nombre: string }[],
    familias: f.data as { id: string; nombre: string }[],
  };
}

export async function gruposReales(supabase: SupabaseClient): Promise<GrupoReal[]> {
  const { data, error } = await supabase.from("grupos").select("id, nombre, categoria_id").is("archivado_en", null).order("nombre");
  if (error) fallo("los grupos", error);
  return (data as { id: string; nombre: string; categoria_id: string }[]).map((g) => ({ id: g.id, nombre: g.nombre, categoria: g.categoria_id }));
}

export type Contacto = {
  id: string;
  familia: string;
  telefono: string;
  estado: "verificado" | "baja";
  verificado_en: string;
  baja_en: string | null;
  baja_origen: string | null;
  finalidades: Record<string, boolean>;
};

export async function listarContactos(supabase: SupabaseClient, texto: string, pagina: number, tamano: number) {
  let q = supabase
    .from("wa_contactos")
    .select("id, telefono, estado, verificado_en, baja_en, baja_origen, familia:familias!inner(nombre)", { count: "exact" })
    .order("verificado_en", { ascending: false })
    .range((pagina - 1) * tamano, pagina * tamano - 1);
  if (texto) q = /^[+\d\s]+$/.test(texto) ? q.like("telefono", `%${texto.replace(/\s/g, "")}%`) : q.ilike("familia.nombre", `%${texto}%`);
  const { data, error, count } = await q;
  if (error) fallo("los contactos", error);
  const filas = data as unknown as (Omit<Contacto, "familia" | "finalidades"> & { familia: { nombre: string } })[];
  const consentimientos = await ultimosConsentimientos(supabase, filas.map((f) => f.id));
  return {
    total: count ?? 0,
    filas: filas.map((f) => ({ ...f, familia: f.familia.nombre, finalidades: consentimientos.get(f.id) ?? {} })) as Contacto[],
  };
}

export async function ultimosConsentimientos(supabase: SupabaseClient, contactos: string[]) {
  const mapa = new Map<string, Record<string, boolean>>();
  if (contactos.length === 0) return mapa;
  const { data, error } = await supabase
    .from("wa_consentimientos")
    .select("contacto_id, finalidad, otorgado, registrado_en, id")
    .in("contacto_id", contactos)
    .order("registrado_en", { ascending: true })
    .order("id", { ascending: true });
  if (error) fallo("los consentimientos", error);
  for (const c of data as { contacto_id: string; finalidad: string; otorgado: boolean }[]) {
    mapa.set(c.contacto_id, { ...(mapa.get(c.contacto_id) ?? {}), [c.finalidad]: c.otorgado });
  }
  return mapa;
}

export type FilaHistorial = {
  id: string;
  creado_en: string;
  programado_para: string;
  estado: EstadoEnvio;
  motivo: string | null;
  proposito: Proposito | "consultas" | "prueba";
  familia: string | null;
  regla: string | null;
  telefono: string;
  simulado: boolean;
  intentos: number;
  costo_micros: number | null;
  reserva_estado: string | null;
  unidad: string;
  detalle_intentos: { numero: number; iniciado_en: string; resultado: string | null; codigo: string | null; detalle: string | null }[];
  estados: { estado: string; en: string; codigo: string | null }[];
};

export type FiltrosHistorial = { estado: EstadoEnvio | null; proposito: string | null; regla: string | null; q: string; desde: string | null; hasta: string | null; pagina: number };

export async function leerHistorial(supabase: SupabaseClient, f: FiltrosHistorial, tamano: number) {
  const { data, error } = await supabase.rpc("admin_wa_historial", {
    p_estado: f.estado,
    p_proposito: f.proposito,
    p_regla: f.regla,
    p_texto: f.q || null,
    p_desde: f.desde,
    p_hasta: f.hasta,
    p_pagina: f.pagina,
    p_por_pagina: tamano,
  });
  if (error) fallo("el historial", error);
  return data as { total: number; filas: FilaHistorial[]; por_estado: Partial<Record<EstadoEnvio, number>> };
}

// Simulación de 30 días con los datos actuales. Lee los hechos con la clave
// privilegiada: quien llama ya comprobó el rol de administración.
export async function simularRegla(
  supabase: SupabaseClient,
  regla: { id: string; version: number; proposito: Proposito; definicion: Definicion },
  ahora = new Date(),
): Promise<ResumenSimulacion & { categoria: CategoriaPrecio | null; plantillaAprobada: boolean }> {
  const servicio = createPrivilegedSupabaseClient();
  const hasta = new Date(ahora.getTime() + 30 * 24 * 3600 * 1000);
  const [config, plantillas, tarifas, hechos, claves] = await Promise.all([
    leerConfiguracion(supabase),
    supabase.from("wa_plantillas").select("variables, categoria, estado_meta").eq("clave", regla.definicion.plantilla).is("archivada_en", null).order("version", { ascending: false }).limit(1),
    listarTarifas(supabase),
    leerHechos(servicio, ahora, hasta),
    servicio.rpc("servicio_wa_claves_en_cola", { p_regla: regla.id, p_desde: ahora.toISOString(), p_hasta: hasta.toISOString() }),
  ]);
  const plantilla = (plantillas.data ?? [])[0] as { variables: string[]; categoria: CategoriaPlantilla; estado_meta: EstadoMeta } | undefined;
  const resumen = simular30Dias({ ...regla, variables: plantilla?.variables ?? [] }, hechos, ahora, {
    categoria: plantilla?.categoria ?? "utility",
    tarifas,
    clavesEnCola: new Set((claves.data as string[] | null) ?? []),
    portal: (config as Configuracion).portal_url,
  });
  return { ...resumen, categoria: plantilla?.categoria ?? null, plantillaAprobada: plantilla?.estado_meta === "aprobada" };
}

export function mundoParaSimulador(grupos: GrupoReal[], ahora: Date, cantidad: number) {
  return crearMundoFicticio(ahora, grupos, cantidad);
}
