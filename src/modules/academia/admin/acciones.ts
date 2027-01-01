"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import type { CoincidenciaPago } from "../../finanzas/cobros/coincidencias";
import { hoyEnMexico } from "../../actividad/calendario/fechas";
import { exigirAdministrador, exigirSesionFamiliar } from "../../cuenta/sesion";
import { vaciarCola } from "../../correo/cola";
import { correoListo } from "../../correo/config";
import { obtenerDatosPersonales } from "../datos-personales";
import {
  esUuid,
  leerAltaAlumno,
  leerCambioEstado,
  leerCategoria,
  leerContactoCuenta,
  leerCorreo,
  leerDatosAlumno,
  leerDatosPersonales,
  leerId,
  leerNombreConId,
  leerNombreFamilia,
  leerPausa,
  leerUbicacion,
  mensajeDeError,
  type ContactoCuenta,
  type GrupoDatos,
  type Resultado,
} from "./validacion";

export type EstadoFormulario = { campo?: string; error?: string; ok?: string; vez?: number; coincidencias?: CoincidenciaPago[] };

// Cada acción comprueba la sesión, valida el formulario y llama a una función de
// la base con esa sesión. La base decide el área, bloquea filas y registra el cambio.
async function rpc(nombre: string, argumentos: Record<string, unknown>) {
  const { supabase } = await exigirAdministrador("/admin");
  return supabase.rpc(nombre, argumentos);
}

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

const fallo = (mensaje: string, campo?: string): EstadoFormulario => ({ error: mensaje, campo, vez: Date.now() });

const guardarContacto = (familia: string, d: ContactoCuenta) =>
  rpc("admin_guardar_contacto_cuenta", { p_familia: familia, p_correo: d.correo, p_telefono: d.telefono, p_externa: d.externa });

export async function crearFamilia(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerNombreFamilia(form);
  if ("error" in leido) return { ...leido, vez: Date.now() };
  const id = leerId(form, "id", "Recarga la página y vuelve a intentarlo.");
  if ("error" in id) return fallo(id.error);
  const contacto = leerContactoCuenta(form);
  if ("error" in contacto) return { ...contacto, vez: Date.now() };
  const { data, error } = await rpc("admin_crear_familia", { p_id: id.datos, p_nombre: leido.datos });
  if (error) return fallo(mensajeDeError(error));
  const guardado = await guardarContacto(data as string, contacto.datos);
  if (guardado.error) return fallo(mensajeDeError(guardado.error));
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

export async function actualizarContacto(familiaId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(leerContactoCuenta(form), (d) => guardarContacto(familiaId, d), "Contacto guardado.", ["/admin/familias", `/admin/familias/${familiaId}`, "/admin/accesos"]);
}

export async function cambiarAccesoContacto(familiaId: string, usuario: string, activo: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    esUuid(usuario) ? { datos: usuario } : { error: "El contacto no es válido." },
    (id) => rpc("admin_cambiar_acceso_contacto", { p_familia: familiaId, p_usuario: id, p_activo: activo }),
    activo ? "Acceso devuelto." : "Acceso retirado.",
    [`/admin/familias/${familiaId}`, "/admin/familias", "/admin/accesos"],
  );
}

export async function crearAlumno(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerAltaAlumno(form, hoyEnMexico());
  if ("error" in leido) return { ...leido, vez: Date.now() };
  const { cuenta, datos, ...alumno } = leido.datos;
  if (cuenta.modo === "nueva") {
    const { error } = await rpc("admin_crear_familia", { p_id: cuenta.familiaId, p_nombre: cuenta.nombre });
    if (error) return fallo(mensajeDeError(error));
  }
  const { data, error } = await rpc("admin_crear_alumno", {
    p_nombres: alumno.nombres,
    p_apellidos: alumno.apellidos,
    p_categoria: alumno.categoriaId,
    p_familia: cuenta.modo === "ninguna" ? null : cuenta.familiaId,
  });
  if (error) return fallo(mensajeDeError(error));
  let aviso = "creado=1";
  if (Object.values(datos).some(Boolean)) {
    const guardado = await rpc("admin_guardar_datos_alumno", { p_alumno: data as string, p_datos: datos });
    // El alumno ya existe: se avisa en la ficha en vez de repetir el alta.
    if (guardado.error) aviso = "creado=sin-datos";
  }
  revalidatePath("/admin/alumnos");
  redirect(`/admin/alumnos/${data as string}?${aviso}`);
}

