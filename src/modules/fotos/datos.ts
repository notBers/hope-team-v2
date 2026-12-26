import type { SupabaseClient } from "@supabase/supabase-js";

// Foto vigente del alumno con la sesión de quien consulta. RLS devuelve a la
// familia solo la de sus alumnos con vínculo vigente.
export type FotoVigente = { id: string; ancho: number; alto: number; subida_en: string };

export async function obtenerFotoVigente(supabase: SupabaseClient, alumnoId: string): Promise<FotoVigente | null> {
  const { data, error } = await supabase
    .from("fotos_perfil")
    .select("id, ancho, alto, subida_en")
    .eq("alumno_id", alumnoId)
    .eq("estado", "vigente")
    .maybeSingle<FotoVigente>();
  if (error) throw new Error(`No se pudo cargar la foto: ${error.message}`);
  return data;
}

export function urlFoto(foto: FotoVigente): string {
  return `/fotos/${foto.id}`;
}
