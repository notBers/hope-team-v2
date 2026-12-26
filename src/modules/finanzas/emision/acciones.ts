"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { esUuid, mensajeDeError } from "../../academia/admin/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { hoyEnMexicoIso } from "../planes/vigencia";
import { leerConfiguracion, leerLote, leerReintento, leerTamanoLote } from "./validacion";

// Acciones de la emisión periódica con la sesión de quien las usa. La base
// comprueba el rol, bloquea filas, registra el cambio y no repite cargos.

const rutaEmision = "/admin/emision";

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function ok(mensaje: string): EstadoFormulario {
  return { ok: mensaje, vez: Date.now() };
}

export async function guardarConfiguracion(planId: string, periodicidad: string, _previo: EstadoFormulario, form: FormData) {
  if (!esUuid(planId)) return error("El plan no es válido.");
  const leido = leerConfiguracion(form, periodicidad, hoyEnMexicoIso());
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_guardar_configuracion_emision", {
    p_plan: planId,
    p_vigente_desde: d.vigenteDesde,
    p_activa: d.activa,
    p_inicio: d.inicio,
    p_dias_anticipacion: d.anticipacion,
    p_dias_vencimiento: d.vencimiento,
    p_parciales: d.parciales,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/admin/planes");
  revalidatePath(rutaEmision);
  return ok("Configuración guardada. Rige para los períodos que empiezan desde la fecha indicada.");
}

export async function pausarProgramador(pausar: boolean, _previo: EstadoFormulario, form: FormData) {
  const tamano = leerTamanoLote(form);
  if ("error" in tamano) return error(tamano.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_pausar_programador", { p_pausado: pausar, p_lote_maximo: tamano.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(rutaEmision);
  return ok(pausar ? "Programador en pausa." : "Programador activo.");
}

export async function crearLote(_previo: EstadoFormulario, form: FormData) {
  const leido = leerLote(form, hoyEnMexicoIso());
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const area = form.get("p_area");
  if (!esUuid(area)) return error("Recarga la página y vuelve a intentarlo.");
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("admin_crear_lote_emision", { p_fecha: d.fecha, p_plan: d.plan, p_periodo: d.periodo, p_clave: d.clave, p_area: area });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(rutaEmision);
  redirect(`${rutaEmision}/lotes/${data as string}`);
}

// Procesa el lote en tramos de 50 candidatos, cada uno en su transacción,
// hasta terminar o agotar unos segundos. Lo que quede sigue pendiente.
const tramo = 50;
const segundos = 20;

export async function procesarLote(loteId: string, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  if (!esUuid(loteId)) return error("El lote no es válido.");
  const supabase = await createSupabaseServerClient();
  const limite = Date.now() + segundos * 1000;
  let total = 0;
  for (;;) {
    const { data, error: fallo } = await supabase.rpc("admin_procesar_lote", { p_lote: loteId, p_limite: tramo });
    if (fallo) {
      revalidatePath(`${rutaEmision}/lotes/${loteId}`);
      return error(`${mensajeDeError(fallo)}${total > 0 ? ` Se procesaron ${total} antes del error.` : ""}`);
    }
    total += data as number;
    if ((data as number) < tramo || Date.now() > limite) break;
  }
  revalidatePath(rutaEmision);
  revalidatePath(`${rutaEmision}/lotes/${loteId}`);
  if (total === 0) return ok("No quedaba ningún candidato pendiente.");
  return ok(`${total === 1 ? "Se procesó 1 candidato" : `Se procesaron ${total} candidatos`}. Revisa el resultado abajo.`);
}

export async function reintentarEmision(emisionId: string, loteId: string, _previo: EstadoFormulario, form: FormData) {
  if (!esUuid(emisionId) || !esUuid(loteId)) return error("La emisión no es válida.");
  const motivo = leerReintento(form);
  if ("error" in motivo) return error(motivo.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_reintentar_emision", { p_emision: emisionId, p_motivo: motivo.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(`${rutaEmision}/lotes/${loteId}`);
  return ok("Queda pendiente. Procesa el lote para volver a evaluarlo.");
}
