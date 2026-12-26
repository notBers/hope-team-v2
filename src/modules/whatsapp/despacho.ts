// Un lote de la cola: la base revalida, reserva presupuesto y entrega los
// envíos; el transporte los manda; cada intento se cierra con su resultado.
// En simulación, la entrega se confirma con un estado simulado que pasa por la
// misma conciliación que el webhook real (consume la reserva del libro simulado).

import type { ResultadoEnvio, Saliente } from "./meta";
import type { Transporte } from "./transporte";
import type { Mensaje } from "./tipos";

export type Tomado = {
  envio_id: string;
  intento: number;
  telefono: string;
  proposito: string;
  categoria: string;
  contenido: { tipo: string; variables?: Record<string, string>; [campo: string]: unknown };
  plantilla: { clave: string; idioma: string; cuerpo: string; variables: string[] } | null;
  simulado: boolean;
};

type Fallo = { message: string; code?: string } | null;

export interface Cola {
  tomar(limite: number, ahora: Date): Promise<{ data: Tomado[] | null; error: Fallo }>;
  resultado(envio: string, intento: number, r: ResultadoEnvio, ahora: Date): Promise<{ error: Fallo }>;
  estado(wamid: string, estado: "sent" | "delivered" | "read" | "failed", ahora: Date, envio: string, facturable: boolean, categoria: string): Promise<{ error: Fallo }>;
}

export type ResumenDespacho = { tomados: number; aceptados: number; fallidos: number; reintentos: number; conciliar: number; sinCerrar: number };

export function mensajeDe(t: Tomado): Saliente {
  if (t.plantilla) {
    const valores = t.contenido.variables ?? {};
    return { tipo: "plantilla", clave: t.plantilla.clave, idioma: t.plantilla.idioma, parametros: t.plantilla.variables.map((v) => valores[v] ?? "") };
  }
  return t.contenido as unknown as Mensaje;
}

export async function despachar(cola: Cola, transporte: Transporte, opciones: { limite: number; ahora: () => Date }): Promise<ResumenDespacho> {
  const { data, error } = await cola.tomar(opciones.limite, opciones.ahora());
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  const resumen: ResumenDespacho = { tomados: data?.length ?? 0, aceptados: 0, fallidos: 0, reintentos: 0, conciliar: 0, sinCerrar: 0 };
  for (const t of data ?? []) {
    // Un envío planificado en simulación jamás pasa por un transporte real ni al revés.
    let r: ResultadoEnvio;
    if (t.simulado !== (transporte.modo === "simulacion")) {
      r = { resultado: "permanente", codigo: "modo_distinto", detalle: "El envío pertenece a otro modo del canal." };
    } else {
      try {
        r = await transporte.enviar(t.telefono, mensajeDe(t), `envio:${t.envio_id}:${t.intento}`);
      } catch (e) {
        r = { resultado: "ambiguo", codigo: "excepcion", detalle: e instanceof Error ? e.message.slice(0, 200) : "Error desconocido." };
      }
    }
    const cierre = await cola.resultado(t.envio_id, t.intento, r, opciones.ahora());
    if (cierre.error) {
      resumen.sinCerrar += 1;
      continue;
    }
    if (r.resultado === "aceptado") {
      resumen.aceptados += 1;
      if (t.simulado) await cola.estado(r.wamid, "delivered", opciones.ahora(), t.envio_id, true, t.categoria);
    } else if (r.resultado === "ambiguo") resumen.conciliar += 1;
    else if (r.resultado === "transitorio") resumen.reintentos += 1;
    else resumen.fallidos += 1;
  }
  return resumen;
}

export function describirDespacho(r: ResumenDespacho): string {
  if (r.tomados === 0) return "No había envíos listos para salir.";
  const partes = [`${r.tomados} ${r.tomados === 1 ? "envío procesado" : "envíos procesados"}`, `${r.aceptados} aceptados`];
  if (r.reintentos > 0) partes.push(`${r.reintentos} para reintentar`);
  if (r.conciliar > 0) partes.push(`${r.conciliar} por conciliar`);
  if (r.fallidos > 0) partes.push(`${r.fallidos} fallidos`);
  if (r.sinCerrar > 0) partes.push(`${r.sinCerrar} sin cerrar`);
  return `${partes.join(", ")}.`;
}
