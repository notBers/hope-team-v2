"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import {
  destinoAdministracionSeguro,
  destinoEntrenadorSeguro,
  destinoSeguro,
  mensajeAccesoFallido,
  mensajeSinPermisoAdministracion,
  mensajeSinPermisoEntrenador,
  validarCredenciales,
  type ErroresAcceso,
} from "./credenciales";

export type EstadoAcceso = { errores?: ErroresAcceso; email?: string };

export async function iniciarSesion(_previo: EstadoAcceso, form: FormData): Promise<EstadoAcceso> {
  const resultado = validarCredenciales(form);
  const email = String(form.get("email") ?? "").trim();
  if ("errores" in resultado) return { errores: resultado.errores, email };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(resultado.datos);
  // El mismo mensaje para cualquier fallo: no revela si la cuenta existe.
  if (error) return { errores: { formulario: mensajeAccesoFallido }, email };

  redirect(destinoSeguro(form.get("siguiente")));
}

// Acceso del personal: además de la contraseña, la base debe confirmar el rol.
export async function iniciarSesionAdministracion(_previo: EstadoAcceso, form: FormData): Promise<EstadoAcceso> {
  const resultado = validarCredenciales(form);
  const email = String(form.get("email") ?? "").trim();
  if ("errores" in resultado) return { errores: resultado.errores, email };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(resultado.datos);
  if (error) return { errores: { formulario: mensajeAccesoFallido }, email };

  const { data: esAdministrador, error: errorRol } = await supabase.rpc("es_administrador");
  if (errorRol || esAdministrador !== true) {
    // Solo cierra esta sesión: la familia conserva las que tenga abiertas en otros dispositivos.
    await supabase.auth.signOut({ scope: "local" });
    return { errores: { formulario: mensajeSinPermisoAdministracion }, email };
  }

  redirect(destinoAdministracionSeguro(form.get("siguiente")));
}

// Acceso de responsables de actividades: la base confirma que la cuenta está vinculada.
export async function iniciarSesionEntrenador(_previo: EstadoAcceso, form: FormData): Promise<EstadoAcceso> {
  const resultado = validarCredenciales(form);
  const email = String(form.get("email") ?? "").trim();
  if ("errores" in resultado) return { errores: resultado.errores, email };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(resultado.datos);
  if (error) return { errores: { formulario: mensajeAccesoFallido }, email };

  const { data: esEntrenador, error: errorRol } = await supabase.rpc("es_entrenador");
  if (errorRol || esEntrenador !== true) {
    await supabase.auth.signOut({ scope: "local" });
    return { errores: { formulario: mensajeSinPermisoEntrenador }, email };
  }

  redirect(destinoEntrenadorSeguro(form.get("siguiente")));
}

export async function cerrarSesionEntrenador() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/entrenador/acceso");
}

export async function cerrarSesion() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/acceso");
}

export async function cerrarSesionAdministracion() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/admin/acceso");
}
