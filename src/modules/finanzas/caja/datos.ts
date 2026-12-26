import type { SupabaseClient } from "@supabase/supabase-js";
import { saldosCuentas } from "../totales";
import type { Medio } from "../cobros/validacion";
import type { TipoCuenta, TipoMovimiento } from "./validacion";

// Lecturas de caja y banco con la sesión de quien consulta. RLS solo devuelve
// filas a la administración; el reporte lo arma la base en una sola consulta y
// rechaza cualquier otra cuenta.

export type CuentaFinanciera = { id: string; nombre: string; tipo: TipoCuenta; archivado_en: string | null; saldo: number };

export type EstadoMovimiento = "vigente" | "revertido" | "reversion" | "reemplazo";

export type MovimientoFinanciero = {
  id: string;
  cuenta_id: string;
  cuenta: string;
  tipo: TipoMovimiento;
  fecha: string;
  concepto: string;
  referencia: string | null;
  importe_centavos: number;
  pago_id: string | null;
  revierte_id: string | null;
  reemplaza_id: string | null;
  motivo: string | null;
  registrado_en: string;
};

export type ReporteCuenta = {
  id: string;
  nombre: string;
  tipo: TipoCuenta;
  archivada: boolean;
  ingresos_pagos: number;
  otros_ingresos: number;
  gastos: number;
  saldo: number;
  movimientos: number;
};

export type ReporteMovimiento = {
  id: string;
  cuenta_id: string;
  cuenta: string;
  tipo: TipoMovimiento;
  fecha: string;
  concepto: string;
  referencia: string | null;
  importe_centavos: number;
  pago_id: string | null;
  recibo_numero: number | null;
  familia: string | null;
  estado: EstadoMovimiento;
  motivo: string | null;
  revierte_id: string | null;
  reemplaza_id: string | null;
  registrado_en: string;
  registrado_por: string | null;
};

export type ReporteCargo = {
  id: string;
  // Academia o pedido de tienda (T023); en la tienda el alumno es «Tienda».
  origen: "academia" | "tienda";
  alumno: string;
  familias: string | null;
  plan: string;
  periodo_desde: string;
  periodo_hasta: string;
  vence_el: string;
  importe_centavos: number;
  aplicado: number;
  pendiente: number;
};

export type ReporteFamilia = { id: string; nombre: string; pagado: number; aplicado: number; a_favor: number; pendiente_alumnos: number };

export type ReportePagoPendiente = {
  id: string;
  familia: string;
  recibo_numero: number;
  medio: Medio;
  fecha_pago: string;
  importe_centavos: number;
};

export type ReportePagoAnulado = ReportePagoPendiente & { anulado_en: string; motivo: string; anulado_por: string | null };

export type ReporteTotales = {
  saldo_cuentas: number;
  ingresos_pagos: number;
  otros_ingresos: number;
  gastos: number;
  cargos: number;
  cargos_aplicado: number;
  cargos_pendiente: number;
  pagos_validados: number;
  pagos_validados_cantidad: number;
  pagos_aplicado: number;
  saldo_a_favor: number;
  pagos_en_caja: number;
  pagos_en_caja_cantidad: number;
  pagos_sin_registrar: number;
  pagos_sin_registrar_cantidad: number;
  pagos_descuadrados: number;
  pagos_anulados: number;
  pagos_anulados_cantidad: number;
};

export type ReporteFinanciero = {
  corte: string;
  generado_en: string;
  cuentas: ReporteCuenta[];
  movimientos: ReporteMovimiento[];
  cargos: ReporteCargo[];
  familias: ReporteFamilia[];
  pagos_sin_registrar: ReportePagoPendiente[];
  pagos_anulados: ReportePagoAnulado[];
  totales: ReporteTotales;
};

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function obtenerReporte(supabase: SupabaseClient, corte: string): Promise<ReporteFinanciero> {
  const { data, error } = await supabase.rpc("admin_reporte_financiero", { p_corte: corte });
  if (error) fallo("el reporte", error);
  return data as ReporteFinanciero;
}

// El saldo se agrega en la base: sumar los movimientos embebidos se cortaba
// en 1.000 filas por cuenta (T020).
export async function listarCuentas(supabase: SupabaseClient): Promise<CuentaFinanciera[]> {
  const [{ data, error }, saldos] = await Promise.all([
    supabase
      .from("cuentas_financieras")
      .select("id, nombre, tipo, archivado_en")
      .order("tipo")
      .order("nombre")
      .overrideTypes<Omit<CuentaFinanciera, "saldo">[], { merge: false }>(),
    saldosCuentas(supabase),
  ]);
  if (error) fallo("las cuentas", error);
  return data.map((c) => ({ ...c, saldo: saldos.get(c.id)?.saldo ?? 0 }));
}

const columnasMovimiento =
  "id, cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id, revierte_id, reemplaza_id, motivo, registrado_en, cuenta:cuentas_financieras(nombre)";
type MovimientoFila = Omit<MovimientoFinanciero, "cuenta"> & { cuenta: { nombre: string } | null };

function aMovimiento({ cuenta, ...m }: MovimientoFila): MovimientoFinanciero {
  return { ...m, cuenta: cuenta?.nombre ?? "" };
}

