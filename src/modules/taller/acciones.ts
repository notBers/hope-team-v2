"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { esUuid, limpiarTexto, mensajeDeError, type Resultado } from "../academia/admin/validacion";
import { formatMxn } from "../../shared/format-mxn";
import { procesarFotoTaller } from "./imagen";
import { vaciarCola } from "../correo/cola";
import { correoListo } from "../correo/config";
import type { Estado, Refaccion } from "./tipos";
import { bucketTaller, leerBici, leerConceptos, leerFecha, leerTexto, leerUuid, leerVersion, momentos, tiposTrabajo } from "./validacion";

// Acciones del taller con la sesión de quien las usa. La base comprueba el
// actor, bloquea filas, compara versiones y es idempotente con cada clave.

type Sesion = Awaited<ReturnType<typeof createSupabaseServerClient>>;

const error = (mensaje: string, campo?: string): EstadoFormulario => ({ error: mensaje, campo, vez: Date.now() });
const ok = (mensaje: string): EstadoFormulario => ({ ok: mensaje, vez: Date.now() });

function revalidar(id?: string) {
  for (const ruta of ["/admin/taller", "/mecanico", "/mecanico/historial", "/portal/taller", "/portal/bicicletas"]) revalidatePath(ruta);
  if (id) for (const ruta of [`/admin/taller/${id}`, `/mecanico/vouchers/${id}`, `/portal/taller/${id}`]) revalidatePath(ruta);
}

// Llama una función de la base sobre un voucher. Con error también se revalida:
// si cambió mientras tanto, la pantalla se pone al día.
async function ejecutar(id: string, funcion: string, argumentos: Record<string, unknown>, mensaje: string): Promise<EstadoFormulario> {
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc(funcion, argumentos);
  revalidar(id);
  return fallo ? error(mensajeDeError(fallo)) : ok(mensaje);
}

// ─── Trabajo ───────────────────────────────────────────────────────────────

export async function cambiarEstado(id: string, estado: Estado, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const version = leerVersion(form);
  const mensaje = leerTexto(form, "mensaje", "el mensaje", 1000, false);
  if (!esUuid(id) || "error" in version) return error("El formulario caducó. Recarga la página.");
  if ("error" in mensaje) return error(mensaje.error);
  return ejecutar(id, "taller_cambiar_estado", { p_voucher: id, p_version: version.datos, p_estado: estado, p_mensaje: mensaje.datos }, "Etapa actualizada.");
}

export async function asignarMecanico(id: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const version = leerVersion(form);
  const fecha = leerFecha(form, "prometido");
  const mecanico = String(form.get("mecanico") ?? "");
  if (!esUuid(id) || "error" in version) return error("El formulario caducó. Recarga la página.");
  if ("error" in fecha) return error(fecha.error, fecha.campo);
  if (mecanico && !esUuid(mecanico)) return error("Elige un mecánico.");
  return ejecutar(id, "admin_asignar_mecanico", { p_voucher: id, p_version: version.datos, p_mecanico: mecanico || null, p_prometido: fecha.datos }, "Asignación guardada.");
}

export async function registrarAvance(id: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const mensaje = leerTexto(form, "avance", "la nota", 1000);
  if (!esUuid(id)) return error("El trabajo no es válido.");
  if ("error" in mensaje) return error(mensaje.error, mensaje.campo);
  const visible = form.get("visible") === "si";
  return ejecutar(id, "taller_registrar_avance", { p_voucher: id, p_mensaje: mensaje.datos, p_visible: visible }, visible ? "Publicado: el cliente ya lo ve." : "Nota interna guardada.");
}

export async function guardarPresupuesto(id: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const enviar = form.get("intento") === "enviar";
  const version = leerVersion(form);
  const clave = leerUuid(form, "clave");
  const diagnostico = leerTexto(form, "diagnostico", "el diagnóstico", 2000);
  const nota = leerTexto(form, "nota", "la nota", 500, false);
  const conceptos = leerConceptos(form.get("lineas"), enviar);
  if (!esUuid(id)) return error("El trabajo no es válido.");
  if ("error" in version) return error(version.error);
  if ("error" in clave) return error(clave.error);
  if ("error" in diagnostico) return error(diagnostico.error, diagnostico.campo);
  if ("error" in nota) return error(nota.error, nota.campo);
  if ("error" in conceptos) return error(conceptos.error);
  return ejecutar(
    id,
    "taller_guardar_presupuesto",
    { p_voucher: id, p_version: version.datos, p_diagnostico: diagnostico.datos, p_lineas: conceptos.datos, p_nota: nota.datos, p_enviar: enviar, p_clave: clave.datos },
    enviar ? "Presupuesto enviado al cliente." : "Guardado sin enviar.",
  );
}

