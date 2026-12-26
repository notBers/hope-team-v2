"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { sesionDeRecuperacion } from "./sesion";
import { destinoPorRol, leerCorreo, leerNuevaContrasena, mensajeEnlaceInvalido, origenPermitido, type ErroresContrasena } from "./validacion";

export type EstadoSolicitud = { enviado?: boolean; error?: string; email?: string };

// Pide el correo de recuperación. La respuesta es la misma exista o no la
// cuenta, y también si Supabase limita los envíos: no revela quién es usuario.
export async function solicitarRecuperacion(_previo: EstadoSolicitud, form: FormData): Promise<EstadoSolicitud> {
  const leido = leerCorreo(form);
  if ("error" in leido) return { error: leido.error, email: String(form.get("email") ?? "") };
  const cabeceras = await headers();
  const origen = origenPermitido(process.env, cabeceras.get("x-forwarded-host") ?? cabeceras.get("host"), cabeceras.get("x-forwarded-proto"));
  if (!origen) return { error: "La recuperación no está disponible en esta dirección. Pide ayuda a la administración del club." };
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(leido.email, { redirectTo: `${origen}/auth/confirmar` });
  return { enviado: true };
}

export type EstadoContrasena = { errores?: ErroresContrasena & { formulario?: string } };

// Guarda la contraseña nueva. Solo con la sesión que abrió el enlace del
// correo; después cierra las demás sesiones de la cuenta.
export async function guardarNuevaContrasena(_previo: EstadoContrasena, form: FormData): Promise<EstadoContrasena> {
  const leido = leerNuevaContrasena(form);
  if ("errores" in leido) return { errores: leido.errores };
  const supabase = await createSupabaseServerClient();
  if (!(await sesionDeRecuperacion(supabase))) return { errores: { formulario: mensajeEnlaceInvalido } };
  const { error } = await supabase.auth.updateUser({ password: leido.password });
  if (error) {
    const igual = error.code === "same_password";
    const debil = error.code === "weak_password";
    return {
      errores: {
        formulario: igual
          ? "Esa es tu contraseña actual. Elige una distinta."
          : debil
            ? "Esa contraseña es demasiado fácil de adivinar. Elige otra más larga."
            : "No pudimos guardar la contraseña. Vuelve a intentarlo en unos minutos.",
      },
    };
  }
  await supabase.auth.signOut({ scope: "others" });
  const [{ data: administrador }, { data: entrenador }] = await Promise.all([supabase.rpc("es_administrador"), supabase.rpc("es_entrenador")]);
  redirect(`${destinoPorRol({ administrador: administrador === true, entrenador: entrenador === true })}?contrasena=nueva`);
}
