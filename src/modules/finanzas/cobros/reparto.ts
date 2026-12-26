import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";
import { formatMxn } from "../../../shared/format-mxn";
import { leerCentavos } from "../planes/validacion";
import type { ModoPropuesta } from "./propuestas";
import { describirPeriodo, textoOrigenCargo, type OrigenCargo } from "./saldos";

// Reparto de un pago entre cargos (T027, PR B). Sin dependencias de servidor:
// lo usan los formularios para mostrar cuánto falta o sobra y el servidor para
// leer lo enviado. Importes en centavos enteros. La base vuelve a comprobarlo
// todo; esta capa solo da mensajes claros antes de llamarla.

// Lo que la base devuelve de cada cargo pagable.
export type Destino = {
  cargo_id: string;
  origen: OrigenCargo;
  voucher_id?: string | null;
  concepto: string;
  alumno_id: string | null;
  alumno: string | null;
  pedido_id: string | null;
  pedido_numero?: number | null;
  reserva_vence_en?: string | null;
  periodo_desde: string;
  periodo_hasta: string;
  vence_el: string;
  importe_centavos: number;
  pendiente_centavos: number;
  // Solo en la vista de la familia: lo que sus propios comprobantes en revisión
  // ya proponen para este cargo.
  en_revision_propio_centavos?: number;
  // Solo en la vista de la administración.
  aplicado_centavos?: number;
  en_revision_otros_centavos?: number;
  estado?: "vigente" | "pagado" | "anulado" | "sin_vinculo" | "reserva_vencida";
  propuesto_centavos?: number | null;
  pendiente_al_enviar_centavos?: number | null;
};

export type Cuadre = { asignado: number; sobra: number; falta: number };

// Cuánto se repartió de un total, sin decidir nada por quien reparte.
export function cuadrar(total: number, importes: number[], credito = 0): Cuadre {
  const asignado = importes.reduce((s, i) => s + i, 0) + credito;
  return { asignado, sobra: Math.max(total - asignado, 0), falta: Math.max(asignado - total, 0) };
}

// Texto de un importe escrito por la persona, o null si no se entiende.
export function centavosDeTexto(texto: string): number | null {
  if (texto.trim() === "") return null;
  const leido = leerCentavos(texto, { permitirCero: true });
  return "error" in leido ? null : leido.datos;
}

