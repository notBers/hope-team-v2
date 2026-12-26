// Formas del JSON que devuelven `vouchers_visibles` y `voucher_detalle`.

export type Estado = "solicitado" | "en_revision" | "cotizado" | "aprobado" | "en_proceso" | "listo" | "entregado" | "cancelado";
export type Rol = "admin" | "mecanico" | "familia";
export type TipoLinea = "mano_obra" | "refaccion";
export type Momento = "solicitud" | "recepcion" | "diagnostico" | "trabajo" | "entrega";

export type Bicicleta = {
  id: string;
  marca: string;
  modelo: string;
  tipo: string;
  anio: number | null;
  talla: string | null;
  rodada: string | null;
  color: string | null;
  serie: string | null;
  notas: string | null;
};

export type Dinero = {
  cargo_id: string | null;
  total_centavos: number | null;
  pagado_centavos: number;
  pendiente_centavos: number;
  vence_el: string | null;
  en_revision: boolean;
};

export type Resumen = {
  id: string;
  numero: number;
  tipo: string;
  titulo: string;
  estado: Estado;
  version: number;
  creado_en: string;
  actualizado_en: string;
  fecha_deseada: string | null;
  prometido_para: string | null;
  entregado_en: string | null;
  familia_id: string;
  cliente: string;
  alumno: string | null;
  mecanico_id: string | null;
  mecanico: string | null;
  bicicleta: Bicicleta | null;
  foto_id: string | null;
  por_aprobar: boolean;
};

// Las filas traen el dinero aplanado; al mecánico no le llega.
export type Fila = Resumen & Partial<Dinero>;

export type Linea = {
  id: string;
  tipo: TipoLinea;
  descripcion: string;
  variante_id: string | null;
  cantidad: number;
  precio_centavos: number;
  subtotal_centavos: number;
};

export type EstadoPresupuesto = "borrador" | "enviado" | "aprobado" | "rechazado" | "sustituido";

export type Presupuesto = {
  id: string;
  numero: number;
  estado: EstadoPresupuesto;
  diagnostico: string;
  nota: string | null;
  total_centavos: number;
  creado_en: string;
  enviado_en: string | null;
  respondido_en: string | null;
  motivo_respuesta: string | null;
  lineas: Linea[];
};

export type Evento = {
  id: number;
  tipo: "estado" | "avance" | "nota_interna" | "presupuesto" | "asignacion";
  estado_de: Estado | null;
  estado_a: Estado | null;
  mensaje: string | null;
  visible_cliente: boolean;
  autor: string;
  rol: "mecanico" | "taller" | "cliente";
  creado_en: string;
};

export type Foto = { id: string; momento: Momento; ancho: number; alto: number; creado_en: string };

export type Detalle = Resumen & {
  acceso: Rol;
  descripcion: string;
  motivo_cancelacion: string | null;
  entregado_a: string | null;
  puede_cotizar: boolean;
  dinero: Dinero | null;
  presupuestos: Presupuesto[];
  eventos: Evento[];
  fotos: Foto[];
};

export type Lista = { total: number; por_estado: Partial<Record<Estado, number>>; filas: Fila[] };
export type Refaccion = { variante_id: string; nombre: string; sku: string | null; precio_centavos: number; disponible: number };
export type Mecanico = { id: string; nombre: string; user_id: string | null; puede_cotizar: boolean; archivado_en: string | null };