function rutasAlumno(id: string) {
  return [`/admin/alumnos/${id}`, "/admin/alumnos", `/portal/alumnos/${id}`];
}

export async function corregirAlumno(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerDatosAlumno(form),
    (d) => rpc("admin_corregir_alumno", { p_alumno: alumnoId, p_nombres: d.nombres, p_apellidos: d.apellidos, p_categoria: d.categoriaId }),
    "Datos guardados.",
    rutasAlumno(alumnoId),
  );
}

// La base guarda el conjunto completo: lo que no viene en este formulario se conserva.
export async function guardarDatosAlumno(alumnoId: string, grupo: GrupoDatos, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(alumnoId)) return fallo("El alumno no es válido.");
  const leido = leerDatosPersonales(form, grupo, hoyEnMexico());
  if ("error" in leido) return { ...leido, vez: Date.now() };
  const { supabase } = await exigirAdministrador(`/admin/alumnos/${alumnoId}`);
  const datos = { ...(await obtenerDatosPersonales(supabase, alumnoId)), ...leido.datos };
  return ejecutar({ datos }, (d) => rpc("admin_guardar_datos_alumno", { p_alumno: alumnoId, p_datos: d }), "Datos guardados.", rutasAlumno(alumnoId));
}

// La cuenta edita los datos de sus alumnos; la base comprueba el vínculo.
export async function guardarDatosDeMiAlumno(alumnoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(alumnoId)) return fallo("El alumno no es válido.");
  const leido = leerDatosPersonales(form, "todos", hoyEnMexico());
  if ("error" in leido) return { ...leido, vez: Date.now() };
  const { supabase } = await exigirSesionFamiliar(`/portal/alumnos/${alumnoId}`);
  const { error } = await supabase.rpc("familia_guardar_datos_alumno", { p_alumno: alumnoId, p_datos: leido.datos });
  if (error) return fallo(mensajeDeError(error));
  revalidatePath(`/portal/alumnos/${alumnoId}`);
  return { ok: "Datos guardados.", vez: Date.now() };
}

export async function cambiarEstadoAlumno(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerCambioEstado(form),
    (d) => rpc("admin_cambiar_estado_alumno", { p_alumno: alumnoId, p_estado: d.estado, p_motivo: d.motivo }),
    "Estado actualizado.",
    rutasAlumno(alumnoId),
  );
}

export async function pausarPlan(alumnoId: string, asignacionId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerPausa(form),
    (d) => rpc("admin_pausar_plan", { p_asignacion: asignacionId, p_desde: d.desde, p_hasta: d.hasta, p_motivo: d.motivo }),
    "Pausa registrada.",
    rutasAlumno(alumnoId),
  );
}

export async function anularPausa(alumnoId: string, pausaId: string, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar({ datos: pausaId }, (id) => rpc("admin_anular_pausa_plan", { p_pausa: id }), "Pausa anulada.", rutasAlumno(alumnoId));
}

export async function vincularFamilia(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerId(form, "familia", "Elige una cuenta."),
    (familia) => rpc("admin_vincular_familia", { p_alumno: alumnoId, p_familia: familia }),
    "Cuenta vinculada.",
    rutasAlumno(alumnoId),
  );
}

export async function desvincularFamilia(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerId(form, "familia", "La cuenta no es válida."),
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
    archivar ? "Alumno archivado. Su cuenta ya no lo ve." : "Alumno restaurado.",
    rutasAlumno(alumnoId),
  );
}

const organizacion = ["/admin/organizacion"];

export async function guardarCategoria(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerCategoria(form),
    (d) => rpc("admin_guardar_categoria", { p_id: d.id, p_nombre: d.nombre, p_orden: d.orden, p_descripcion: d.descripcion }),
    "Categoría guardada.",
    organizacion,
  );
}