export async function buscarRefacciones(texto: string): Promise<{ filas: Refaccion[] } | { error: string }> {
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("taller_refacciones", { p_texto: String(texto).slice(0, 80) });
  if (fallo) return { error: mensajeDeError(fallo) };
  return { filas: (data ?? []) as Refaccion[] };
}

export async function responderEnMostrador(id: string, presupuesto: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const clave = leerUuid(form, "clave");
  const respuesta = form.get("respuesta");
  const constancia = leerTexto(form, "constancia", "cómo respondió el cliente", 300);
  if (!esUuid(id) || !esUuid(presupuesto) || "error" in clave) return error("El formulario caducó. Recarga la página.");
  if (respuesta !== "si" && respuesta !== "no") return error("Indica si aceptó o no.", "respuesta");
  if ("error" in constancia) return error(constancia.error, constancia.campo);
  return ejecutar(
    id,
    "admin_responder_presupuesto",
    { p_presupuesto: presupuesto, p_aprobar: respuesta === "si", p_constancia: constancia.datos, p_clave: clave.datos },
    respuesta === "si" ? "Autorización registrada." : "Rechazo registrado.",
  );
}

export async function responderPresupuesto(id: string, presupuesto: string, aprobar: boolean, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const clave = leerUuid(form, "clave");
  const motivo = leerTexto(form, "motivo", "el motivo", 500, !aprobar);
  if (!esUuid(id) || !esUuid(presupuesto) || "error" in clave) return error("El formulario caducó. Recarga la página.");
  if ("error" in motivo) return error(motivo.error, motivo.campo);
  const salida = await ejecutar(
    id,
    "familia_responder_presupuesto",
    { p_presupuesto: presupuesto, p_aprobar: aprobar, p_motivo: motivo.datos, p_clave: clave.datos },
    aprobar ? "Presupuesto aprobado." : "Enviamos tu respuesta al taller.",
  );
  revalidatePath("/portal/pagos");
  return salida;
}

export async function entregar(id: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const version = leerVersion(form);
  const recibe = leerTexto(form, "recibe", "quién recibe la bici", 120);
  const motivo = leerTexto(form, "motivo_adeudo", "el motivo", 300, false);
  if (!esUuid(id) || "error" in version) return error("El formulario caducó. Recarga la página.");
  if ("error" in recibe) return error(recibe.error, recibe.campo);
  if ("error" in motivo) return error(motivo.error, motivo.campo);
  return ejecutar(id, "admin_entregar_voucher", { p_voucher: id, p_version: version.datos, p_recibe: recibe.datos, p_motivo_adeudo: motivo.datos }, "Bici entregada.");
}

export async function cancelarTrabajo(id: string, quien: "admin" | "familia", _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const clave = leerUuid(form, "clave");
  const motivo = leerTexto(form, "motivo", "el motivo de la cancelación", 300);
  if (!esUuid(id) || "error" in clave) return error("El formulario caducó. Recarga la página.");
  if ("error" in motivo) return error(motivo.error, motivo.campo);
  const supabase = await createSupabaseServerClient();
  const funcion = quien === "admin" ? "admin_cancelar_voucher" : "familia_cancelar_voucher";
  const { data, error: fallo } = await supabase.rpc(funcion, { p_voucher: id, p_motivo: motivo.datos, p_clave: clave.datos });
  revalidar(id);
  revalidatePath("/portal/pagos");
  if (fallo) return error(mensajeDeError(fallo));
  const liberado = (data as { liberado_centavos?: number } | null)?.liberado_centavos ?? 0;
  return ok(liberado > 0 ? `Trabajo cancelado. ${formatMxn(liberado)} quedan como saldo a favor.` : "Trabajo cancelado.");
}

// ─── Alta ──────────────────────────────────────────────────────────────────

type Alta = { familia: string; alumno: string | null; bicicleta: string; titulo: string; descripcion: string; fecha: string | null; clave: string };

