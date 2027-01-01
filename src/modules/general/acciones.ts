"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { esUuid, limpiarTexto, mensajeDeError } from "../academia/admin/validacion";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { vaciarCola } from "../correo/cola";
import { correoListo } from "../correo/config";
import { exigirGeneral } from "../cuenta/sesion";
import { leerInvitacion, leerPermisos } from "./validacion";

// Cada acción exige administración general y la base lo vuelve a comprobar.

function error(mensaje: string) {
  return { error: mensaje, vez: Date.now() };
}

export async function guardarAdministrador(usuario: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(usuario)) return error("La cuenta no es válida.");
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "") return error("Escribe el nombre.");
  const areas = leerPermisos(form);
  if ("error" in areas) return error(areas.error);
  const { supabase } = await exigirGeneral("/admin/general/personal");
  const { error: fallo } = await supabase.rpc("general_guardar_administrador", {
    p_usuario: usuario,
    p_nombre: nombre,
    p_general: form.get("general") === "si",
    p_areas: areas.datos,
    p_activo: form.get("activo") === "si",
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/admin", "layout");
  return { ok: "Permisos guardados.", vez: Date.now() };
}

export type EstadoInvitacion = { error?: string; enlace?: string; email?: string; caduca?: string; enviado?: string; vez?: number };

const mensajeInvitar = (e: { code?: string; message: string }) =>
  e.code === "42501" ? "Para invitar entrenadores o mecánicos necesitas gestionar su área. Otórgate el permiso primero." : mensajeDeError(e);

export async function invitarPersonal(_previo: EstadoInvitacion, form: FormData): Promise<EstadoInvitacion> {
  const leida = leerInvitacion(form);
  if ("error" in leida) return error(leida.error);
  const { supabase } = await exigirGeneral("/admin/general/personal");
  if (form.get("via") === "correo") {
    const clave = String(form.get("clave") ?? "");
    if (!correoListo(process.env) || !esUuid(clave)) return error("El envío de correos no está activado.");
    const { error: sinEnviar } = await supabase.rpc("enviar_invitacion_personal", { p_clave: clave, p_email: leida.datos.email, p_personal: leida.datos.personal });
    if (sinEnviar) return error(mensajeInvitar(sinEnviar));
    after(() => vaciarCola());
    revalidatePath("/admin/general/personal");
    return { enviado: leida.datos.email, vez: Date.now() };
  }
  const { data, error: fallo } = await supabase.rpc("invitar_personal", { p_email: leida.datos.email, p_personal: leida.datos.personal }).single<{ token: string; caduca_en: string }>();
  if (fallo) return error(mensajeInvitar(fallo));
  revalidatePath("/admin/general/personal");
  return { enlace: `/invitacion/${data.token}`, email: leida.datos.email, caduca: data.caduca_en, vez: Date.now() };
}

export async function guardarArea(area: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(area)) return error("El área no es válida.");
  const { supabase } = await exigirGeneral("/admin/general/areas");
  const { error: fallo } = await supabase.rpc("general_guardar_area", {
    p_area: area,
    p_nombre: limpiarTexto(form.get("nombre")),
    p_responsable: limpiarTexto(form.get("responsable")),
    p_instrucciones: String(form.get("instrucciones") ?? "").trim(),
    p_bloquea: form.get("bloquea") === "si",
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/", "layout");
  return { ok: "Área guardada.", vez: Date.now() };
}
