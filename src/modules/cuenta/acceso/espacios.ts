import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Espacio } from "./credenciales";

// Los roles se leen de la base, nunca del formulario ni de los metadatos de la cuenta.
export async function espaciosDe(supabase: SupabaseClient): Promise<Espacio[]> {
  const [admin, entrenador, mecanico] = await Promise.all([supabase.rpc("es_administrador"), supabase.rpc("es_entrenador"), supabase.rpc("es_mecanico")]);
  const espacios: Espacio[] = [];
  if (admin.data === true) espacios.push("admin");
  if (entrenador.data === true) espacios.push("entrenador");
  if (mecanico.data === true) espacios.push("mecanico");
  // El portal queda al final: un entrenador o mecánico también puede ser rider.
  // La administración no lo usa: ver exigirSesionFamiliar.
  if (admin.data !== true) espacios.push("portal");
  return espacios;
}
