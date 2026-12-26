"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { destinoSeguro, mensajeAccesoFallido, validarCredenciales, type ErroresAcceso } from "./credenciales";
import { espaciosDe } from "./espacios";

export type EstadoAcceso = { errores?: ErroresAcceso; email?: string };

export async function iniciarSesion(_previo: EstadoAcceso, form: FormData): Promise<EstadoAcceso> {
  const resultado = validarCredenciales(form);
  const email = String(form.get("email") ?? "").trim();
  if ("errores" in resultado) return { errores: resultado.errores, email };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(resultado.datos);
  // El mismo mensaje para cualquier fallo: no revela si la cuenta existe.
  if (error) return { errores: { formulario: mensajeAccesoFallido }, email };
  redirect(destinoSeguro(form.get("siguiente"), await espaciosDe(supabase)));
}

export async function cerrarSesion() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/acceso");
}
