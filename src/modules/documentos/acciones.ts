"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { esUuid, limpiarTexto, mensajeDeError } from "../academia/admin/validacion";
import { exigirAdministrador } from "../cuenta/sesion";
import { bucketDocumentos, leerArchivo, rutaArchivo } from "./archivo";

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

// La sesión autoriza la subida. Solo el servidor que validó el archivo puede
// escribir en el bucket y registrar la versión.
export async function subirDocumento(alumnoId: string, tipoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(alumnoId) || !esUuid(tipoId)) return error("El documento no es válido.");
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return error("Inicia sesión para subir documentos.");
  const { data: permitido } = await supabase.rpc("familia_puede_subir_documento", { p_alumno: alumnoId });
  if (permitido !== true) return error("No puedes subir documentos para ese alumno.");

  const leido = await leerArchivo(form.get("archivo"));
  if ("error" in leido) return error(leido.error);
  const { bytes, formato, nombre } = leido.datos;
  const privado = createPrivilegedSupabaseClient();
  const ruta = rutaArchivo(alumnoId, randomUUID(), formato);
  const bucket = privado.storage.from(bucketDocumentos);
  const subida = await bucket.upload(ruta, bytes, { contentType: formato.mime, upsert: false });
  if (subida.error) return error("No se pudo subir el archivo. Inténtalo de nuevo.");

  const registro = await privado.rpc("familia_registrar_documento", {
    p_usuario: user.id, p_alumno: alumnoId, p_tipo: tipoId, p_ruta: ruta, p_nombre: nombre,
  });
  if (registro.error) {
    // Solo limpiar cuando Postgres confirmó un rechazo. Ante un fallo de red
    // el registro podría haber quedado confirmado.
    if (["P0001", "42501", "23514"].includes(registro.error.code)) await bucket.remove([ruta]);
    return error(mensajeDeError(registro.error));
  }

  revalidatePath("/portal/documentos");
  revalidatePath("/portal/inicio");
  revalidatePath(`/portal/alumnos/${alumnoId}`);
  return { ok: "Documento recibido. El equipo lo revisará.", vez: Date.now() };
}

export async function revisarDocumento(versionId: string, aprobar: boolean, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(versionId)) return error("El documento no es válido.");
  const observacion = aprobar ? null : limpiarTexto(form.get("observacion"));
  if (!aprobar && !observacion) return error("Escribe qué debe corregir la cuenta.");
  if (observacion && observacion.length > 500) return error("Usa como máximo 500 caracteres en la observación.");

  const { supabase } = await exigirAdministrador("/admin/documentos");
  const { error: fallo } = await supabase.rpc("admin_revisar_documento", { p_version: versionId, p_aprobar: aprobar, p_observacion: observacion });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/admin/documentos");
  return { ok: aprobar ? "Documento aprobado." : "Corrección pedida a la cuenta.", vez: Date.now() };
}