export async function archivarCategoria(id: string, archivar: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: archivar },
    (valor) => rpc("admin_archivar_categoria", { p_id: id, p_archivar: valor }),
    archivar ? "Categoría archivada." : "Categoría restaurada.",
    organizacion,
  );
}

export async function crearEntrenador(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerNombreConId(form, "el nombre del entrenador"),
    (d) => rpc("admin_crear_entrenador", { p_id: d.id, p_nombre: d.nombre }),
    "Entrenador agregado.",
    organizacion,
  );
}

export async function asignarCategorias(entrenadorId: string, _previo: EstadoFormulario, form: FormData) {
  const categorias = form.getAll("categorias").map(String);
  return ejecutar(
    categorias.every(esUuid) ? { datos: categorias } : { error: "Elige categorías de la lista." },
    (d) => rpc("admin_categorias_entrenador", { p_entrenador: entrenadorId, p_categorias: d }),
    "Categorías guardadas.",
    organizacion,
  );
}

export async function archivarEntrenador(id: string, archivar: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: archivar },
    (valor) => rpc("admin_archivar_entrenador", { p_entrenador: id, p_archivar: valor }),
    archivar ? "Entrenador archivado." : "Entrenador restaurado.",
    organizacion,
  );
}

export async function crearUbicacion(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerUbicacion(form),
    (d) => rpc("admin_crear_ubicacion", { p_id: d.id, p_nombre: d.nombre, p_enlace: d.enlace }),
    "Ubicación agregada.",
    organizacion,
  );
}

export async function archivarUbicacion(id: string, archivar: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: archivar },
    (valor) => rpc("admin_archivar_ubicacion", { p_ubicacion: id, p_archivar: valor }),
    archivar ? "Ubicación archivada." : "Ubicación restaurada.",
    organizacion,
  );
}

export type EstadoInvitar = EstadoFormulario & { enlace?: { token: string; email: string; caduca: string } };

// La base devuelve el enlace secreto una sola vez; la pantalla lo muestra para
// copiarlo y entregarlo. Con el correo activado también puede mandarse.
type Llamada = (email: string, clave: string) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
async function invitar(form: FormData, llamada: Llamada, enviar: Llamada, rutas: string[]): Promise<EstadoInvitar> {
  const email = leerCorreo(form);
  if ("error" in email) return fallo(email.error, email.campo);
  const clave = String(form.get("clave") ?? "");
  const porCorreo = form.get("via") === "correo";
  if (porCorreo && (!correoListo(process.env) || !esUuid(clave))) return fallo("El envío de correos no está activado.");
  const { data, error } = await (porCorreo ? enviar : llamada)(email.datos, clave);
  if (error) return fallo(mensajeDeError(error));
  if (porCorreo) {
    after(() => vaciarCola());
    for (const ruta of rutas) revalidatePath(ruta);
    return { ok: `Invitación en camino a ${email.datos}.`, vez: Date.now() };
  }
  const [creada] = data as { token: string; caduca_en: string }[];
  for (const ruta of rutas) revalidatePath(ruta);
  return { ok: "Invitación creada.", vez: Date.now(), enlace: { token: creada.token, email: email.datos, caduca: creada.caduca_en } };
}

export async function invitarRepresentante(familiaId: string, _previo: EstadoInvitar, form: FormData): Promise<EstadoInvitar> {
  return invitar(form, async (email) => rpc("admin_invitar_representante", { p_familia: familiaId, p_email: email }), async (email, clave) => rpc("admin_enviar_invitacion", { p_clave: clave, p_familia: familiaId, p_email: email }), [
    `/admin/familias/${familiaId}`,
    "/admin/familias",
  ]);
}

export async function invitarEntrenador(entrenadorId: string, nombre: string, _previo: EstadoInvitar, form: FormData): Promise<EstadoInvitar> {
  return invitar(
    form,
    async (email) => rpc("invitar_personal", { p_email: email, p_personal: { rol: "entrenador", nombre, ficha_id: entrenadorId } }),
    async (email, clave) => rpc("enviar_invitacion_personal", { p_clave: clave, p_email: email, p_personal: { rol: "entrenador", nombre, ficha_id: entrenadorId } }),
    organizacion,
  );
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
