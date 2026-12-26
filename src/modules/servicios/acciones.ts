"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { esUuid, mensajeDeError } from "../academia/admin/validacion";
import { leerSolicitud } from "./reglas";

const error = (mensaje: string, campo?: string): EstadoFormulario => ({ error: mensaje, campo, vez: Date.now() });
const ok = (mensaje: string): EstadoFormulario => ({ ok: mensaje, vez: Date.now() });

function revalidar() {
  for (const ruta of ["/portal/servicios", "/portal/pagos", "/portal/taller", "/admin/servicios"]) revalidatePath(ruta);
}

export async function solicitarServicio(recurrente: boolean, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerSolicitud(form, recurrente);
  if ("error" in leido) return error(leido.error, leido.campo);
  const d = leido.datos;
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("familia_solicitar_servicio", {
    p_familia: d.familia,
    p_alumno: d.alumno,
    p_plan: d.plan,
    p_cantidad: d.cantidad,
    p_fecha: d.fecha,
    p_nota: d.nota,
    p_clave: d.clave,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  return ok("Solicitud enviada. Abajo puedes seguirla.");
}

export async function cancelarSolicitud(id: string): Promise<EstadoFormulario> {
  if (!esUuid(id)) return error("La solicitud no es válida.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("familia_cancelar_solicitud", { p_solicitud: id });
  revalidar();
  return fallo ? error(mensajeDeError(fallo)) : ok("Solicitud cancelada.");
}

export async function resolverSolicitud(id: string, aprobar: boolean, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(id)) return error("La solicitud no es válida.");
  const motivo = String(form.get("motivo") ?? "").trim();
  const desde = String(form.get("desde") ?? "");
  if (!aprobar && !motivo) return error("Escribe el motivo.", "motivo");
  if (motivo.length > 300) return error("Usa como máximo 300 caracteres en el motivo.", "motivo");
  if (desde && !/^\d{4}-\d{2}-\d{2}$/.test(desde)) return error("Revisa la fecha de inicio.", "desde");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_resolver_solicitud", { p_solicitud: id, p_aprobar: aprobar, p_motivo: aprobar ? null : motivo, p_desde: desde || null });
  revalidar();
  return fallo ? error(mensajeDeError(fallo)) : ok(aprobar ? "Solicitud aprobada." : "Solicitud rechazada.");
}
