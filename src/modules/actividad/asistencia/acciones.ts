"use server";

import { revalidatePath } from "next/cache";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { esUuid, mensajeDeError } from "../../academia/admin/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { leerAsistencia, leerCronograma } from "./validacion";

// Las acciones llaman a funciones de la base con la sesión de quien las usa.
// La base comprueba que gestiona la sesión, bloquea, compara versiones y
// reconoce los reintentos por su clave de operación.

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function revalidar(sesionId: string) {
  revalidatePath(`/entrenador/sesiones/${sesionId}`);
  revalidatePath(`/admin/calendario/sesiones/${sesionId}`);
  revalidatePath("/familia/asistencia");
}

export async function guardarAsistencia(sesionId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const leido = leerAsistencia(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("guardar_asistencia", {
    p_sesion: sesionId,
    p_operacion: d.operacion,
    p_marcas: d.marcas,
    p_motivo: d.motivo,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(sesionId);
  const n = Number(data);
  return { ok: n === 1 ? "Se guardó 1 marca." : `Se guardaron ${n} marcas.`, vez: Date.now() };
}

export async function guardarCronograma(sesionId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(sesionId)) return error("No existe esa sesión.");
  const leido = leerCronograma(form);
  if ("error" in leido) return error(leido.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("guardar_cronograma", {
    p_sesion: sesionId,
    p_version: leido.datos.version,
    p_contenido: leido.datos.contenido,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(sesionId);
  return { ok: "Plan guardado.", vez: Date.now() };
}
