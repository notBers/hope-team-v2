// Contrato de las propuestas de cobro (T027). Sin dependencias de servidor: lo
// usan también los formularios. Importes en centavos enteros.

export type ModoPropuesta = "cargos" | "anticipo" | "ayuda";

export type LineaPropuesta = { cargoId: string; centavos: number };

// La base detuvo la operación porque algo cambió desde que se revisó. El
// detalle trae el antes y el ahora de cada destino. No se confirmó nada.
export const codigoCambio = "HTM02";

export type MotivoCambio =
  | "saldo"
  | "excede"
  | "pagado"
  | "anulado"
  | "sin_vinculo"
  | "reserva_vencida"
  | "otro_comprobante"
  | "inexistente"
  | "credito";

export type CambioDestino = {
  motivo: MotivoCambio;
  cargo_id?: string;
  importe_centavos?: number;
  antes?: { pendiente_centavos?: number; en_revision_otros_centavos?: number; disponible_centavos?: number };
  ahora: { pendiente_centavos?: number; en_revision_otros_centavos?: number; disponible_centavos?: number; estado?: string };
};

export const textoMotivoCambio: Record<MotivoCambio, string> = {
  saldo: "Su saldo cambió",
  excede: "El importe supera lo pendiente",
  pagado: "Ya está pagado",
  anulado: "Se anuló",
  sin_vinculo: "Ya no pertenece a esta cuenta",
  reserva_vencida: "La reserva del pedido venció",
  otro_comprobante: "Hay otro comprobante en revisión para este cargo",
  inexistente: "Ya no existe",
  credito: "El saldo a favor cambió",
};

// Cualquier forma inesperada se descarta: queda el mensaje general.
export function leerCambios(detalle: string | null | undefined): CambioDestino[] {
  if (!detalle) return [];
  try {
    const valor: unknown = JSON.parse(detalle);
    if (!Array.isArray(valor)) return [];
    return valor.filter(
      (c): c is CambioDestino =>
        typeof c === "object" && c !== null && Object.hasOwn(textoMotivoCambio, c.motivo) && typeof c.ahora === "object" && c.ahora !== null,
    );
  } catch {
    return [];
  }
}
