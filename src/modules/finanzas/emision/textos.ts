import type { ReglaParciales } from "./validacion";

// Textos de la emisión periódica compartidos por las pantallas y las pruebas.

export const estadosEmision = ["pendiente", "emitido", "cubierto", "beca", "omitido", "revision", "fallido"] as const;
export type EstadoEmision = (typeof estadosEmision)[number];

export const textoEstadoEmision: Record<EstadoEmision, string> = {
  pendiente: "Pendiente",
  emitido: "Emitido",
  cubierto: "Ya tenía cargo",
  beca: "Beca total",
  omitido: "Omitido",
  revision: "Para revisar",
  fallido: "Falló",
};

// Resultado previsto en la vista previa, antes de crear el lote.
export type EstadoPrevisto = "emitir" | "cubierto" | "beca" | "omitido" | "revision" | "ya_procesado";
export const textoEstadoPrevisto: Record<EstadoPrevisto, string> = {
  emitir: "Se emite",
  cubierto: "Ya tiene cargo",
  beca: "Beca total",
  omitido: "Se omite",
  revision: "Para revisar",
  ya_procesado: "Ya procesado",
};

export type OrigenLote = "programado" | "manual" | "recuperacion";
export const textoOrigenLote: Record<OrigenLote, string> = {
  programado: "Programado",
  manual: "Manual",
  recuperacion: "Recuperación",
};

export const textoParciales: Record<ReglaParciales, string> = {
  revision: "Dejar para revisión",
  prorrateo: "Prorratear por días",
};

// Estados que la administración puede devolver a pendiente con un motivo.
export function sePuedeReintentar(estado: EstadoEmision): boolean {
  return estado === "omitido" || estado === "revision" || estado === "fallido";
}

// Primer día del período que corresponde emitir en una fecha, con la misma
// regla que privado.periodo_a_emitir: el período que contiene fecha + anticipación.
export function periodoPorEmitir(periodicidad: "mensual" | "semanal", fecha: string, anticipacion: number): { desde: string; hasta: string } {
  const [a, m, d] = fecha.split("-").map(Number);
  const objetivo = new Date(Date.UTC(a, m - 1, d + anticipacion));
  if (periodicidad === "mensual") {
    const desde = new Date(Date.UTC(objetivo.getUTCFullYear(), objetivo.getUTCMonth(), 1));
    const hasta = new Date(Date.UTC(objetivo.getUTCFullYear(), objetivo.getUTCMonth() + 1, 0));
    return { desde: desde.toISOString().slice(0, 10), hasta: hasta.toISOString().slice(0, 10) };
  }
  const lunes = new Date(objetivo);
  lunes.setUTCDate(objetivo.getUTCDate() - ((objetivo.getUTCDay() + 6) % 7));
  const domingo = new Date(lunes);
  domingo.setUTCDate(lunes.getUTCDate() + 6);
  return { desde: lunes.toISOString().slice(0, 10), hasta: domingo.toISOString().slice(0, 10) };
}
