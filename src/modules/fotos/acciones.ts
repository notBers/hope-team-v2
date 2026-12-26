"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { exigirAdministrador } from "../cuenta/sesion";
import { esUuid, limpiarTexto, mensajeDeError } from "../academia/admin/validacion";
import { leerRecorte, procesarFoto } from "./imagen";
import { bucketFotos, rutaFoto } from "./reglas";

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function revalidarFichas(alumnoId: string) {
  revalidatePath("/portal/documentos");
  revalidatePath(`/portal/alumnos/${alumnoId}`);
  revalidatePath(`/admin/alumnos/${alumnoId}`);
}

// El objeto anterior ya no se sirve: la base lo marcó como sustituido o
// retirado. Si falla la eliminación, el objeto queda sin acceso posible.
async function eliminarObjeto(ruta: string | null) {
  if (!ruta) return;
  const { error: fallo } = await createPrivilegedSupabaseClient().storage.from(bucketFotos).remove([ruta]);
  if (fallo) console.error(`No se pudo eliminar la foto anterior ${ruta}: ${fallo.message}`);
}

// La sesión autoriza el cambio. Solo el servidor guarda en el bucket la imagen
// ya recortada y reexportada, y la registra como versión vigente.
export async function guardarFoto(alumnoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(alumnoId)) return error("El alumno no es válido.");
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return error("Inicia sesión para cambiar la foto.");
  const { data: permitido } = await supabase.rpc("familia_puede_cambiar_foto", { p_alumno: alumnoId });
  if (permitido !== true) return error("No puedes cambiar la foto de ese alumno.");

  const procesada = await procesarFoto(form.get("foto"), leerRecorte(form));
  if ("error" in procesada) return error(procesada.error);
  const { bytes, ancho, alto } = procesada.foto;

  const privado = createPrivilegedSupabaseClient();
  const ruta = rutaFoto(alumnoId, randomUUID());
  const bucket = privado.storage.from(bucketFotos);
  const subida = await bucket.upload(ruta, bytes, { contentType: "image/jpeg", upsert: false });
  if (subida.error) return error("No se pudo guardar la foto. Inténtalo de nuevo.");

  const registro = await privado
    .rpc("familia_registrar_foto", { p_usuario: user.id, p_alumno: alumnoId, p_ruta: ruta, p_ancho: ancho, p_alto: alto })
    .single<{ id: string; ruta_anterior: string | null }>();
  if (registro.error) {
    // Solo se limpia ante un rechazo confirmado: tras un fallo de red el
    // registro pudo quedar confirmado y la foto nueva sería la vigente.
    if (["P0001", "42501", "23514", "23505"].includes(registro.error.code)) await bucket.remove([ruta]);
    return error(mensajeDeError(registro.error));
  }
  await eliminarObjeto(registro.data.ruta_anterior);

  revalidarFichas(alumnoId);
  return { ok: registro.data.ruta_anterior ? "Foto sustituida." : "Foto guardada.", vez: Date.now() };
}

export async function retirarFotoFamilia(alumnoId: string): Promise<EstadoFormulario> {
  if (!esUuid(alumnoId)) return error("El alumno no es válido.");
  const supabase = await createSupabaseServerClient();
  const { data: ruta, error: fallo } = await supabase.rpc("familia_retirar_foto", { p_alumno: alumnoId });
  if (fallo) return error(mensajeDeError(fallo));
  await eliminarObjeto(ruta);
  revalidarFichas(alumnoId);
  return { ok: ruta ? "Foto retirada." : "El alumno ya no tenía foto.", vez: Date.now() };
}

export async function retirarFotoAdmin(alumnoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(alumnoId)) return error("El alumno no es válido.");
  const motivo = limpiarTexto(form.get("motivo"));
  if (!motivo) return error("Escribe el motivo del retiro.");
  if (motivo.length > 300) return error("Usa como máximo 300 caracteres en el motivo.");
  const { supabase } = await exigirAdministrador(`/admin/alumnos/${alumnoId}`);
  const { data: ruta, error: fallo } = await supabase.rpc("admin_retirar_foto", { p_alumno: alumnoId, p_motivo: motivo });
  if (fallo) return error(mensajeDeError(fallo));
  await eliminarObjeto(ruta);
  revalidarFichas(alumnoId);
  return { ok: ruta ? "Foto retirada." : "El alumno ya no tenía foto.", vez: Date.now() };
}
