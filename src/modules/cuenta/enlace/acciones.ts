"use server";

import { redirect } from "next/navigation";
import { esUuid, mensajeDeError } from "../../academia/admin/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { inicioDe } from "../acceso/credenciales";
import { espaciosDe } from "../acceso/espacios";
import { enlaceConFormato } from "../invitacion/validacion";
import { leerNuevaContrasena, type ErroresContrasena } from "../recuperacion/validacion";
import { exigirAdministrador } from "../sesion";

export type EstadoEnlace = { error?: string; enlace?: { ruta: string; email: string; caduca: string } };

// La base decide quién puede cambiar el acceso de quién.
export async function crearEnlaceContrasena(usuario: string): Promise<EstadoEnlace> {
  if (!esUuid(usuario)) return { error: "La cuenta no es válida." };
  const { supabase } = await exigirAdministrador("/admin");
  const { data, error } = await supabase.rpc("admin_crear_enlace_contrasena", { p_usuario: usuario }).single<{ token: string; email: string; caduca_en: string }>();
  if (error) return { error: mensajeDeError(error) };
  return { enlace: { ruta: `/contrasena/${data.token}`, email: data.email, caduca: data.caduca_en } };
}

// Sin revalidar: la fila cambiaría de pestaña y se llevaría el enlace antes de copiarlo.
export async function crearEnlaceAlta(familia: string, correo: string): Promise<EstadoEnlace> {
  if (!esUuid(familia)) return { error: "La cuenta no es válida." };
  const { supabase } = await exigirAdministrador("/admin/accesos");
  const { data, error } = await supabase.rpc("admin_invitar_representante", { p_familia: familia, p_email: correo }).single<{ token: string; caduca_en: string }>();
  if (error) return { error: mensajeDeError(error) };
  return { enlace: { ruta: `/invitacion/${data.token}`, email: correo, caduca: data.caduca_en } };
}

export type EstadoContrasena = { errores?: ErroresContrasena & { actual?: string; formulario?: string } };

export async function usarEnlaceContrasena(token: string, _previo: EstadoContrasena, form: FormData): Promise<EstadoContrasena> {
  if (!enlaceConFormato(token)) return { errores: { formulario: "Este enlace ya no sirve. Pide otro a la administración." } };
  const leido = leerNuevaContrasena(form);
  if ("errores" in leido) return { errores: leido.errores };
  const supabase = await createSupabaseServerClient();
  const { data: email, error } = await supabase.rpc("usar_enlace_contrasena", { p_token: token, p_password: leido.password });
  if (error) return { errores: { formulario: error.code === "P0001" ? error.message : "No pudimos guardar la contraseña. Vuelve a intentarlo en unos minutos." } };
  const acceso = await supabase.auth.signInWithPassword({ email: email as string, password: leido.password });
  if (acceso.error) redirect("/acceso");
  redirect(`${inicioDe[(await espaciosDe(supabase))[0]]}?contrasena=nueva`);
}

// Con la sesión abierta: pide la contraseña actual, para que un teléfono prestado no baste.
export async function cambiarMiContrasena(_previo: EstadoContrasena, form: FormData): Promise<EstadoContrasena> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email) redirect("/acceso");
  const actual = String(form.get("actual") ?? "");
  if (actual === "") return { errores: { actual: "Escribe tu contraseña actual." } };
  const leido = leerNuevaContrasena(form);
  if ("errores" in leido) return { errores: leido.errores };
  if (leido.password === actual) return { errores: { password: "Elige una contraseña distinta de la actual." } };
  const comprobacion = await supabase.auth.signInWithPassword({ email: data.user.email, password: actual });
  if (comprobacion.error) return { errores: { actual: "Esa no es tu contraseña actual." } };
  const { error } = await supabase.auth.updateUser({ password: leido.password });
  if (error)
    return { errores: { formulario: error.code === "weak_password" ? "Esa contraseña es muy fácil de adivinar. Elige otra más larga." : "No pudimos guardar la contraseña. Vuelve a intentarlo en unos minutos." } };
  await supabase.auth.signOut({ scope: "others" });
  redirect(`${inicioDe[(await espaciosDe(supabase))[0]]}?contrasena=nueva`);
}
