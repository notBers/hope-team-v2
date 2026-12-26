// Tipos y catálogos del canal WhatsApp (T025). Los mismos valores se validan
// en la base (`privado.wa_validar_definicion`, `privado.wa_variables_permitidas`).

export const propositos = ["cobros", "pagos", "agenda", "tienda"] as const;
export type Proposito = (typeof propositos)[number];

export const finalidades = ["cobros", "agenda", "tienda", "consultas"] as const;
export type Finalidad = (typeof finalidades)[number];

export const tiposDisparador = [
  "fecha",
  "recurrencia",
  "vencimiento",
  "antes_evento",
  "despues_evento",
  "evento_cambiado",
  "evento_cancelado",
  "pago_validado",
  "pago_rechazado",
  "pedido_listo",
] as const;
export type TipoDisparador = (typeof tiposDisparador)[number];

export type Disparador =
  | { tipo: "fecha"; fecha: string; hora: string }
  | { tipo: "recurrencia"; desde: string; hora: string; cada: number; unidad: "dias" | "semanas" | "meses" }
  | { tipo: "vencimiento"; momento: "antes" | "despues"; dias: number }
  | { tipo: "antes_evento" | "despues_evento"; cantidad: number; unidad: "horas" | "dias" }
  | { tipo: "evento_cambiado" | "evento_cancelado" | "pago_validado" | "pago_rechazado" | "pedido_listo" };

export const tiposEvento = ["entrenamiento", "rodada", "carrera", "competencia", "campamento", "evento"] as const;
export type TipoEvento = (typeof tiposEvento)[number];
export const textoTipoEvento: Record<TipoEvento, string> = {
  entrenamiento: "Entrenamiento",
  rodada: "Rodada",
  carrera: "Carrera",
  competencia: "Competencia",
  campamento: "Campamento",
  evento: "Evento",
};

export type CondicionLista = { tipo: "condicion"; campo: "familia" | "categoria"; op: "en" | "no_en"; valor: string[] };
export type CondicionDeuda = { tipo: "condicion"; campo: "deuda"; op: "mayor_o_igual" | "menor"; valor: number };
export type CondicionMora = { tipo: "condicion"; campo: "mora_dias"; op: "mayor_o_igual"; valor: number };
export type CondicionEvento = { tipo: "condicion"; campo: "tipo_evento"; op: "es"; valor: TipoEvento };
export type Condicion = CondicionLista | CondicionDeuda | CondicionMora | CondicionEvento;
export type Grupo = { tipo: "grupo"; union: "y" | "o"; elementos: (Grupo | Condicion)[] };

export type Silencio = { desde: string; hasta: string };
export type Calendario = {
  desde: string | null;
  hasta: string | null;
  dias: number[];
  hora_desde: string;
  hora_hasta: string;
  silencios: Silencio[];
};

export type Definicion = {
  disparador: Disparador;
  audiencia: Grupo;
  exclusiones: Grupo | null;
  plantilla: string;
  calendario: Calendario;
  frecuencia: { intervalo_dias: number; maximo: number };
};

export const disparadoresPorProposito: Record<Proposito, TipoDisparador[]> = {
  cobros: ["fecha", "recurrencia", "vencimiento"],
  pagos: ["pago_validado", "pago_rechazado"],
  agenda: ["fecha", "recurrencia", "antes_evento", "despues_evento", "evento_cambiado", "evento_cancelado"],
  tienda: ["pedido_listo"],
};

export const variablesPorProposito: Record<Proposito | "prueba", string[]> = {
  cobros: ["familia", "alumnos", "saldo", "vence", "portal"],
  pagos: ["familia", "importe", "fecha_pago", "recibo", "portal"],
  agenda: ["familia", "alumnos", "evento", "fecha", "hora", "lugar"],
  tienda: ["familia", "pedido", "total", "portal"],
  prueba: [],
};

export const finalidadDe: Record<Proposito | "consultas" | "prueba", Finalidad | null> = {
  cobros: "cobros",
  pagos: "cobros",
  agenda: "agenda",
  tienda: "tienda",
  consultas: "consultas",
  prueba: null,
};

export const textoProposito: Record<Proposito | "consultas" | "prueba", string> = {
  cobros: "Cobros",
  pagos: "Pagos",
  agenda: "Agenda",
  tienda: "Tienda",
  consultas: "Consultas del bot",
  prueba: "Prueba",
};

export const textoFinalidad: Record<Finalidad, string> = {
  cobros: "Saldos, vencimientos y pagos",
  agenda: "Entrenamientos, eventos y cambios de horario",
  tienda: "Pedidos de la tienda",
  consultas: "Consultas por WhatsApp (saldo, calendario, pedidos y taller)",
};

