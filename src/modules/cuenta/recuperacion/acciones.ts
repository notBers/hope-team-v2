"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { sesionDeRecuperacion } from "./sesion";
import { destinoPorRol, leerNuevaContrasena, mensajeEnlaceInvalido, type ErroresContrasena } from "./validacion";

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
