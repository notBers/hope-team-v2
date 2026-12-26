import type { SupabaseClient } from "@supabase/supabase-js";
import { esUuid } from "../../academia/admin/validacion";
import { diaEnMexico } from "./fechas";
import type { Tipo } from "./validacion";

// Lecturas del calendario con la sesión de la persona. `calendario_visible`
// devuelve solo lo que su perfil puede ver.

export type SesionAgenda = {
  id: string;
  serie_id: string | null;
  tipo: Tipo;
  titulo: string | null;
  inicio: string;
  fin: string;
  estado: "programada" | "cancelada";
  motivo_cancelacion: string | null;
  excepcion: boolean;
  version: number;
  cambiada: boolean;
  categoria_ids: string[];
  categorias: string[];
  ubicacion_id: string | null;
  ubicacion: string | null;
  enlace: string | null;
  punto_encuentro: string | null;
  descripcion: string | null;
  entrenador_id: string | null;
  entrenador: string | null;
  alumnos: string[] | null;
};

export type Ubicacion = { id: string; nombre: string; enlace: string | null; archivado_en: string | null };
export type Entrenador = { id: string; nombre: string; archivado_en: string | null; con_acceso: boolean; categorias: string[] };

export type CambioSesion = {
  id: number;
  accion: "programar" | "modificar" | "cancelar" | "restaurar";
  alcance: "una" | "futuras" | null;
  motivo: string | null;
  creado_en: string;
};

export type Cronograma = { contenido: string; version: number };

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function listarSesiones(supabase: SupabaseClient, desde: string, hasta: string): Promise<SesionAgenda[]> {
  const { data, error } = await supabase.rpc("calendario_visible", { p_desde: desde, p_hasta: hasta });
  if (error) fallo("el calendario", error);
  return data as SesionAgenda[];
}

export async function listarUbicaciones(supabase: SupabaseClient): Promise<Ubicacion[]> {
  const { data, error } = await supabase.from("ubicaciones").select("id, nombre, enlace, archivado_en").order("nombre");
  if (error) fallo("las ubicaciones", error);
  return data;
}

export async function listarEntrenadores(supabase: SupabaseClient): Promise<Entrenador[]> {
  const { data, error } = await supabase
    .from("entrenadores")
    .select("id, nombre, archivado_en, user_id, entrenador_categorias(categoria_id)")
    .order("nombre")
    .overrideTypes<
      { id: string; nombre: string; archivado_en: string | null; user_id: string | null; entrenador_categorias: { categoria_id: string }[] }[],
      { merge: false }
    >();
  if (error) fallo("los entrenadores", error);
  return data.map(({ user_id, entrenador_categorias, ...e }) => ({
    ...e,
    con_acceso: user_id !== null,
    categorias: entrenador_categorias.map((c) => c.categoria_id),
  }));
}

// La sesión tal como la puede ver esta cuenta (con nombres de lugar y categorías).
export async function obtenerSesion(supabase: SupabaseClient, id: string): Promise<SesionAgenda | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase.from("sesiones").select("inicio").eq("id", id).maybeSingle<{ inicio: string }>();
  if (error) fallo("la sesión", error);
  if (!data) return null;
  const dia = diaEnMexico(data.inicio);
  return (await listarSesiones(supabase, dia, dia)).find((s) => s.id === id) ?? null;
}

export async function historialSesion(supabase: SupabaseClient, id: string): Promise<CambioSesion[]> {
  const { data, error } = await supabase
    .from("sesion_historial")
    .select("id, accion, alcance, motivo, creado_en")
    .eq("sesion_id", id)
    .order("id", { ascending: false });
  if (error) fallo("el historial", error);
  return data as CambioSesion[];
}

export async function obtenerCronograma(supabase: SupabaseClient, sesionId: string): Promise<Cronograma | null> {
  const { data, error } = await supabase.from("cronogramas").select("contenido, version").eq("sesion_id", sesionId).maybeSingle<Cronograma>();
  if (error) fallo("el plan de la sesión", error);
  return data;
}

// Primera sesión de una actividad recién programada (una sola o una serie).
export async function sesionProgramada(supabase: SupabaseClient, id: string) {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase
    .from("sesiones")
    .select("tipo, titulo, inicio, categoria_ids, punto_encuentro, motivo_cancelacion, serie_id")
    .or(`id.eq.${id},serie_id.eq.${id}`)
    .order("inicio")
    .limit(1)
    .maybeSingle<{ tipo: Tipo; titulo: string | null; inicio: string; categoria_ids: string[]; punto_encuentro: string | null; motivo_cancelacion: string | null; serie_id: string | null }>();
  if (error) fallo("la actividad", error);
  return data;
}
