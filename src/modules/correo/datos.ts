import type { SupabaseClient } from "@supabase/supabase-js";
import type { TipoCorreo } from "./plantillas";

export type FilaCorreo = {
  id: string;
  tipo: TipoCorreo;
  destino: string;
  nombre: string;
  familia_id: string | null;
  estado: "en_cola" | "enviando" | "enviado" | "fallido" | "cancelado";
  motivo: string | null;
  creado_en: string;
  enviar_desde: string;
  enviado_en: string | null;
};
export type ResumenCorreos = { por_invitar: number; por_recordar: number; esperando: number; en_camino: number; fallidos: number; ultimas_24_horas: number; filas: FilaCorreo[] };

export async function leerCorreos(supabase: SupabaseClient): Promise<ResumenCorreos> {
  const { data, error } = await supabase.rpc("admin_correos");
  if (error) throw new Error(`No se pudo leer el historial de correos: ${error.message}`);
  return data as ResumenCorreos;
}