export const textoDisparador: Record<TipoDisparador, string> = {
  fecha: "En una fecha",
  recurrencia: "Cada cierto tiempo",
  vencimiento: "Respecto al vencimiento de un cargo",
  antes_evento: "Antes de una actividad",
  despues_evento: "Después de una actividad",
  evento_cambiado: "Cuando cambia una actividad",
  evento_cancelado: "Cuando se cancela una actividad",
  pago_validado: "Cuando se valida un pago",
  pago_rechazado: "Cuando se observa (rechaza) un comprobante",
  pedido_listo: "Cuando hay un pedido confirmado por entregar",
};

export const textoVariable: Record<string, string> = {
  familia: "Nombre de la cuenta",
  alumnos: "Nombres de pila de los riders",
  saldo: "Saldo pendiente",
  vence: "Fecha de vencimiento",
  portal: "Enlace al portal",
  importe: "Importe del pago",
  fecha_pago: "Fecha del pago",
  recibo: "Número de recibo",
  evento: "Actividad",
  fecha: "Fecha de la actividad",
  hora: "Hora de la actividad",
  lugar: "Punto de reunión",
  pedido: "Número de pedido",
  total: "Total del pedido",
};

export const categoriasPlantilla = ["utility", "marketing", "authentication"] as const;
export type CategoriaPlantilla = (typeof categoriasPlantilla)[number];
export type CategoriaPrecio = CategoriaPlantilla | "service";

export const textoCategoria: Record<CategoriaPrecio, string> = {
  utility: "Utilidad",
  marketing: "Marketing",
  authentication: "Autenticación",
  service: "Servicio (respuestas)",
};

export const estadosMeta = ["borrador", "enviada", "aprobada", "rechazada", "pausada", "deshabilitada"] as const;
export type EstadoMeta = (typeof estadosMeta)[number];
export const textoEstadoMeta: Record<EstadoMeta, string> = {
  borrador: "Borrador",
  enviada: "Enviada a Meta",
  aprobada: "Aprobada por Meta",
  rechazada: "Rechazada por Meta",
  pausada: "Pausada por Meta",
  deshabilitada: "Deshabilitada por Meta",
};

export const estadosEnvio = [
  "pendiente",
  "enviando",
  "conciliar",
  "aceptado",
  "enviado",
  "entregado",
  "leido",
  "fallido",
  "omitido",
  "cancelado",
] as const;
export type EstadoEnvio = (typeof estadosEnvio)[number];
export const textoEstadoEnvio: Record<EstadoEnvio, string> = {
  pendiente: "Pendiente",
  enviando: "Enviando",
  conciliar: "Por conciliar",
  aceptado: "Aceptado",
  enviado: "Enviado",
  entregado: "Entregado",
  leido: "Leído",
  fallido: "Fallido",
  omitido: "Omitido",
  cancelado: "Cancelado",
};

// Motivos de omisión o fallo, para el historial y la simulación.
export const textoMotivo: Record<string, string> = {
  exclusion: "Excluida por la regla",
  sin_contacto: "Sin número confirmado",
  sin_consentimiento: "Sin autorización para este tipo de mensaje",
  deuda_compensada: "Deuda compensada con saldo a favor",
  deuda_saldada: "Deuda pagada antes del envío",
  reclamo_en_pausa: "Cargo con un comprobante en revisión",
  fuera_de_horario: "Sin horario permitido antes de que caduque",
  caducado: "Caducó antes de enviarse",
  regla_inactiva: "Regla archivada",
  regla_archivada: "Regla archivada",
  contacto_no_vigente: "Número dado de baja o vínculo vencido",
  plantilla_no_aprobada: "Plantilla no aprobada por Meta",
  evento_cancelado: "Evento cancelado",
  evento_cambiado: "Evento cambiado de horario",
  evento_restaurado: "Evento restaurado",
  evento_pasado: "Evento ya ocurrido",
  pedido_no_listo: "Pedido entregado o cancelado",
  pago_cambiado: "El pago cambió de estado",
  tarifa_desconocida: "Sin tarifa vigente",
  presupuesto_insuficiente: "Presupuesto insuficiente",
  modo_distinto: "Planificado en otro modo",
  baja: "Número dado de baja",
  duplicado: "Ya estaba en la cola",
  sin_respuesta: "Sin respuesta del canal",
  sin_confirmacion: "Sin confirmación tras conciliar",
  reintentos_agotados: "Reintentos agotados",
  error_permanente: "Error permanente del canal",
  destinatario_no_autorizado: "Destinatario fuera de la lista de prueba",
  pruebas_no_habilitadas: "Envío de prueba no habilitado",
};

export function textoDeMotivo(motivo: string | null): string {
  if (!motivo) return "";
  return textoMotivo[motivo] ?? motivo.replaceAll("_", " ");
}

// Mensajes del bot y del canal (texto libre solo dentro de la ventana de atención).
export type Boton = { id: string; titulo: string };
export type Fila = { id: string; titulo: string; descripcion?: string };
export type Mensaje =
  | { tipo: "texto"; texto: string }
  | { tipo: "botones"; texto: string; botones: Boton[] }
  | { tipo: "lista"; texto: string; boton: string; filas: Fila[] };
