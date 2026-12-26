// Horas de Quito (America/Guayaquil). Ecuador continental está en UTC−5 todo
// el año, sin horario de verano: los cálculos usan ese desfase fijo.

import type { Calendario } from "./tipos";

const desfaseMs = 5 * 60 * 60 * 1000;
const diaMs = 24 * 60 * 60 * 1000;

export type Local = { fecha: string; hora: string; minutos: number; diaSemana: number };

// Fecha y hora de Quito de un instante. diaSemana: 1 lunes … 7 domingo.
export function enQuito(instante: Date): Local {
  const l = new Date(instante.getTime() - desfaseMs);
  const fecha = l.toISOString().slice(0, 10);
  const hora = l.toISOString().slice(11, 16);
  const dia = l.getUTCDay();
  return { fecha, hora, minutos: l.getUTCHours() * 60 + l.getUTCMinutes(), diaSemana: dia === 0 ? 7 : dia };
}

// Instante de una fecha y hora de Quito.
export function desdeQuito(fecha: string, hora = "00:00"): Date {
  return new Date(Date.parse(`${fecha}T${hora}:00.000Z`) + desfaseMs);
}

export function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * diaMs).toISOString().slice(0, 10);
}

export function sumarMeses(fecha: string, meses: number): string {
  const [a, m, d] = fecha.split("-").map(Number);
  const destino = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0)).getUTCDate();
  destino.setUTCDate(Math.min(d, ultimo));
  return destino.toISOString().slice(0, 10);
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / diaMs);
}

function aMinutos(hora: string): number {
  const [h, m] = hora.split(":").map(Number);
  return h * 60 + m;
}

type Ventana = Pick<Calendario, "dias" | "hora_desde" | "hora_hasta" | "silencios">;

export function enVentana(ventana: Ventana, instante: Date): boolean {
  const l = enQuito(instante);
  if (!ventana.dias.includes(l.diaSemana)) return false;
  if (l.minutos < aMinutos(ventana.hora_desde) || l.minutos >= aMinutos(ventana.hora_hasta)) return false;
  return !ventana.silencios.some((s) => l.fecha >= s.desde && l.fecha <= s.hasta);
}

// Primer instante permitido desde `instante` (inclusive), o null si no hay
// ninguno antes de `limite`.
export function siguienteHueco(ventana: Ventana, instante: Date, limite: Date): Date | null {
  let actual = instante;
  for (let i = 0; i < 400 && actual < limite; i++) {
    const l = enQuito(actual);
    const permitido = ventana.dias.includes(l.diaSemana) && !ventana.silencios.some((s) => l.fecha >= s.desde && l.fecha <= s.hasta);
    if (permitido) {
      if (l.minutos < aMinutos(ventana.hora_desde)) {
        const inicio = desdeQuito(l.fecha, ventana.hora_desde);
        return inicio < limite ? inicio : null;
      }
      if (l.minutos < aMinutos(ventana.hora_hasta)) return actual;
    }
    actual = desdeQuito(sumarDias(l.fecha, 1), "00:00");
  }
  return null;
}

const formatoDia = new Intl.DateTimeFormat("es-EC", { day: "numeric", month: "long", timeZone: "America/Guayaquil" });
const formatoDiaSemana = new Intl.DateTimeFormat("es-EC", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Guayaquil" });
const formatoHora = new Intl.DateTimeFormat("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
const formatoFechaHora = new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Guayaquil" });

export function textoDia(instante: Date | string): string {
  const d = typeof instante === "string" ? (instante.length === 10 ? desdeQuito(instante, "12:00") : new Date(instante)) : instante;
  return formatoDia.format(d);
}
export function textoDiaCorto(instante: Date | string): string {
  return formatoDiaSemana.format(new Date(instante));
}
export function textoHora(instante: Date | string): string {
  return formatoHora.format(new Date(instante));
}
export function textoFechaHora(instante: Date | string): string {
  return formatoFechaHora.format(new Date(instante));
}
