"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import type { CoincidenciaPago } from "../../finanzas/cobros/coincidencias";
import { leerAltaAlumno, leerCategoria, leerDatosAlumno, leerGrupo, leerId, leerNombreFamilia, limpiarTexto, mensajeDeError, type Resultado } from "./validacion";

export type EstadoFormulario = { campo?: string; error?: string; ok?: string; vez?: number; coincidencias?: CoincidenciaPago[] };

// Cada acción valida el formulario y llama a una función `admin_*` con la
// sesión de quien la usa. La base comprueba el rol, bloquea filas y registra el cambio.
async function ejecutar<T>(
  leido: Resultado<T>,
  llamada: (datos: T) => Promise<{ error: { code?: string; message: string } | null }>,
  ok: string,
  rutas: string[],
): Promise<EstadoFormulario> {
  if ("error" in leido) return { ...leido, vez: Date.now() };
  const { error } = await llamada(leido.datos);
  if (error) return { error: mensajeDeError(error), vez: Date.now() };
  for (const ruta of rutas) revalidatePath(ruta);
  return { ok, vez: Date.now() };
}

async function rpc(nombre: string, argumentos: Record<string, unknown>) {
  const supabase = await createSupabaseServerClient();
  return supabase.rpc(nombre, argumentos);
}

export async function crearFamilia(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const nombre = leerNombreFamilia(form);
  if ("error" in nombre) return { ...nombre, vez: Date.now() };
  const id = leerId(form, "id", "Recarga la página y vuelve a intentarlo.");
  if ("error" in id) return { error: id.error, vez: Date.now() };
  const { data, error } = await rpc("admin_crear_familia", { p_id: id.datos, p_nombre: nombre.datos });
  if (error) return { error: mensajeDeError(error), vez: Date.now() };
  revalidatePath("/admin/familias");
  redirect(`/admin/familias/${data as string}`);
}

export async function corregirFamilia(familiaId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerNombreFamilia(form),
    (nombre) => rpc("admin_corregir_familia", { p_familia: familiaId, p_nombre: nombre }),
    "Nombre guardado.",
    ["/admin/familias", `/admin/familias/${familiaId}`],
  );
}

export async function crearAlumno(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerAltaAlumno(form);
  if ("error" in leido) return { ...leido, vez: Date.now() };
  const { datos } = leido;
  const { data, error } = await rpc("admin_crear_alumno", {
    p_nombres: datos.nombres,
    p_apellidos: datos.apellidos,
    p_categoria: datos.categoriaId,
    p_familia: datos.familiaId,
    p_grupo: datos.grupoId,
  });
  if (error) return { error: mensajeDeError(error), vez: Date.now() };
  revalidatePath("/admin/alumnos");
  redirect(`/admin/alumnos/${data as string}?creado=1`);
}

function rutasAlumno(id: string) {
  return [`/admin/alumnos/${id}`, "/admin/alumnos"];
}

export async function corregirAlumno(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerDatosAlumno(form),
    (d) => rpc("admin_corregir_alumno", { p_alumno: alumnoId, p_nombres: d.nombres, p_apellidos: d.apellidos, p_categoria: d.categoriaId }),
    "Datos guardados.",
    rutasAlumno(alumnoId),
  );
}

export async function asignarGrupo(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerId(form, "grupo", "Elige un grupo."),
    (grupo) => rpc("admin_asignar_grupo", { p_alumno: alumnoId, p_grupo: grupo }),
    "Grupo actualizado.",
    rutasAlumno(alumnoId),
  );
}

export async function vincularFamilia(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerId(form, "familia", "Elige una familia."),
    (familia) => rpc("admin_vincular_familia", { p_alumno: alumnoId, p_familia: familia }),
    "Familia vinculada.",
    rutasAlumno(alumnoId),
  );
}

export async function desvincularFamilia(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerId(form, "familia", "La familia no es válida."),
    (familia) => rpc("admin_desvincular_familia", { p_alumno: alumnoId, p_familia: familia }),
    "Vínculo cerrado.",
    rutasAlumno(alumnoId),
  );
}

export async function archivarAlumno(alumnoId: string, archivar: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: archivar },
    (valor) => rpc("admin_archivar_alumno", { p_alumno: alumnoId, p_archivar: valor }),
    archivar ? "Alumno archivado. Las familias ya no lo ven." : "Alumno restaurado.",
    rutasAlumno(alumnoId),
  );
}

export async function guardarCategoria(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerCategoria(form),
    (d) => rpc("admin_guardar_categoria", { p_id: d.id, p_nombre: d.nombre, p_orden: d.orden }),
    "Categoría guardada.",
    ["/admin/organizacion"],
  );
}

export async function archivarCategoria(id: string, archivar: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: archivar },
    (valor) => rpc("admin_archivar_categoria", { p_id: id, p_archivar: valor }),
    archivar ? "Categoría archivada." : "Categoría restaurada.",
    ["/admin/organizacion"],
  );
}

export async function guardarGrupo(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerGrupo(form),
    (d) => rpc("admin_guardar_grupo", { p_id: d.id, p_categoria: d.categoriaId, p_nombre: d.nombre }),
    "Grupo guardado.",
    ["/admin/organizacion"],
  );
}

export async function archivarGrupo(id: string, archivar: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: archivar },
    (valor) => rpc("admin_archivar_grupo", { p_id: id, p_archivar: valor }),
    archivar ? "Grupo archivado." : "Grupo restaurado.",
    ["/admin/organizacion"],
  );
}

export type EstadoInvitar = EstadoFormulario & { enlace?: { token: string; email: string; caduca: string } };

// La base devuelve el enlace secreto una sola vez; la pantalla lo muestra para
// entregarlo al representante. No se envía correo desde la plataforma.
export async function invitarRepresentante(familiaId: string, _previo: EstadoInvitar, form: FormData): Promise<EstadoInvitar> {
  const email = limpiarTexto(form.get("email")).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Escribe una dirección de correo completa.", vez: Date.now() };
  const { data, error } = await rpc("admin_invitar_representante", { p_familia: familiaId, p_email: email });
  if (error) return { error: mensajeDeError(error), vez: Date.now() };
  const [creada] = data as { token: string; caduca_en: string }[];
  revalidatePath(`/admin/familias/${familiaId}`);
  revalidatePath("/admin/familias");
  return { ok: "Invitación creada.", vez: Date.now(), enlace: { token: creada.token, email, caduca: creada.caduca_en } };
}

export async function cancelarInvitacion(familiaId: string, invitacionId: string, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: invitacionId },
    (id) => rpc("admin_cancelar_invitacion", { p_invitacion: id }),
    "Invitación cancelada.",
    [`/admin/familias/${familiaId}`, "/admin/familias"],
  );
}