// Movimiento con los enlazados: el original, su reversión y su reemplazo, y
// la reversión o el reemplazo del propio movimiento.
export async function obtenerMovimiento(
  supabase: SupabaseClient,
  id: string,
): Promise<{ movimiento: MovimientoFinanciero; relacionados: MovimientoFinanciero[] } | null> {
  const { data, error } = await supabase
    .from("movimientos_financieros")
    .select(columnasMovimiento)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<MovimientoFila, { merge: false }>();
  if (error) fallo("el movimiento", error);
  if (!data) return null;
  const movimiento = aMovimiento(data);
  const raiz = movimiento.revierte_id ?? movimiento.reemplaza_id ?? movimiento.id;
  const { data: otros, error: errorOtros } = await supabase
    .from("movimientos_financieros")
    .select(columnasMovimiento)
    .or(`id.eq.${raiz},revierte_id.eq.${raiz},reemplaza_id.eq.${raiz},revierte_id.eq.${id},reemplaza_id.eq.${id}`)
    .order("registrado_en")
    .overrideTypes<MovimientoFila[], { merge: false }>();
  if (errorOtros) fallo("los movimientos enlazados", errorOtros);
  return { movimiento, relacionados: otros.map(aMovimiento) };
}

// Movimiento vigente de un pago en caja o banco, si lo tiene.
// Movimiento vigente del pago. Con incluirRevertidos, el último ingreso
// original aunque esté revertido (pago anulado).
export async function movimientoDePago(
  supabase: SupabaseClient,
  pagoId: string,
  opciones: { incluirRevertidos?: boolean } = {},
): Promise<MovimientoFinanciero | null> {
  const { data, error } = await supabase
    .from("movimientos_financieros")
    .select(columnasMovimiento)
    .eq("pago_id", pagoId)
    .order("registrado_en")
    .overrideTypes<MovimientoFila[], { merge: false }>();
  if (error) fallo("el movimiento del pago", error);
  const revertidos = new Set(data.map((m) => m.revierte_id).filter(Boolean));
  const vigente = data.find((m) => m.revierte_id === null && !revertidos.has(m.id));
  if (vigente) return aMovimiento(vigente);
  const ultimo = opciones.incluirRevertidos ? data.filter((m) => m.revierte_id === null).at(-1) : undefined;
  return ultimo ? aMovimiento(ultimo) : null;
}

export function estadoMovimiento(m: Pick<MovimientoFinanciero, "id" | "revierte_id" | "reemplaza_id">, revertidos: Set<string>): EstadoMovimiento {
  if (m.revierte_id !== null) return "reversion";
  if (revertidos.has(m.id)) return "revertido";
  if (m.reemplaza_id !== null) return "reemplazo";
  return "vigente";
}

export const textoEstadoMovimiento: Record<EstadoMovimiento, string> = {
  vigente: "Vigente",
  revertido: "Revertido",
  reversion: "Reversión",
  reemplazo: "Reemplazo",
};

export const textoTipoCuenta: Record<TipoCuenta, string> = { caja: "Caja", banco: "Banco" };
export const textoTipoMovimiento: Record<TipoMovimiento, string> = { ingreso: "Ingreso", gasto: "Gasto" };

// ─── Historiales de caja y banco (T022) ───────────────────────────────────

export type FilaMovimiento = MovimientoFinanciero & { estado: EstadoMovimiento; recibo_numero: number | null; familia: string | null };
export type HistorialMovimientos = { filas: FilaMovimiento[]; total: number; entradas: number; salidas: number; neto: number };

export async function historialMovimientos(
  supabase: SupabaseClient,
  filtro: { cuenta: string | null; tipo: TipoMovimiento | null; estado: EstadoMovimiento | null; q: string; desde: string | null; hasta: string | null },
  pagina: number,
  tamano: number,
): Promise<HistorialMovimientos> {
  const { data, error } = await supabase.rpc("admin_historial_movimientos", {
    p_cuenta: filtro.cuenta,
    p_tipo: filtro.tipo,
    p_estado: filtro.estado,
    p_texto: filtro.q || null,
    p_desde: filtro.desde,
    p_hasta: filtro.hasta,
    p_limite: tamano,
    p_desplazamiento: (pagina - 1) * tamano,
  });
  if (error) fallo("los movimientos", error);
  const r = data as { total: number; entradas_centavos: number; salidas_centavos: number; neto_centavos: number; filas: FilaMovimiento[] };
  return { filas: r.filas, total: r.total, entradas: r.entradas_centavos, salidas: r.salidas_centavos, neto: r.neto_centavos };
}

export type PagoPorRegistrar = {
  id: string;
  familia_id: string;
  familia: string;
  recibo_numero: number;
  medio: Medio;
  fecha_pago: string;
  importe_centavos: number;
  // T027: si quien validó dejó el ingreso para después, por qué y quién.
  motivo_pendiente?: string | null;
  responsable?: string | null;
  pendiente_desde?: string | null;
};

export async function pagosPorRegistrar(
  supabase: SupabaseClient,
  pagina: number,
  tamano: number,
): Promise<{ filas: PagoPorRegistrar[]; total: number; importe: number }> {
  const { data, error } = await supabase.rpc("admin_pagos_por_registrar", { p_limite: tamano, p_desplazamiento: (pagina - 1) * tamano });
  if (error) fallo("los pagos por registrar", error);
  const r = data as { total: number; importe_centavos: number; filas: PagoPorRegistrar[] };
  return { filas: r.filas, total: r.total, importe: r.importe_centavos };
}
