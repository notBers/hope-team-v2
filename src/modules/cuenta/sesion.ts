import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../shared/supabase/server";

// Segunda barrera tras el proxy: cada página familiar exige una sesión válida.
export async function exigirSesionFamiliar(rutaActual: string) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/acceso?siguiente=${encodeURIComponent(rutaActual)}`);
  return { supabase, user: data.user };
}

// Cada página administrativa exige sesión y rol vigente en la base. Una cuenta
// familiar recibe 404: la interfaz no anuncia funciones que no puede usar.
export async function exigirAdministrador(rutaActual: string) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/admin/acceso?siguiente=${encodeURIComponent(rutaActual)}`);
  const { data: esAdministrador, error } = await supabase.rpc("es_administrador");
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (esAdministrador !== true) notFound();
  return { supabase, user: data.user };
}

// Igual para los responsables de actividades: sesión y vínculo vigente en la base.
export async function exigirEntrenador(rutaActual: string) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/entrenador/acceso?siguiente=${encodeURIComponent(rutaActual)}`);
  const { data: esEntrenador, error } = await supabase.rpc("es_entrenador");
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (esEntrenador !== true) notFound();
  return { supabase, user: data.user };
}
