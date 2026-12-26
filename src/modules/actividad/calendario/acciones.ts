"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { esUuid, leerId, limpiarTexto, maximoTexto, mensajeDeError, type Resultado } from "../../academia/admin/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { leerCancelacion, leerModificacion, leerProgramacion, maximoMotivo, type Tipo } from "./validacion";

// Cada acción valida el formulario y llama a una función `admin_*` con la
// sesión de quien la usa. La base comprueba el rol, bloquea filas y guarda el historial.

const rutasCalendario = ["/admin/calendario", "/familia/calendario", "/entrenador/calendario"];

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

async function rpc(nombre: string, argumentos: Record<string, unknown>) {
  const supabase = await createSupabaseServerClient();
  return supabase.rpc(nombre, argumentos);
}

function revalidar(extra: string[] = []) {
  for (const ruta of [...rutasCalendario, ...extra]) revalidatePath(ruta);
}

function plural(n: number, una: string, varias: string) {
  return n === 1 ? una : varias.replace("#", String(n));
}

export async function programarActividad(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerProgramacion(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const { data, error: fallo } = await rpc("admin_programar_actividad", {
    p_id: d.id,
    p_tipo: d.tipo,
    p_grupo: d.grupoId,
    p_titulo: d.titulo,
    p_fecha: d.fecha,
    p_hora: d.hora,
    p_duracion: d.duracion,
    p_cancha: d.canchaId,
    p_entrenador: d.entrenadorId,
    p_hasta: d.hasta,
    p_dias: d.dias,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  redirect(`/admin/calendario?semana=${d.fecha}&programadas=${Number(data)}`);
}

export async function modificarSesion(sesionId: string, tipo: Tipo, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const leido = leerModificacion(form, tipo);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const { data, error: fallo } = await rpc("admin_modificar_sesion", {
    p_sesion: sesionId,
    p_version: d.version,
    p_alcance: d.alcance,
    p_fecha: d.fecha,
    p_hora: d.hora,
    p_duracion: d.duracion,
    p_cancha: d.canchaId,
    p_entrenador: d.entrenadorId,
    p_titulo: d.titulo,
    p_motivo: d.motivo,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar([`/admin/calendario/sesiones/${sesionId}`]);
  const n = Number(data);
  return { ok: n === 0 ? "El cambio ya estaba guardado." : plural(n, "Sesión actualizada.", "# sesiones actualizadas."), vez: Date.now() };
}

export async function cancelarSesion(sesionId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const leido = leerCancelacion(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const { data, error: fallo } = await rpc("admin_cancelar_sesion", {
    p_sesion: sesionId,
    p_version: d.version,
    p_alcance: d.alcance,
    p_motivo: d.motivo,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar([`/admin/calendario/sesiones/${sesionId}`]);
  const n = Number(data);
  return { ok: n === 0 ? "La cancelación ya estaba guardada." : plural(n, "Sesión cancelada.", "# sesiones canceladas."), vez: Date.now() };
}

export async function restaurarSesion(sesionId: string, version: number, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo.length > maximoMotivo) return error(`Usa como máximo ${maximoMotivo} caracteres en el motivo.`);
  const { error: fallo } = await rpc("admin_restaurar_sesion", { p_sesion: sesionId, p_version: version, p_motivo: motivo || null });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar([`/admin/calendario/sesiones/${sesionId}`]);
  return { ok: "Sesión restaurada.", vez: Date.now() };
}

function leerNombre(form: FormData, etiqueta: string): Resultado<string> {
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "") return { error: `Escribe ${etiqueta}.` };
  if (nombre.length > maximoTexto) return { error: `Usa como máximo ${maximoTexto} caracteres en ${etiqueta}.` };
  return { datos: nombre };
}

async function crearRecurso(funcion: string, etiqueta: string, form: FormData): Promise<EstadoFormulario> {
  const nombre = leerNombre(form, etiqueta);
  if ("error" in nombre) return error(nombre.error);
  const id = leerId(form, "id", "Recarga la página y vuelve a intentarlo.");
  if ("error" in id) return error(id.error);
  const { error: fallo } = await rpc(funcion, { p_id: id.datos, p_nombre: nombre.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(["/admin/calendario/recursos"]);
  // La página genera una clave nueva al volver a renderizarse.
  redirect("/admin/calendario/recursos");
}

export async function crearCancha(_previo: EstadoFormulario, form: FormData) {
  return crearRecurso("admin_crear_cancha", "el nombre de la cancha", form);
}

export async function crearEntrenador(_previo: EstadoFormulario, form: FormData) {
  return crearRecurso("admin_crear_entrenador", "el nombre del responsable", form);
}

export async function archivarCancha(id: string, archivar: boolean): Promise<EstadoFormulario> {
  const { error: fallo } = await rpc("admin_archivar_cancha", { p_cancha: id, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(["/admin/calendario/recursos"]);
  return { ok: archivar ? "Cancha archivada." : "Cancha restaurada.", vez: Date.now() };
}

export async function archivarEntrenador(id: string, archivar: boolean): Promise<EstadoFormulario> {
  const { error: fallo } = await rpc("admin_archivar_entrenador", { p_entrenador: id, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(["/admin/calendario/recursos"]);
  return { ok: archivar ? "Responsable archivado." : "Responsable restaurado.", vez: Date.now() };
}
