"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { esUuid, limpiarTexto, mensajeDeError } from "../../academia/admin/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { exigirAdministrador } from "../../cuenta/sesion";
import { leerCancelacion, leerModificacion, leerProgramacion, maximoMotivo, type Tipo } from "./validacion";

// Cada acción valida el formulario y llama a una función de la base con la
// sesión de quien la usa. La base comprueba el área, bloquea filas y guarda el historial.

function error(mensaje: string, campo?: string): EstadoFormulario {
  return { error: mensaje, campo, vez: Date.now() };
}

async function rpc(nombre: string, argumentos: Record<string, unknown>) {
  const { supabase } = await exigirAdministrador("/admin/calendario");
  return supabase.rpc(nombre, argumentos);
}

function revalidar() {
  revalidatePath("/admin/calendario", "layout");
  revalidatePath("/portal/calendario");
  revalidatePath("/entrenador", "layout");
}

export async function programarActividad(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerProgramacion(form);
  if ("error" in leido) return error(leido.error, leido.campo);
  const d = leido.datos;
  const { data, error: fallo } = await rpc("admin_programar_actividad", {
    p_id: d.id,
    p_tipo: d.tipo,
    p_categorias: d.categorias,
    p_titulo: d.titulo,
    p_fecha: d.fecha,
    p_hora: d.hora,
    p_duracion: d.duracion,
    p_ubicacion: d.ubicacionId,
    p_entrenador: d.entrenadorId,
    p_hasta: d.hasta,
    p_dias: d.dias,
    p_punto: d.punto,
    p_descripcion: d.descripcion,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  redirect(`/admin/calendario?fecha=${d.fecha}&programadas=${Number(data)}&actividad=${d.id}`);
}

export async function modificarSesion(sesionId: string, tipo: Tipo, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const leido = leerModificacion(form, tipo);
  if ("error" in leido) return error(leido.error, leido.campo);
  const d = leido.datos;
  const { data, error: fallo } = await rpc("admin_modificar_sesion", {
    p_sesion: sesionId,
    p_version: d.version,
    p_alcance: d.alcance,
    p_fecha: d.fecha,
    p_hora: d.hora,
    p_duracion: d.duracion,
    p_ubicacion: d.ubicacionId,
    p_entrenador: d.entrenadorId,
    p_titulo: d.titulo,
    p_motivo: d.motivo,
    p_punto: d.punto,
    p_descripcion: d.descripcion,
    p_categorias: d.categorias,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  if (Number(data) === 0) return { ok: "El cambio ya estaba guardado.", vez: Date.now() };
  redirect(`/admin/calendario/sesiones/${sesionId}?hecho=cambio${d.alcance === "futuras" ? "&serie=1" : ""}`);
}

export async function cancelarSesion(sesionId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const leido = leerCancelacion(form);
  if ("error" in leido) return error(leido.error, leido.campo);
  const d = leido.datos;
  const { error: fallo } = await rpc("admin_cancelar_sesion", { p_sesion: sesionId, p_version: d.version, p_alcance: d.alcance, p_motivo: d.motivo });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  redirect(`/admin/calendario/sesiones/${sesionId}?hecho=cancelada${d.alcance === "futuras" ? "&serie=1" : ""}`);
}

export async function restaurarSesion(sesionId: string, version: number, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo.length > maximoMotivo) return error(`Usa como máximo ${maximoMotivo} caracteres en el motivo.`, "motivo");
  const { error: fallo } = await rpc("admin_restaurar_sesion", { p_sesion: sesionId, p_version: version, p_motivo: motivo || null });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  return { ok: "Actividad restaurada.", vez: Date.now() };
}

// La usan la administración y el entrenador de la sesión: la base decide quién puede.
export async function guardarCronograma(sesionId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const contenido = String(form.get("contenido") ?? "").replace(/\r\n/g, "\n").trim();
  if (contenido === "") return error("Escribe el plan de la sesión.", "contenido");
  if (contenido.length > 2000) return error("Usa como máximo 2000 caracteres en el plan.", "contenido");
  const version = Number(form.get("version"));
  if (!Number.isInteger(version) || version < 0) return error("Recarga la página y vuelve a intentarlo.");
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return error("Tu sesión terminó. Vuelve a ingresar.");
  const { error: fallo } = await supabase.rpc("guardar_cronograma", { p_sesion: sesionId, p_version: version, p_contenido: contenido });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  return { ok: "Plan guardado.", vez: Date.now() };
}
