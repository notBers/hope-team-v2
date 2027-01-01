import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createSupabaseServerClient } from "../../shared/supabase/server";

// Una sola lectura de sesión por petición, aunque la pidan el marco y la página.
const sesionActual = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return { supabase, data };
});

// Segunda barrera tras el proxy: cada página familiar exige una sesión válida.
export async function exigirSesionFamiliar(rutaActual: string) {
  const { supabase, data } = await sesionActual();
  if (!data.user) redirect(`/acceso?siguiente=${encodeURIComponent(rutaActual)}`);
  // La administración puede leer todas las cuentas: en la vista de familia vería
  // las de otros como propias. Su espacio es el panel.
  const { data: esAdministrador, error } = await supabase.rpc("es_administrador");
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (esAdministrador === true) redirect("/admin");
  return { supabase, user: data.user };
}

// Cada página administrativa exige sesión y rol vigente en la base. Una cuenta
// familiar recibe 404: la interfaz no anuncia funciones que no puede usar.
export async function exigirAdministrador(rutaActual: string) {
  const { supabase, data } = await sesionActual();
  if (!data.user) redirect(`/acceso?siguiente=${encodeURIComponent(rutaActual)}`);
  const { data: esAdministrador, error } = await supabase.rpc("es_administrador");
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (esAdministrador !== true) notFound();
  return { supabase, user: data.user };
}

// Igual para los responsables de actividades: sesión y vínculo vigente en la base.
export async function exigirEntrenador(rutaActual: string) {
  const { supabase, data } = await sesionActual();
  if (!data.user) redirect(`/acceso?siguiente=${encodeURIComponent(rutaActual)}`);
  const { data: esEntrenador, error } = await supabase.rpc("es_entrenador");
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (esEntrenador !== true) notFound();
  return { supabase, user: data.user };
}

// El mecánico entra a su portal; cada voucher vuelve a comprobar que lo tiene asignado.
export async function exigirMecanico(rutaActual: string) {
  const { supabase, data } = await sesionActual();
  if (!data.user) redirect(`/acceso?siguiente=${encodeURIComponent(rutaActual)}`);
  const { data: esMecanico, error } = await supabase.rpc("es_mecanico");
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (esMecanico !== true) notFound();
  return { supabase, user: data.user };
}

// Solo la administración general: personal, permisos, áreas y auditoría.
export async function exigirGeneral(rutaActual: string) {
  const { supabase, user } = await exigirAdministrador(rutaActual);
  const { data, error } = await supabase.rpc("es_general");
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (data !== true) notFound();
  return { supabase, user };
}
