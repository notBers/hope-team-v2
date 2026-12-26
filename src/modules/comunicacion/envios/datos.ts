import type { SupabaseClient } from "@supabase/supabase-js";
import type { EstadoEnvio } from "../avisos/datos";

// Lecturas de la cola para la administración (RLS: solo administración).

export type EstadoCola = { pausada: boolean; motivo: string | null; cambiado_en: string | null };

export type Intento = {
  numero: number;
  iniciado_en: string;
  terminado_en: string | null;
  resultado: "enviado" | "fallido" | "omitido" | "vencido" | null;
  detalle: string | null;
};

export type Envio = {
  id: string;
  tipo: "aviso" | "recordatorio";
  estado: EstadoEnvio;
  intentos: number;
  max_intentos: number;
  proximo_intento: string;
  ultimo_error: string | null;
  creado_en: string;
  periodo: string | null;
  familia: string;
  aviso_id: string | null;
  aviso: string | null;
  historial: Intento[];
};

export type PreviaRecordatorio = { familia_id: string; familia: string; pendiente_centavos: number; cargos: number; en_cola: boolean };

export const textoEstadoEnvio: Record<EstadoEnvio, string> = {
  pendiente: "Pendiente",
  en_curso: "En curso",
  enviado: "Enviado",
  fallido: "Fallido",
  omitido: "Omitido",
};

export const textoResultado: Record<NonNullable<Intento["resultado"]>, string> = {
  enviado: "enviado",
  fallido: "fallido",
  omitido: "omitido",
  vencido: "sin respuesta",
};

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function estadoCola(supabase: SupabaseClient): Promise<EstadoCola> {
  const { data, error } = await supabase.from("cola_envios").select("pausada, motivo, cambiado_en").single();
  if (error) fallo("la cola", error);
  return data;
}

export type HistorialEnvios = {
  filas: Envio[];
  total: number;
  // Con los mismos filtros, sin el estado: recuento de cada pestaña.
  porEstado: Record<EstadoEnvio, number>;
  // Toda la cola, sin filtros.
  cola: Record<EstadoEnvio, number>;
};

function recuento(datos: Partial<Record<EstadoEnvio, number>>): Record<EstadoEnvio, number> {
  return { pendiente: 0, en_curso: 0, enviado: 0, fallido: 0, omitido: 0, ...datos };
}

// Filtros, orden (más recientes primero) y página se aplican en la base.
export async function historialEnvios(
  supabase: SupabaseClient,
  filtro: { estado: EstadoEnvio | null; tipo: "aviso" | "recordatorio" | null; q: string; desde: string | null; hasta: string | null },
  pagina: number,
  tamano: number,
): Promise<HistorialEnvios> {
  const { data, error } = await supabase.rpc("admin_historial_envios", {
    p_estado: filtro.estado,
    p_tipo: filtro.tipo,
    p_texto: filtro.q || null,
    p_desde: filtro.desde,
    p_hasta: filtro.hasta,
    p_limite: tamano,
    p_desplazamiento: (pagina - 1) * tamano,
  });
  if (error) fallo("los envíos", error);
  const r = data as { filas: Envio[]; total: number; por_estado: Partial<Record<EstadoEnvio, number>>; cola: Partial<Record<EstadoEnvio, number>> };
  return { filas: r.filas, total: r.total, porEstado: recuento(r.por_estado), cola: recuento(r.cola) };
}

export async function vistaPreviaRecordatorios(supabase: SupabaseClient, area: string): Promise<PreviaRecordatorio[]> {
  const { data, error } = await supabase.rpc("admin_vista_previa_recordatorios", { p_area: area });
  if (error) fallo("los recordatorios", error);
  return data as PreviaRecordatorio[];
}

// Un envío que falló y aún espera, o que agotó sus intentos, se puede adelantar.
export function sePuedeReintentar(e: Pick<Envio, "estado" | "intentos">): boolean {
  return e.estado === "fallido" || (e.estado === "pendiente" && e.intentos > 0);
}