// Cuenta, bici (existente o nueva) y problema. La bici nueva usa el id que
// llegó con el formulario: repetir el envío no la duplica.
async function prepararAlta(supabase: Sesion, form: FormData): Promise<Resultado<Alta>> {
  const familia = leerUuid(form, "familia", "Elige la cuenta.");
  if ("error" in familia) return familia;
  const clave = leerUuid(form, "clave");
  if ("error" in clave) return clave;
  const alumno = String(form.get("alumno") ?? "");
  if (alumno && !esUuid(alumno)) return { error: "Elige a un rider de la lista.", campo: "alumno" };
  const titulo = limpiarTexto(form.get("titulo"));
  if (!titulo) return { error: "Escribe en pocas palabras qué necesita la bici.", campo: "titulo" };
  if (titulo.length > 120) return { error: "Resume en 120 caracteres; el detalle va abajo.", campo: "titulo" };
  const descripcion = leerTexto(form, "descripcion", "qué le pasa a la bici", 2000);
  if ("error" in descripcion) return descripcion;
  const fecha = leerFecha(form, "fecha");
  if ("error" in fecha) return fecha;

  let bicicleta = String(form.get("bicicleta") ?? "");
  if (bicicleta === "nueva") {
    const bici = leerBici(form);
    if ("error" in bici) return bici;
    const nueva = leerUuid(form, "bici_nueva");
    if ("error" in nueva) return nueva;
    const { error: fallo } = await supabase.rpc("guardar_bicicleta", { p_id: nueva.datos, p_familia: familia.datos, p_alumno: alumno || null, p_datos: bici.datos });
    if (fallo) return { error: mensajeDeError(fallo) };
    bicicleta = nueva.datos;
  }
  if (!esUuid(bicicleta)) return { error: "Elige una bici o registra una nueva.", campo: "bicicleta" };
  return { datos: { familia: familia.datos, alumno: alumno || null, bicicleta, titulo, descripcion: descripcion.datos!, fecha: fecha.datos, clave: clave.datos } };
}

function argumentosAlta(d: Alta) {
  return { p_familia: d.familia, p_alumno: d.alumno, p_bicicleta: d.bicicleta, p_titulo: d.titulo, p_descripcion: d.descripcion, p_fecha: d.fecha, p_clave: d.clave };
}

export async function recibirEnMostrador(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const supabase = await createSupabaseServerClient();
  const alta = await prepararAlta(supabase, form);
  if ("error" in alta) return error(alta.error, alta.campo);
  const tipo = String(form.get("tipo") ?? "mecanico");
  if (!(tiposTrabajo as readonly string[]).includes(tipo)) return error("Elige el tipo de trabajo.", "tipo");
  const { data, error: fallo } = await supabase.rpc("admin_crear_voucher", { ...argumentosAlta(alta.datos), p_tipo: tipo });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  redirect(`/admin/taller/${data as string}`);
}

// No redirige: el navegador sube primero las fotos y después navega.
export async function solicitarTrabajo(form: FormData): Promise<{ id: string } | { error: string; campo?: string }> {
  const supabase = await createSupabaseServerClient();
  const alta = await prepararAlta(supabase, form);
  if ("error" in alta) return alta;
  const { data, error: fallo } = await supabase.rpc("familia_solicitar_voucher", argumentosAlta(alta.datos));
  if (fallo) return { error: mensajeDeError(fallo) };
  revalidar();
  return { id: data as string };
}

// ─── Fotos ─────────────────────────────────────────────────────────────────

export async function subirFoto(id: string, form: FormData): Promise<{ ok: true } | { error: string }> {
  const momento = String(form.get("momento") ?? "");
  if (!esUuid(id) || !(momentos as readonly string[]).includes(momento)) return { error: "La foto no es válida." };
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return { error: "Tu sesión terminó. Vuelve a ingresar." };
  // Sin acceso al trabajo no se procesa ni se guarda nada.
  const { data: visible } = await supabase.rpc("voucher_detalle", { p_voucher: id });
  if (!visible) return { error: "No puedes agregar fotos a este trabajo." };
  const procesada = await procesarFotoTaller(form.get("foto"));
  if ("error" in procesada) return procesada;

  const privilegiado = createPrivilegedSupabaseClient();
  const bucket = privilegiado.storage.from(bucketTaller);
  const ruta = `${id}/${randomUUID()}.jpg`;
  const subida = await bucket.upload(ruta, procesada.foto.bytes, { contentType: "image/jpeg", upsert: false });
  if (subida.error) return { error: "No se pudo guardar la foto. Inténtalo de nuevo." };
  const { error: fallo } = await privilegiado.rpc("servicio_registrar_foto_voucher", {
    p_usuario: sesion.user.id,
    p_voucher: id,
    p_ruta: ruta,
    p_momento: momento,
    p_ancho: procesada.foto.ancho,
    p_alto: procesada.foto.alto,
  });
  if (fallo) {
    await bucket.remove([ruta]);
    return { error: mensajeDeError(fallo) };
  }
  revalidar(id);
  return { ok: true };
}

