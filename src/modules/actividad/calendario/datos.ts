import type { SupabaseClient } from "@supabase/supabase-js";
import { esUuid } from "../../academia/admin/validacion";
import { sumarDias } from "../../finanzas/planes/vigencia";

// Lecturas del calendario con la sesión de la persona. `calendario_visible`
// devuelve solo lo que su perfil puede ver; las demás lecturas son de
// administración y RLS las limita a ese rol.

export type SesionAgenda = {
  id: string;
  serie_id: string | null;
  tipo: "entrenamiento" | "partido";
  titulo: string | null;
  inicio: string;
  fin: string;
  estado: "programada" | "cancelada";
  motivo_cancelacion: string | null;
  excepcion: boolean;
  version: number;
  cambiada: boolean;
  grupo_id: string;
  grupo: string;
  categoria: string;
  cancha_id: string;
  cancha: string;
  entrenador_id: string;
  entrenador: string;
  alumnos: string[] | null;
};

export type Recurso = { id: string; nombre: string; archivado_en: string | null };

export type CambioSesion = {
  id: number;
  accion: "programar" | "modificar" | "cancelar" | "restaurar";
  alcance: "una" | "futuras" | null;
  anterior: Instantanea | null;
  nuevo: Instantanea;
  motivo: string | null;
  creado_en: string;
};

export type Instantanea = {
  inicio: string;
  fin: string;
  cancha_id: string;
  entrenador_id: string;
  titulo: string | null;
  estado: string;
  motivo_cancelacion: string | null;
};

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function listarSemana(supabase: SupabaseClient, lunes: string, hasta = sumarDias(lunes, 6)): Promise<SesionAgenda[]> {
  const { data, error } = await supabase.rpc("calendario_visible", { p_desde: lunes, p_hasta: hasta });
  if (error) fallo("el calendario", error);
  return data as SesionAgenda[];
}

export async function listarCanchas(supabase: SupabaseClient): Promise<Recurso[]> {
  const { data, error } = await supabase.from("canchas").select("id, nombre, archivado_en").order("nombre");
  if (error) fallo("las canchas", error);
  return data;
}

export async function listarEntrenadores(supabase: SupabaseClient): Promise<(Recurso & { con_acceso: boolean })[]> {
  const { data, error } = await supabase.from("entrenadores").select("id, nombre, archivado_en, user_id").order("nombre");
  if (error) fallo("los responsables", error);
  return data.map(({ user_id, ...r }) => ({ ...r, con_acceso: user_id !== null }));
}

export type DetalleSesion = SesionAgenda & {
  historial: CambioSesion[];
  serie: { desde: string; hasta: string; dias: number[] } | null;
  // Una sesión que ya empezó se conserva tal como ocurrió.
  empezada: boolean;
};

export async function obtenerSesion(supabase: SupabaseClient, id: string): Promise<DetalleSesion | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase
    .from("sesiones")
    .select(
      "id, serie_id, tipo, titulo, inicio, fin, estado, motivo_cancelacion, excepcion, version, grupo_id, cancha_id, entrenador_id, " +
        "grupo:grupos(nombre, categoria:categorias(nombre)), cancha:canchas(nombre), entrenador:entrenadores(nombre), " +
        "serie:series_actividad(desde, hasta, dias), historial:sesion_historial(id, accion, alcance, anterior, nuevo, motivo, creado_en)",
    )
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<
      Omit<DetalleSesion, "grupo" | "categoria" | "cancha" | "entrenador" | "cambiada" | "alumnos" | "empezada"> & {
        grupo: { nombre: string; categoria: { nombre: string } };
        cancha: { nombre: string };
        entrenador: { nombre: string };
      },
      { merge: false }
    >();
  if (error) fallo("la sesión", error);
  if (!data) return null;
  return {
    ...data,
    grupo: data.grupo.nombre,
    categoria: data.grupo.categoria.nombre,
    cancha: data.cancha.nombre,
    entrenador: data.entrenador.nombre,
    historial: [...data.historial].sort((a, b) => b.id - a.id),
    cambiada: data.historial.some((h) => h.accion !== "programar"),
    alumnos: null,
    empezada: new Date(data.inicio).getTime() <= Date.now(),
  };
}
