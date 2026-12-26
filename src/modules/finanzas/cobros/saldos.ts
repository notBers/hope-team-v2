import { formatMxn } from "../../../shared/format-mxn";
import { describirValor, formatearDia, sumarDias, textoTipoBeneficio, type BeneficioValor } from "../planes/vigencia";
import type { TipoBeneficio } from "../planes/validacion";

// Reglas de lectura de cargos y pagos. Los importes son centavos enteros. La
// base es la que decide; estas funciones solo resumen lo que RLS devuelve.

export type Movimiento = { importe_centavos: number };

// Neto de movimientos: aplicaciones menos correcciones.
export function neto(movimientos: Movimiento[]): number {
  return movimientos.reduce((total, m) => total + m.importe_centavos, 0);
}

export type EstadoCargo = "pendiente" | "parcial" | "pagado" | "vencido" | "anulado";

export function estadoCargo(
  cargo: { importe_centavos: number; vence_el: string; anulado_en: string | null },
  aplicado: number,
  hoy: string,
): EstadoCargo {
  if (cargo.anulado_en !== null) return "anulado";
  if (aplicado >= cargo.importe_centavos) return "pagado";
  if (aplicado > 0) return "parcial";
  return cargo.vence_el < hoy ? "vencido" : "pendiente";
}

export function saldoCargo(cargo: { importe_centavos: number; anulado_en: string | null }, aplicado: number): number {
  return cargo.anulado_en !== null ? 0 : Math.max(0, cargo.importe_centavos - aplicado);
}

// Saldo a favor de un pago: lo validado que no se aplicó ni se devolvió.
export function disponiblePago(pago: { estado: EstadoPago; importe_centavos: number | null; devuelto?: number }, aplicado: number): number {
  return pago.estado === "validado" && pago.importe_centavos !== null ? pago.importe_centavos - aplicado - (pago.devuelto ?? 0) : 0;
}

// Primer y último día del mes que contiene el día dado (AAAA-MM-DD).
export function mesDe(dia: string): { desde: string; hasta: string } {
  const [anio, mes] = dia.split("-").map(Number);
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const prefijo = dia.slice(0, 8);
  return { desde: `${prefijo}01`, hasta: `${prefijo}${String(ultimo).padStart(2, "0")}` };
}

// Propuesta de vencimiento: día 5 del mes, como los cobros mensuales. Nunca
// antes del inicio del período.
export function venceSugerido(desde: string): string {
  const quinto = `${desde.slice(0, 8)}05`;
  return quinto >= desde ? quinto : sumarDias(desde, 4);
}

const formatoMes = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", month: "long", year: "numeric" });

export function describirPeriodo(desde: string, hasta: string): string {
  const mes = mesDe(desde);
  if (mes.desde === desde && mes.hasta === hasta) return formatoMes.format(new Date(`${desde}T00:00:00Z`));
  return desde === hasta ? formatearDia(desde) : `${formatearDia(desde)} – ${formatearDia(hasta)}`;
}

export type BeneficioCopia = BeneficioValor & { id: string; tipo: TipoBeneficio };

export function describirBeneficio(b: BeneficioCopia): string {
  return `${textoTipoBeneficio[b.tipo] ?? "Beneficio"}: ${describirValor(b)}`;
}

// Explicación del importe de un cargo para la familia y la administración.
export function detalleImporte(cargo: {
  modo: "calculado" | "manual";
  tarifa_centavos: number | null;
  beneficios: BeneficioCopia[];
  motivo_importe: string | null;
}): string {
  const tarifa = cargo.tarifa_centavos !== null ? `Tarifa ${formatMxn(cargo.tarifa_centavos)}` : "Sin tarifa vigente";
  const beneficios = cargo.beneficios.map(describirBeneficio);
  if (cargo.modo === "manual") {
    const referencia = [tarifa, ...beneficios].join("; ");
    return `Importe indicado por la administración: ${cargo.motivo_importe}. Referencia: ${referencia}.`;
  }
  return beneficios.length > 0 ? `${tarifa}; ${beneficios.join("; ")}.` : `${tarifa}.`;
}

export type EstadoPago = "en_revision" | "validado" | "observado" | "anulado" | "vinculado";

export const textoEstadoPago: Record<EstadoPago, string> = {
  en_revision: "En revisión",
  validado: "Validado",
  observado: "Corrección pedida",
  anulado: "Anulado",
  vinculado: "Comprobante de otro pago",
};

export type OrigenAplicacion = "manual" | "automatica" | "anulacion" | "cancelacion";

export const textoOrigenAplicacion: Record<OrigenAplicacion, string> = {
  manual: "Aplicación",
  automatica: "Saldo a favor aplicado al emitir",
  anulacion: "Compensación por anulación",
  cancelacion: "Compensación por pedido cancelado",
};

export const textoEstadoCargo: Record<EstadoCargo, string> = {
  pendiente: "Pendiente",
  parcial: "Pago parcial",
  pagado: "Pagado",
  vencido: "Vencido",
  anulado: "Anulado",
};

// Una nota de crédito reduce lo que se debe: no es dinero recibido.
export const textoMedio = { transferencia: "Transferencia", efectivo: "Efectivo", nota_credito: "Nota de crédito" } as const;
export type MedioPago = keyof typeof textoMedio;

export type OrigenCargo = "academia" | "tienda" | "taller" | "servicio" | "manual";
export const textoOrigenCargo: Record<OrigenCargo, string> = {
  academia: "Mensualidad",
  tienda: "Tienda",
  taller: "Taller",
  servicio: "Servicio",
  manual: "Manual",
};

export function numeroRecibo(numero: number): string {
  return `R-${String(numero).padStart(6, "0")}`;
}

export type OperacionSaldoBreve = {
  estado: "aplicado" | "parcial" | "sin_saldo" | "pagado" | "revision";
  aplicado_centavos: number;
  pendiente_centavos: number;
  motivo: string | null;
} | null;

// Resultado de aplicar el saldo a favor a un cargo, para el aviso del formulario.
export function mensajeSaldo(inicio: string, operacion: OperacionSaldoBreve): string {
  if (!operacion) return inicio;
  switch (operacion.estado) {
    case "aplicado":
      return `${inicio} Se aplicaron ${formatMxn(operacion.aplicado_centavos)} del saldo a favor y el cargo quedó pagado.`;
    case "parcial":
      return `${inicio} Se aplicaron ${formatMxn(operacion.aplicado_centavos)} del saldo a favor; quedan ${formatMxn(operacion.pendiente_centavos)} pendientes.`;
    case "sin_saldo":
      return `${inicio} La cuenta no tiene saldo a favor; el cargo queda pendiente.`;
    case "pagado":
      return `${inicio} El cargo ya estaba cubierto.`;
    case "revision":
      return `${inicio} No se aplicó saldo a favor: ${operacion.motivo}`;
  }
}