// ─── Bicicletas ────────────────────────────────────────────────────────────

export async function guardarBicicleta(id: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const familia = leerUuid(form, "familia", "Elige la cuenta.");
  const bici = leerBici(form);
  const alumno = String(form.get("alumno") ?? "");
  if (!esUuid(id)) return error("La bicicleta no es válida.");
  if ("error" in familia) return error(familia.error, familia.campo);
  if ("error" in bici) return error(bici.error, bici.campo);
  if (alumno && !esUuid(alumno)) return error("Elige a un rider de la lista.", "alumno");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("guardar_bicicleta", { p_id: id, p_familia: familia.datos, p_alumno: alumno || null, p_datos: bici.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/portal/bicicletas");
  revalidatePath(`/portal/bicicletas/${id}`);
  if (form.get("alta") === "si") redirect(`/portal/bicicletas/${id}`);
  return ok("Bicicleta guardada.");
}

export async function archivarBicicleta(id: string, archivar: boolean): Promise<EstadoFormulario> {
  if (!esUuid(id)) return error("La bicicleta no es válida.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("archivar_bicicleta", { p_id: id, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/portal/bicicletas");
  revalidatePath(`/portal/bicicletas/${id}`);
  return ok(archivar ? "Bicicleta archivada." : "Bicicleta de vuelta en tu garaje.");
}

// ─── Mecánicos ─────────────────────────────────────────────────────────────

export async function guardarMecanico(id: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const nombre = limpiarTexto(form.get("nombre"));
  if (!esUuid(id)) return error("La ficha no es válida.");
  if (!nombre) return error("Escribe el nombre del mecánico.", "nombre");
  if (nombre.length > 80) return error("Usa como máximo 80 caracteres en el nombre.", "nombre");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_crear_mecanico", { p_id: id, p_nombre: nombre, p_puede_cotizar: form.get("cotiza") === "si" });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/admin/taller/mecanicos");
  return ok("Ficha guardada.");
}

export async function archivarMecanico(id: string, archivar: boolean): Promise<EstadoFormulario> {
  if (!esUuid(id)) return error("La ficha no es válida.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_archivar_mecanico", { p_mecanico: id, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/admin/taller/mecanicos");
  return ok(archivar ? "Ficha archivada." : "Ficha restaurada.");
}

export type EstadoInvitacionMecanico = { error?: string; enlace?: string; enviado?: string };

export async function invitarMecanico(fichaId: string, nombre: string, _previo: EstadoInvitacionMecanico, form: FormData): Promise<EstadoInvitacionMecanico> {
  const email = limpiarTexto(form.get("email")).toLowerCase();
  if (!esUuid(fichaId)) return { error: "La ficha no es válida." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Escribe un correo válido." };
  const supabase = await createSupabaseServerClient();
  if (form.get("via") === "correo") {
    const clave = String(form.get("clave") ?? "");
    if (!correoListo(process.env) || !esUuid(clave)) return { error: "El envío de correos no está activado." };
    const { error: sinEnviar } = await supabase.rpc("enviar_invitacion_personal", { p_clave: clave, p_email: email, p_personal: { rol: "mecanico", nombre, ficha_id: fichaId } });
    if (sinEnviar) return { error: mensajeDeError(sinEnviar) };
    after(() => vaciarCola());
    return { enviado: email };
  }
  const { data, error: fallo } = await supabase.rpc("invitar_personal", { p_email: email, p_personal: { rol: "mecanico", nombre, ficha_id: fichaId } });
  if (fallo) return { error: mensajeDeError(fallo) };
  const fila = (Array.isArray(data) ? data[0] : data) as { token?: string } | null;
  if (!fila?.token) return { error: "No se pudo crear la invitación." };
  return { enlace: `/invitacion/${fila.token}` };
}
