"use server";

import { createHmac } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { esUuid, mensajeDeError } from "../academia/admin/validacion";
import { leerCorreo } from "../cuenta/recuperacion/validacion";
import { exigirAdministrador, exigirGeneral } from "../cuenta/sesion";
import { vaciarCola } from "./cola";
import { correoListo, esDominio } from "./config";
import { prepararDominio, type Dominio } from "./resend";

export type EstadoCorreo = { ok?: string; error?: string };
const apagado = "El envío de correos no está activado.";

// La clave nace al pintar el botón: repetir la misma petición no manda otro correo.
async function encolar(funcion: string, argumentos: Record<string, unknown>, listo: (dato: unknown) => string): Promise<EstadoCorreo> {
  if (!correoListo(process.env)) return { error: apagado };
  const { supabase } = await exigirAdministrador("/admin/accesos");
  const { data, error } = await supabase.rpc(funcion, argumentos);
  if (error) return { error: mensajeDeError(error) };
  after(() => vaciarCola());
  revalidatePath("/admin", "layout");
  return { ok: listo(data) };
}

export async function enviarInvitacion(clave: string, familia: string, correo: string): Promise<EstadoCorreo> {
  if (!esUuid(clave) || !esUuid(familia)) return { error: "La cuenta no es válida." };
  return encolar("admin_enviar_invitacion", { p_clave: clave, p_familia: familia, p_email: correo }, () => `Invitación en camino a ${correo}.`);
}

export async function enviarContrasena(clave: string, usuario: string): Promise<EstadoCorreo> {
  if (!esUuid(clave) || !esUuid(usuario)) return { error: "La cuenta no es válida." };
  return encolar("admin_enviar_contrasena", { p_clave: clave, p_usuario: usuario }, () => "Correo en camino.");
}

export async function invitarATodos(clave: string, recordar: boolean): Promise<EstadoCorreo> {
  if (!esUuid(clave)) return { error: "Vuelve a abrir la página." };
  return encolar("admin_invitar_todos", { p_clave: clave, p_recordar: recordar }, (n) => (n === 0 ? "No había nadie pendiente." : n === 1 ? "Sale 1 correo." : `Salen ${n} correos.`));
}

export async function reintentarCorreo(correo: string | null): Promise<EstadoCorreo> {
  if (correo !== null && !esUuid(correo)) return { error: "El correo no es válido." };
  return encolar("admin_reintentar_correo", { p_correo: correo }, () => "En camino.");
}

export async function enviarPrueba(clave: string): Promise<EstadoCorreo> {
  if (!esUuid(clave)) return { error: "Vuelve a abrir la página." };
  return encolar("general_enviar_prueba", { p_clave: clave }, (correo) => `En camino a ${correo}. Revisa tu bandeja.`);
}

export type EstadoSolicitud = { enviado?: boolean; error?: string; email?: string };

// «Primera vez» y «Olvidé mi contraseña». Responde lo mismo, y tarda lo mismo, exista o no la cuenta.
export async function solicitarEnlace(_previo: EstadoSolicitud, form: FormData): Promise<EstadoSolicitud> {
  const leido = leerCorreo(form);
  if ("error" in leido) return { error: leido.error, email: String(form.get("email") ?? "") };
  if (!correoListo(process.env)) return { error: apagado, email: leido.email };
  const cabeceras = await headers();
  const ip = cabeceras.get("x-real-ip") ?? cabeceras.get("x-forwarded-for")?.split(",")[0].trim() ?? "sin-origen";
  const origen = createHmac("sha256", process.env.SUPABASE_SECRET_KEY ?? "").update(ip).digest("hex");
  const { error } = await createPrivilegedSupabaseClient().rpc("servicio_solicitar_correo", { p_email: leido.email, p_origen: origen });
  if (error) {
    console.error("Correo: no se registró la solicitud", error.code);
    return { error: "No pudimos enviar el enlace. Inténtalo en unos minutos.", email: leido.email };
  }
  after(() => vaciarCola());
  return { enviado: true };
}

export type EstadoDominio = { error?: string; dominio?: Dominio };

export async function revisarDominio(_previo: EstadoDominio, form: FormData): Promise<EstadoDominio> {
  await exigirGeneral("/admin/general/correo");
  const clave = process.env.RESEND_API_KEY?.trim();
  if (!clave) return { error: "Falta RESEND_API_KEY en Vercel." };
  const nombre = String(form.get("dominio") ?? "").trim().toLowerCase();
  if (!esDominio(nombre)) return { error: "Escribe el dominio completo, por ejemplo hopeteam.app." };
  return prepararDominio(clave, nombre);
}
