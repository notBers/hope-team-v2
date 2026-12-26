import { formatMxn } from "../../../shared/format-mxn";
import type { Modalidad, Periodicidad, TipoBeneficio, TipoPlan } from "./validacion";

// Las vigencias son días de calendario en la hora de México, con final
// inclusivo, igual que en la base (privado.hoy()).

export function hoyEnMexicoIso(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(ahora);
}

export function sumarDias(dia: string, dias: number): string {
  const fecha = new Date(`${dia}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

const formatoDia = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

export function formatearDia(dia: string): string {
  return formatoDia.format(new Date(`${dia}T00:00:00Z`));
}

export type TarifaFila = { id: string; importe_centavos: number; vigente_desde: string; anulada_en: string | null };

export type EstadoTarifa = "vigente" | "programada" | "anterior" | "anulada";

// La tarifa que rige en un día: la última no anulada que ya empezó.
export function tarifaEn<T extends TarifaFila>(tarifas: T[], dia: string): T | null {
  return (
    tarifas
      .filter((t) => t.anulada_en === null && t.vigente_desde <= dia)
      .sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde))[0] ?? null
  );
}

export function estadoTarifa(tarifa: TarifaFila, tarifas: TarifaFila[], hoy: string): EstadoTarifa {
  if (tarifa.anulada_en !== null) return "anulada";
  if (tarifa.vigente_desde > hoy) return "programada";
  return tarifaEn(tarifas, hoy)?.id === tarifa.id ? "vigente" : "anterior";
}

export type EstadoPeriodo = "vigente" | "programado" | "finalizado" | "anulado";

export function estadoPeriodo(p: { vigente_desde: string; vigente_hasta: string | null; anulado_en: string | null }, hoy: string): EstadoPeriodo {
  if (p.anulado_en !== null) return "anulado";
  if (p.vigente_desde > hoy) return "programado";
  if (p.vigente_hasta !== null && p.vigente_hasta < hoy) return "finalizado";
  return "vigente";
}

export type BeneficioValor = { modalidad: Modalidad; porcentaje: number | null; importe_centavos: number | null };

export function describirValor(b: BeneficioValor): string {
  if (b.modalidad === "porcentaje") return `${b.porcentaje} % de descuento`;
  if (b.modalidad === "descuento") return `${formatMxn(b.importe_centavos ?? 0)} de descuento`;
  return `Precio acordado ${formatMxn(b.importe_centavos ?? 0)}`;
}

export type Referencia =
  | { tipo: "sin_tarifa" }
  | { tipo: "tarifa"; centavos: number }
  | { tipo: "con_beneficio"; centavos: number; tarifa: number }
  | { tipo: "acumulacion_pendiente"; tarifa: number; beneficios: number };

// Importe de referencia de un plan en un día. No es un cargo. Con más de un
// beneficio vigente no se calcula: la acumulación no está confirmada.
export function importeReferencia(tarifa: number | null, beneficios: BeneficioValor[]): Referencia {
  if (tarifa === null) return { tipo: "sin_tarifa" };
  if (beneficios.length === 0) return { tipo: "tarifa", centavos: tarifa };
  if (beneficios.length > 1) return { tipo: "acumulacion_pendiente", tarifa, beneficios: beneficios.length };
  const [b] = beneficios;
  let centavos: number;
  if (b.modalidad === "porcentaje") {
    // Redondeo al centavo más cercano; la mitad sube.
    centavos = Math.floor((tarifa * (100 - (b.porcentaje ?? 0)) + 50) / 100);
  } else if (b.modalidad === "descuento") {
    centavos = Math.max(0, tarifa - (b.importe_centavos ?? 0));
  } else {
    centavos = b.importe_centavos ?? 0;
  }
  return { tipo: "con_beneficio", centavos, tarifa };
}

export const textoTipoPlan: Record<TipoPlan, string> = { mensualidad: "Mensualidad", servicio: "Servicio adicional" };

export const textoPeriodicidad: Record<Periodicidad, string> = {
  mensual: "Mensual",
  semanal: "Semanal",
  unica: "Pago único",
  sin_confirmar: "Frecuencia por confirmar",
};

export const textoTipoBeneficio: Record<TipoBeneficio, string> = {
  beca: "Beca",
  hermanos: "Descuento de hermanos",
  acuerdo: "Acuerdo",
  excepcion: "Excepción individual",
};

export const textoModalidad: Record<Modalidad, string> = {
  porcentaje: "Porcentaje de descuento",
  descuento: "Importe fijo de descuento",
  precio: "Precio acordado",
};

export const textoEstadoTarifa: Record<EstadoTarifa, string> = {
  vigente: "Vigente",
  programada: "Programada",
  anterior: "Anterior",
  anulada: "Anulada",
};

export const textoEstadoPeriodo: Record<EstadoPeriodo, string> = {
  vigente: "Vigente",
  programado: "Programado",
  finalizado: "Finalizado",
  anulado: "Anulado",
};
