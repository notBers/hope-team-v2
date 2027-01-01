"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { inicioDe } from "../acceso/credenciales";
import { espaciosDe } from "../acceso/espacios";
import { enlaceConFormato, validarContrasenaNueva, type ErroresContrasena } from "./validacion";

export type EstadoAceptacion = { errores?: ErroresContrasena };

const enlaceInvalido = "Esta invitación ya no es válida. Pide a la administración que te envíe otra.";

// Acepta la invitación con la clave publicable: la base crea la cuenta y la
// membresía de una sola vez. Después se abre la sesión con la contraseña nueva.
export async function aceptarInvitacion(token: string, _previo: EstadoAceptacion, form: FormData): Promise<EstadoAceptacion> {
  if (!enlaceConFormato(token)) return { errores: { formulario: enlaceInvalido } };
  const resultado = validarContrasenaNueva(form);
  if ("errores" in resultado) return { errores: resultado.errores };

  const supabase = await createSupabaseServerClient();
  const { data: email, error } = await supabase.rpc("aceptar_invitacion", { p_token: token, p_password: resultado.datos.password });
  if (error) {
    return { errores: { formulario: error.code === "P0001" ? error.message : "No se pudo crear la cuenta. Inténtalo de nuevo." } };
  }
  const acceso = await supabase.auth.signInWithPassword({ email: email as string, password: resultado.datos.password });
  if (acceso.error) redirect("/acceso");
  redirect(inicioDe[(await espaciosDe(supabase))[0]]);
}
