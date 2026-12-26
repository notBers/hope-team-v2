import type { SupabaseClient } from "@supabase/supabase-js";
import { esUuid } from "../../academia/admin/validacion";
import { listarSemana, type SesionAgenda } from "../calendario/datos";
import { diaEnQuito } from "../calendario/fechas";
import type { Estado } from "./validacion";

// Lecturas de asistencia con la sesión de la persona. Las funciones de la base
// comprueban que quien llama gestiona la sesión (su responsable o la
// administración) o, para la vista familiar, devuelven solo sus alumnos.

export type FilaAsistencia = {
  alumno_id: string;
  alumno: string;
  en_lista: boolean;
  asistencia_id: string | null;
  estado: Estado | null;
  invitado: boolean | null;
  nota_interna: string | null;
  version: number;
  actualizado_en: string | null;
  autor: string | null;
};

export type Invitable = { alumno_id: string; alumno: string; categoria: string };

export type CambioAsistencia = {
  id: number;
  tipo: "asistencia" | "cronograma";
  alumno: string | null;
  accion: "registrar" | "corregir";
  anterior: { estado?: Estado; nota?: string | null } | string | null;
  nuevo: { estado?: Estado; nota?: string | null } | string;
  motivo: string | null;
  autor: string;
  creado_en: string;
};

export type Cronograma = { contenido: string; version: number } | null;

export type AsistenciaFamiliar = {
  alumno_id: string;
  alumno: string;
  sesion_id: string;
  tipo: "entrenamiento" | "partido";
  titulo: string | null;
  inicio: string;
  fin: string;
  grupo: string;
  estado: Estado;
  invitado: boolean;
};

export function yaEmpezo(inicio: string) {
  return new Date(inicio).getTime() <= Date.now();
}

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

// Sesión con los datos de la agenda. RLS deja leer la fila solo a quien la
// gestiona o a una familia de su grupo; la página exige además el rol.
export async function sesionVisible(supabase: SupabaseClient, id: string): Promise<SesionAgenda | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase.from("sesiones").select("inicio").eq("id", id).maybeSingle();
  if (error) fallo("la sesión", error);
  if (!data) return null;
  const dia = diaEnQuito(data.inicio);
  const semana = await listarSemana(supabase, dia, dia);
  return semana.find((s) => s.id === id) ?? null;
}

export async function listaDeSesion(supabase: SupabaseClient, sesionId: string): Promise<FilaAsistencia[]> {
  const { data, error } = await supabase.rpc("asistencia_de_sesion", { p_sesion: sesionId });
  if (error) fallo("la asistencia", error);
  return data as FilaAsistencia[];
}

export async function invitablesDeSesion(supabase: SupabaseClient, sesionId: string): Promise<Invitable[]> {
  const { data, error } = await supabase.rpc("invitables_de_sesion", { p_sesion: sesionId });
  if (error) fallo("los alumnos", error);
  return data as Invitable[];
}

export async function historialDeSesion(supabase: SupabaseClient, sesionId: string): Promise<CambioAsistencia[]> {
  const { data, error } = await supabase.rpc("historial_asistencia", { p_sesion: sesionId });
  if (error) fallo("el historial", error);
  return data as CambioAsistencia[];
}

export async function cronogramaDeSesion(supabase: SupabaseClient, sesionId: string): Promise<Cronograma> {
  const { data, error } = await supabase.from("cronogramas").select("contenido, version").eq("sesion_id", sesionId).maybeSingle();
  if (error) fallo("el plan", error);
  return data;
}

export async function asistenciaFamiliar(supabase: SupabaseClient, desde: string, hasta: string): Promise<AsistenciaFamiliar[]> {
  const { data, error } = await supabase.rpc("asistencia_familiar", { p_desde: desde, p_hasta: hasta });
  if (error) fallo("la asistencia", error);
  return data as AsistenciaFamiliar[];
}
