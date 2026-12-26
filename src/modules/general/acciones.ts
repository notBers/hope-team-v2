"use server";

import { revalidatePath } from "next/cache";
import { esUuid, limpiarTexto, mensajeDeError } from "../academia/admin/validacion";
import type { EstadoFormulario } from "../academia/admin/acciones";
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

export type EstadoInvitacion = { error?: string; enlace?: string; email?: string; caduca?: string; vez?: number };

export async function invitarPersonal(_previo: EstadoInvitacion, form: FormData): Promise<EstadoInvitacion> {
  const leida = leerInvitacion(form);
  if ("error" in leida) return error(leida.error);
  const { supabase } = await exigirGeneral("/admin/general/personal");
  const { data, error: fallo } = await supabase.rpc("invitar_personal", { p_email: leida.datos.email, p_personal: leida.datos.personal }).single<{ token: string; caduca_en: string }>();
  if (fallo) {
    if (fallo.code === "42501") return error("Para invitar entrenadores o mecánicos necesitas gestionar su área. Otórgate el permiso primero.");
    return error(mensajeDeError(fallo));
  }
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
