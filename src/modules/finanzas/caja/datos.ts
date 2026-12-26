import type { SupabaseClient } from "@supabase/supabase-js";
import { saldosCuentas } from "../totales";
import type { Medio } from "../cobros/validacion";
import type { OrigenCargo } from "../cobros/saldos";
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
  area_id?: string;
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
  // Sin alumno, la base pone el nombre del origen en «alumno».
  origen: OrigenCargo;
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
  devoluciones: number;
  notas_credito: number;
};

export type ReporteDevolucion = { id: string; fecha: string; familia: string; recibo_numero: number | null; motivo: string; importe_centavos: number };
export type ReporteNotaCredito = ReporteDevolucion;

export type ReporteFinanciero = {
  areas: { id: string; nombre: string }[];
  devoluciones: ReporteDevolucion[];
  notas_credito: ReporteNotaCredito[];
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

// El reporte de la base trae los totales de devoluciones y notas de crédito;
// el detalle se lee aparte con las mismas condiciones de corte.
export async function obtenerReporte(supabase: SupabaseClient, corte: string, areaId: string): Promise<ReporteFinanciero> {
  const [reporte, devoluciones, notas] = await Promise.all([
    supabase.rpc("admin_reporte_financiero", { p_corte: corte, p_area: areaId }),
    todas<DevolucionFila>((desde, hasta) =>
      supabase
        .from("devoluciones")
        .select("id, fecha, motivo, importe_centavos, pago:pagos!inner(estado, fecha_pago, recibo_numero, familia:familias!pagos_familia_id_fkey(nombre))")
        .eq("area_id", areaId)
        .is("anulada_en", null)
        .lte("fecha", corte)
        .eq("pago.estado", "validado")
        .lte("pago.fecha_pago", corte)
        .order("fecha")
        .order("id")
        .range(desde, hasta),
    ),
    todas<NotaFila>((desde, hasta) =>
      supabase
        .from("pagos")
        .select("id, fecha_pago, referencia, importe_centavos, recibo_numero, familia:familias!pagos_familia_id_fkey(nombre)")
        .eq("area_id", areaId)
        .eq("medio", "nota_credito")
        .eq("estado", "validado")
        .lte("fecha_pago", corte)
        .order("fecha_pago")
        .order("id")
        .range(desde, hasta),
    ),
  ]);
  if (reporte.error) fallo("el reporte", reporte.error);
  return {
    ...(reporte.data as Omit<ReporteFinanciero, "devoluciones" | "notas_credito">),
    devoluciones: devoluciones.map((d) => ({
      id: d.id,
      fecha: d.fecha,
      motivo: d.motivo,
      importe_centavos: d.importe_centavos,
      recibo_numero: d.pago.recibo_numero,
      familia: d.pago.familia?.nombre ?? "",
    })),
    notas_credito: notas.map((n) => ({
      id: n.id,
      fecha: n.fecha_pago,
      motivo: n.referencia ?? "",
      importe_centavos: n.importe_centavos,
      recibo_numero: n.recibo_numero,
      familia: n.familia?.nombre ?? "",
    })),
  };
}

type DevolucionFila = {
  id: string;
  fecha: string;
  motivo: string;
  importe_centavos: number;
  pago: { recibo_numero: number | null; familia: { nombre: string } | null };
};
type NotaFila = { id: string; fecha_pago: string; referencia: string | null; importe_centavos: number; recibo_numero: number | null; familia: { nombre: string } | null };

// La API corta en 1,000 filas: se lee por tramos.
async function todas<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const filas: T[] = [];
  for (;;) {
    const { data, error } = await consulta(filas.length, filas.length + 499);
    if (error) fallo("el detalle del reporte", error);
    const tramo = data as T[];
    filas.push(...tramo);
    if (tramo.length < 500) return filas;
  }
}

// El saldo se agrega en la base: sumar los movimientos embebidos se cortaba
// en 1.000 filas por cuenta (T020).
export async function listarCuentas(supabase: SupabaseClient, areaId: string): Promise<CuentaFinanciera[]> {
  const [{ data, error }, saldos] = await Promise.all([
    supabase
      .from("cuentas_financieras")
      .select("id, nombre, tipo, archivado_en")
      .eq("area_id", areaId)
      .order("tipo")
      .order("nombre")
      .overrideTypes<Omit<CuentaFinanciera, "saldo">[], { merge: false }>(),
    saldosCuentas(supabase, undefined, areaId),
  ]);
  if (error) fallo("las cuentas", error);
  return data.map((c) => ({ ...c, saldo: saldos.get(c.id)?.saldo ?? 0 }));
}

const columnasMovimiento =
  "id, area_id, cuenta_id, tipo, fecha, concepto, referencia, importe_centavos, pago_id, revierte_id, reemplaza_id, motivo, registrado_en, cuenta:cuentas_financieras(nombre)";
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
  areaId: string,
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
    p_area: areaId,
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
  areaId: string,
): Promise<{ filas: PagoPorRegistrar[]; total: number; importe: number }> {
  const { data, error } = await supabase.rpc("admin_pagos_por_registrar", { p_limite: tamano, p_desplazamiento: (pagina - 1) * tamano, p_area: areaId });
  if (error) fallo("los pagos por registrar", error);
  const r = data as { total: number; importe_centavos: number; filas: PagoPorRegistrar[] };
  return { filas: r.filas, total: r.total, importe: r.importe_centavos };
}

// Áreas que entran en el reporte: la pedida, o todas las de la cuenta si pide el
// consolidado. Nulo si pide un área que no puede consultar.
export function areasDelReporte<T extends { id: string }>(areas: T[], activa: T, pedida: string | undefined): T[] | null {
  if (!pedida) return [activa];
  if (pedida === "consolidado") return areas.length > 1 ? areas : [activa];
  const area = areas.find((a) => a.id === pedida);
  return area ? [area] : null;
}

// Suma de las áreas consultables, calculada en la base.
export async function totalesConsolidados(supabase: SupabaseClient, corte: string): Promise<ReporteTotales> {
  const { data, error } = await supabase.rpc("admin_reporte_financiero", { p_corte: corte, p_area: null });
  if (error) fallo("el consolidado", error);
  return (data as ReporteFinanciero).totales;
}
