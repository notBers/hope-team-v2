// Transporte según el modo del canal.
// - simulacion: no recibe `fetch`; nada puede salir a la red.
// - pruebas: solo con WA_ALLOW_TEST_SEND=true y a números de WA_TEST_RECIPIENT;
//   cualquier otro destinatario se rechaza antes de llamar a Meta.
// - produccion: deshabilitado por código; crear el transporte lanza un error.

import { enviarAMeta, type EntornoMeta, type ResultadoEnvio, type Saliente } from "./meta";
import { listaAutorizada } from "./telefono";

export type Modo = "simulacion" | "pruebas" | "produccion";

export interface Transporte {
  readonly modo: "simulacion" | "pruebas";
  enviar(para: string, mensaje: Saliente, referencia: string): Promise<ResultadoEnvio>;
}

export class ProduccionDeshabilitada extends Error {
  constructor() {
    super("El modo producción está deshabilitado en este entorno.");
  }
}

export function crearTransporteSimulado(opciones: { fallar?: "transitorio" | "permanente" | "ambiguo" } = {}): Transporte {
  return {
    modo: "simulacion",
    async enviar(_para, _mensaje, referencia) {
      if (opciones.fallar === "transitorio") return { resultado: "transitorio", codigo: "simulado", detalle: "Fallo transitorio simulado." };
      if (opciones.fallar === "permanente") return { resultado: "permanente", codigo: "simulado", detalle: "Fallo permanente simulado." };
      if (opciones.fallar === "ambiguo") return { resultado: "ambiguo", codigo: "simulado", detalle: "Respuesta perdida simulada." };
      return { resultado: "aceptado", wamid: `sim.${referencia}` };
    },
  };
}

export type MotivoBloqueo = "pruebas_no_habilitadas" | "destinatario_no_autorizado" | "configuracion_incompleta" | null;

// Comprueba sin llamar a la red si un envío de prueba está permitido.
export function bloqueoDePrueba(entorno: EntornoMeta, para: string): MotivoBloqueo {
  if (!entorno.allowTestSend) return "pruebas_no_habilitadas";
  if (!entorno.token || !entorno.phoneNumberId || entorno.phoneNumberId === "0" || !entorno.graphVersion) return "configuracion_incompleta";
  if (!listaAutorizada(entorno.testRecipients ?? undefined).includes(para)) return "destinatario_no_autorizado";
  return null;
}

export function crearTransporte(modo: Modo, entorno: EntornoMeta, f: typeof fetch): Transporte {
  if (modo === "produccion") throw new ProduccionDeshabilitada();
  if (modo === "simulacion") return crearTransporteSimulado();
  return {
    modo: "pruebas",
    async enviar(para, mensaje, referencia) {
      const bloqueo = bloqueoDePrueba(entorno, para);
      if (bloqueo) return { resultado: "permanente", codigo: bloqueo, detalle: "Envío bloqueado antes de contactar con Meta." };
      return enviarAMeta(entorno, para, mensaje, referencia, f);
    },
  };
}