// Importe como texto editable en un campo: 4000 → «40.00». Para mostrar, formatMxn.
export function textoImporte(centavos: number): string {
  return `${Math.floor(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}

// Quién o qué paga cada línea, para etiquetas y listas.
// El plan solo no distingue dos meses pendientes: la academia lleva el período.
export function conceptoDestino(d: Pick<Destino, "origen" | "concepto" | "periodo_desde" | "periodo_hasta">): string {
  return d.origen === "academia" ? `${d.concepto} · ${describirPeriodo(d.periodo_desde, d.periodo_hasta)}` : d.concepto;
}

export function nombreDestino(d: Pick<Destino, "origen" | "concepto" | "alumno" | "periodo_desde" | "periodo_hasta">): string {
  const concepto = conceptoDestino(d);
  return d.origen === "academia" && d.alumno ? `${d.alumno} · ${concepto}` : concepto;
}

// Agrupa los cargos por alumno; los de tienda, taller, servicios y manuales van
// al final por origen, en el orden recibido.
export function agruparDestinos<T extends Pick<Destino, "origen" | "alumno_id" | "alumno">>(destinos: T[]): { clave: string; titulo: string; destinos: T[] }[] {
  const grupos = new Map<string, { clave: string; titulo: string; porOrigen: boolean; destinos: T[] }>();
  for (const d of destinos) {
    const porOrigen = d.origen !== "academia";
    const clave = porOrigen ? d.origen : (d.alumno_id ?? "sin-alumno");
    const titulo = porOrigen ? textoOrigenCargo[d.origen] : (d.alumno ?? "Otros cargos");
    if (!grupos.has(clave)) grupos.set(clave, { clave, titulo, porOrigen, destinos: [] });
    grupos.get(clave)!.destinos.push(d);
  }
  const lista = [...grupos.values()];
  return [...lista.filter((g) => !g.porOrigen), ...lista.filter((g) => g.porOrigen)].map(({ clave, titulo, destinos }) => ({ clave, titulo, destinos }));
}

// Frase final del envío de la familia: lo que pide y lo que quedará.
export function resumenEnvio(p: { total: number; modo: ModoPropuesta; aplicar: number; credito: number; deudaRestante: number }): string {
  const t = `Transferiste ${formatMxn(p.total)}.`;
  if (p.modo === "anticipo") return `${t} Pides guardarlo todo como saldo a favor. Tus cargos de hoy siguen pendientes.`;
  if (p.modo === "ayuda") return `${t} La administración te ayudará a repartirlo: el resultado está por definir.`;
  const guardar = p.credito > 0 ? ` y guardar ${formatMxn(p.credito)} a favor` : "";
  const queda = p.deudaRestante > 0 ? ` Si se aprueba, te quedarán ${formatMxn(p.deudaRestante)} por pagar.` : " Si se aprueba, no te quedará nada por pagar.";
  return `${t} Pides pagar ${formatMxn(p.aplicar)}${guardar}.${queda}`;
}

// Una acción de servidor cuya respuesta se pierde rechaza con TypeError. Sin
// esto, el error llega a la página de error y la persona no sabe si se guardó.
// Reenviar con la misma clave es seguro: la base no registra dos veces.
// Cualquier otro error, incluidas las redirecciones de Next, sigue su curso.
export function conReintento<E extends object>(accion: (previo: E, form: FormData) => Promise<E>, sinRespuesta: E) {
  return async (previo: E, form: FormData): Promise<E> => {
    try {
      return await accion(previo, form);
    } catch (error) {
      if (error instanceof TypeError) return { ...sinRespuesta, vez: Date.now() };
      throw error;
    }
  };
}

// Nombre de una línea del resultado de un pago. Un cargo que la familia ya no
// ve llega sin datos y se nombra de forma genérica.
export function nombreLineaResultado(l: {
  concepto: string | null;
  origen?: OrigenCargo | null;
  alumno?: string | null;
  periodo_desde?: string | null;
  periodo_hasta?: string | null;
}): string {
  if (!l.concepto) return "Cargo";
  if ((l.origen && l.origen !== "academia") || !l.periodo_desde || !l.periodo_hasta) return l.concepto;
  const concepto = conceptoDestino({ origen: "academia", concepto: l.concepto, periodo_desde: l.periodo_desde, periodo_hasta: l.periodo_hasta });
  return l.alumno ? `${l.alumno} · ${concepto}` : concepto;
}

// ─── Lectura en el servidor ─────────────────────────────────────────────────

export type LineaEnviada = { cargo_id: string; importe_centavos: number; pendiente_centavos?: number; en_revision_otros_centavos?: number };

// Las líneas viajan en un campo oculto con JSON. Se descarta cualquier forma
// inesperada antes de llamar a la base, que valida otra vez.
export function leerLineas(valor: FormDataEntryValue | null, { conVista }: { conVista: boolean }): Resultado<LineaEnviada[]> {
  let crudo: unknown;
  try {
    crudo = JSON.parse(String(valor ?? "[]"));
  } catch {
    return { error: "La distribución no es válida. Recarga la página." };
  }
  if (!Array.isArray(crudo) || crudo.length > 100) return { error: "La distribución no es válida. Recarga la página." };
  const vistos = new Set<string>();
  const lineas: LineaEnviada[] = [];
  const entero = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n);
  for (const l of crudo) {
    if (typeof l !== "object" || l === null) return { error: "La distribución no es válida. Recarga la página." };
    const { cargo_id, importe_centavos, pendiente_centavos, en_revision_otros_centavos } = l as Record<string, unknown>;
    if (!esUuid(cargo_id) || !entero(importe_centavos) || vistos.has(cargo_id)) return { error: "La distribución no es válida. Recarga la página." };
    if ((importe_centavos as number) < 1) return { error: "Cada importe debe ser mayor que cero. Quita los cargos que no pagas." };
    vistos.add(cargo_id);
    const linea: LineaEnviada = { cargo_id, importe_centavos: importe_centavos as number };
    if (conVista) {
      if (!entero(pendiente_centavos) || !entero(en_revision_otros_centavos)) return { error: "Falta el saldo revisado de cada cargo. Recarga la página." };
      linea.pendiente_centavos = pendiente_centavos as number;
      linea.en_revision_otros_centavos = en_revision_otros_centavos as number;
    }
    lineas.push(linea);
  }
  return { datos: lineas };
}

export function leerModo(valor: FormDataEntryValue | null): Resultado<ModoPropuesta> {
  return valor === "cargos" || valor === "anticipo" || valor === "ayuda"
    ? { datos: valor }
    : { error: "Elige qué pagas, si lo dejas como saldo a favor o si necesitas ayuda.", campo: "modo" };
}

// Un texto opcional de hasta 300 caracteres; vacío es null.
export function textoOpcional(valor: FormDataEntryValue | null, que: string): Resultado<string | null> {
  const t = limpiarTexto(valor);
  if (t === "") return { datos: null };
  if (t.length > 300) return { error: `Usa como máximo 300 caracteres en ${que}.` };
  return { datos: t };
}
