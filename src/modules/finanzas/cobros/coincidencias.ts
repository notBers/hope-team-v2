// Pagos parecidos que la base devuelve cuando detiene un registro o una
// validación (código LFC01). Sin dependencias de servidor: lo usa también el
// formulario del navegador.

export type MotivoCoincidencia = "referencia" | "archivo" | "fecha_importe";

export type CoincidenciaPago = {
  id: string;
  motivo: MotivoCoincidencia;
  estado: "en_revision" | "validado";
  origen: "familia" | "administracion";
  medio: "transferencia" | "efectivo";
  importe_centavos: number;
  fecha_pago: string;
  referencia: string | null;
  recibo_numero: number | null;
  // El mismo archivo está en la cuenta de otra familia (T027).
  otra_familia?: boolean;
};

export const codigoCoincidencia = "LFC01";

export const textoMotivoCoincidencia: Record<MotivoCoincidencia, string> = {
  referencia: "Misma referencia e importe",
  archivo: "Mismo archivo de comprobante",
  fecha_importe: "Misma fecha e importe, sin referencia para distinguirlos",
};

const motivos = new Set<string>(Object.keys(textoMotivoCoincidencia));

// El detalle llega como texto JSON desde la base. Cualquier forma inesperada
// se descarta: entonces solo se muestra el mensaje general.
export function leerCoincidencias(detalle: string | null | undefined): CoincidenciaPago[] {
  if (!detalle) return [];
  try {
    const valor: unknown = JSON.parse(detalle);
    if (!Array.isArray(valor)) return [];
    return valor.filter(
      (c): c is CoincidenciaPago =>
        typeof c === "object" &&
        c !== null &&
        typeof c.id === "string" &&
        motivos.has(c.motivo) &&
        Number.isInteger(c.importe_centavos) &&
        typeof c.fecha_pago === "string",
    );
  } catch {
    return [];
  }
}
