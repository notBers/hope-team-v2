import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Finanzas = {
  por_cobrar_centavos: number; vencido_centavos: number; vencidos: number; por_revisar: number; por_revisar_centavos: number; cobrado_mes_centavos: number;
  a_favor_centavos: number; saldo_cuentas_centavos: number;
  meses: { mes: string; emitido: number; cobrado: number; gastado: number }[];
  comprobantes: { id: string; familia: string; importe_centavos: number; registrado_en: string }[];
};
export type TableroEquipo = Finanzas & {
  alumnos_activos: number; alumnos_suspendidos: number; altas_mes: number; sin_plan: number; documentos_pendientes: number; solicitudes: number;
  categorias: { nombre: string; alumnos: number }[];
};
export type EstadoVoucher = "solicitado" | "en_revision" | "cotizado" | "aprobado" | "en_proceso" | "listo";
export type TableroComercial = Finanzas & {
  vouchers: Partial<Record<EstadoVoucher, number>>; atrasados: number; sin_mecanico: number; carga: { mecanico: string; abiertos: number }[];
  proximas_entregas: { id: string; numero: number; titulo: string; estado: EstadoVoucher; cliente: string; mecanico: string | null; prometido_para: string | null; bicicleta: { marca: string; modelo: string } | null }[];
  pedidos_por_entregar: number; solicitudes: number; inventario_bajo: { producto_id: string; producto: string; variante: string; disponible: number }[];
  mas_vendidos: { producto: string; unidades: number }[];
};

export async function leerTablero<T>(supabase: SupabaseClient, funcion: "tablero_equipo" | "tablero_comercial"): Promise<T> {
  const { data, error } = await supabase.rpc(funcion);
  if (error) throw new Error(`No se pudo leer el resumen: ${error.message}`);
  return data as T;
}

export const etapas: [EstadoVoucher, string][] = [
  ["solicitado", "Sin abrir"], ["en_revision", "En revisión"], ["cotizado", "Cotizado"], ["aprobado", "Aprobado"], ["en_proceso", "En proceso"], ["listo", "Listo"],
];

const mesCorto = new Intl.DateTimeFormat("es-MX", { month: "short", timeZone: "UTC" });
export const nombreMes = (iso: string) => mesCorto.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)).replace(".", "");
const dia = new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const diaCorto = (iso: string) => dia.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)).replaceAll(".", "");
const fechaMx = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" });
export const hoyMexico = () => fechaMx.format(new Date());
export const sumarDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const hora = new Intl.DateTimeFormat("es-MX", { hour: "numeric", minute: "2-digit", hour12: false, timeZone: "America/Mexico_City" });
export const horaMx = (iso: string) => hora.format(new Date(iso));
export const diaDe = (iso: string) => fechaMx.format(new Date(iso));
