"use server";

import { revalidatePath } from "next/cache";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { esUuid, limpiarTexto, mensajeDeError } from "../../academia/admin/validacion";
import { exigirAdministrador } from "../../cuenta/sesion";
import { leerDestinatarios } from "../avisos/validacion";
import { crearAdaptadorSimulado, type EnvioTomado } from "./adaptador";
import { describirLote, procesarLote } from "./procesar";

// Acciones de la cola. Todas pasan por funciones `admin_*`: la base comprueba
// el rol, respeta la pausa, reparte los envíos sin repetirlos y guarda cada
// intento. El canal es siempre el simulado.

const tamañoLote = 20;

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function revalidar() {
  revalidatePath("/admin/avisos/envios");
  revalidatePath("/admin/avisos", "layout");
}

export async function procesarCola(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const { supabase } = await exigirAdministrador("/admin/avisos/envios");
  const { data: cola, error: falloCola } = await supabase.from("cola_envios").select("pausada").single();
  if (falloCola) return error(mensajeDeError(falloCola));
  if (cola.pausada) return error("La cola está en pausa. Reanúdala para procesar los envíos.");
  const adaptador = crearAdaptadorSimulado({ fallar: form.get("simular_fallo") === "si" });
  try {
    const resumen = await procesarLote(
      {
        tomar: async (limite) => {
          const r = await supabase.rpc("admin_tomar_envios", { p_limite: limite });
          return { data: r.data as EnvioTomado[] | null, error: r.error };
        },
        completar: async (envio, enviado, detalle) => {
          const r = await supabase.rpc("admin_completar_envio", {
            p_envio: envio.envio_id,
            p_intento: envio.intento,
            p_enviado: enviado,
            p_detalle: detalle,
          });
          return { error: r.error };
        },
      },
      adaptador,
      tamañoLote,
    );
    revalidar();
    return { ok: describirLote(resumen), vez: Date.now() };
  } catch (e) {
    return error(mensajeDeError(e as { code?: string; message: string }));
  }
}

export async function pausarCola(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo === "") return error("Escribe el motivo de la pausa.");
  if (motivo.length > 200) return error("Usa como máximo 200 caracteres en el motivo.");
  const { supabase } = await exigirAdministrador("/admin/avisos/envios");
  const { error: fallo } = await supabase.rpc("admin_pausar_cola", { p_pausar: true, p_motivo: motivo });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  return { ok: "Cola en pausa. Los intentos en curso pueden terminar.", vez: Date.now() };
}

export async function reanudarCola(_previo: EstadoFormulario, _form: FormData): Promise<EstadoFormulario> {
  void _form;
  const { supabase } = await exigirAdministrador("/admin/avisos/envios");
  const { error: fallo } = await supabase.rpc("admin_pausar_cola", { p_pausar: false, p_motivo: null });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  return { ok: "Cola reanudada.", vez: Date.now() };
}

export async function reintentarEnvio(envioId: string, _previo: EstadoFormulario, _form: FormData): Promise<EstadoFormulario> {
  void _form;
  if (!esUuid(envioId)) return error("No existe ese envío.");
  const { supabase } = await exigirAdministrador("/admin/avisos/envios");
  const { error: fallo } = await supabase.rpc("admin_reintentar_envio", { p_envio: envioId });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  return { ok: "Listo para el próximo lote.", vez: Date.now() };
}

export async function prepararRecordatorios(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const familias = leerDestinatarios(form.get("familias"));
  if (familias.length === 0) return error("Ninguna cuenta tiene saldo pendiente.");
  const area = form.get("area");
  if (!esUuid(area)) return error("Recarga la página y vuelve a intentarlo.");
  const { supabase } = await exigirAdministrador("/admin/avisos/envios");
  const { data, error: fallo } = await supabase.rpc("admin_preparar_recordatorios", { p_familias: familias, p_area: area });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar();
  const n = Number(data);
  if (n === 0) return { ok: "Esas cuentas ya tenían su recordatorio de este mes. No se añadió ninguno.", vez: Date.now() };
  return { ok: `${n} ${n === 1 ? "recordatorio añadido" : "recordatorios añadidos"} a la cola.`, vez: Date.now() };
}
