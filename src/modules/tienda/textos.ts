import type { EstadoPagoPedido, EstadoPedido, EstadoReserva } from "./datos";

// Textos de la tienda compartidos por las pantallas y las pruebas.

export const textoEstadoPedido: Record<EstadoPedido, string> = {
  confirmado: "Confirmado",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

export const textoPagoPedido: Record<EstadoPagoPedido, string> = {
  pendiente: "Por pagar",
  parcial: "Pago parcial",
  pagado: "Pagado",
  anulado: "Sin cobro",
};

export const textoReserva: Record<EstadoReserva, string> = {
  reservada: "Reservado",
  entregada: "Entregado",
  liberada: "Liberado",
};

export const textoMovimientoInventario = {
  alta: "Alta",
  ajuste: "Ajuste",
  reserva: "Reserva",
  liberacion: "Liberación",
  entrega: "Entrega",
  taller: "Usado en taller",
  devolucion_taller: "Devuelto del taller",
} as const;

export const bandejasPedidos = [
  { valor: "por_pagar", texto: "Por pagar" },
  { valor: "por_entregar", texto: "Por entregar" },
  { valor: "revision", texto: "Para revisar" },
  { valor: "entregados", texto: "Entregados" },
  { valor: "cancelados", texto: "Cancelados" },
] as const;
