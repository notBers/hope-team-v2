import ExcelJS from "exceljs";
import { numeroRecibo, textoMedio } from "../cobros/saldos";
import { textoEstadoMovimiento, textoTipoCuenta, textoTipoMovimiento, type ReporteFinanciero } from "./datos";

// Libro de Excel del reporte financiero al corte. Plantilla sencilla mientras
// el club no entregue su formato. Los importes llegan en centavos enteros y se
// escriben en dólares con dos decimales; cada total es una fórmula SUM con su
// resultado ya calculado. Antes de escribir se comprueba que las filas sumen lo
// mismo que los totales de la base: un libro descuadrado no se entrega.

const rojo = "FFB5121B";
const carbon = "FF151719";
const gris = "FF555B63";
const formatoUsd = "#,##0.00;-#,##0.00";
const formatoFecha = "dd/mm/yyyy";

type Columna = { titulo: string; ancho: number; usd?: boolean; fecha?: boolean };

function usd(centavos: number): number {
  return centavos / 100;
}

// AAAA-MM-DD como fecha de Excel (sin hora ni zona).
function dia(texto: string): Date {
  return new Date(`${texto}T00:00:00Z`);
}

function sumar<T>(filas: T[], valor: (fila: T) => number): number {
  return filas.reduce((total, fila) => total + valor(fila), 0);
}

export class ReporteDescuadrado extends Error {}

function exigir(condicion: boolean, mensaje: string) {
  if (!condicion) throw new ReporteDescuadrado(`El reporte no cuadra: ${mensaje}.`);
}

// Comprueba las identidades del reporte con los importes en centavos.
export function comprobarReporte(r: ReporteFinanciero) {
  const t = r.totales;
  exigir(sumar(r.cuentas, (c) => c.saldo) === t.saldo_cuentas, "saldo de las cuentas");
  exigir(sumar(r.cuentas, (c) => c.ingresos_pagos + c.otros_ingresos - c.gastos) === t.saldo_cuentas, "ingresos menos gastos");
  exigir(sumar(r.movimientos, (m) => m.importe_centavos) === t.saldo_cuentas, "movimientos y saldo");
  exigir(sumar(r.cargos, (c) => c.importe_centavos) === t.cargos, "total de cargos");
  exigir(sumar(r.cargos, (c) => c.aplicado) === t.cargos_aplicado, "aplicado a cargos");
  exigir(t.cargos === t.cargos_aplicado + t.cargos_pendiente, "cargos, aplicado y pendiente");
  exigir(sumar(r.familias, (f) => f.pagado) === t.pagos_validados, "pagos por familia");
  exigir(sumar(r.familias, (f) => f.a_favor) === t.saldo_a_favor, "saldo a favor por familia");
  exigir(t.pagos_validados === t.pagos_aplicado + t.saldo_a_favor, "pagos, aplicado y saldo a favor");
  exigir(t.cargos_aplicado === t.pagos_aplicado, "aplicado visto desde cargos y desde pagos");
  exigir(t.pagos_validados === t.pagos_en_caja + t.pagos_sin_registrar && t.pagos_descuadrados === 0, "pagos en caja o banco");
  exigir(sumar(r.pagos_sin_registrar, (p) => p.importe_centavos) === t.pagos_sin_registrar, "pagos sin registrar");
  exigir(sumar(r.pagos_anulados, (p) => p.importe_centavos) === t.pagos_anulados, "pagos anulados");
}

function hoja(libro: ExcelJS.Workbook, nombre: string, columnas: Columna[]) {
  const ws = libro.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = columnas.map((c) => ({ header: c.titulo, width: c.ancho }));
  const cabecera = ws.getRow(1);
  cabecera.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cabecera.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rojo } };
  cabecera.alignment = { vertical: "middle" };
  columnas.forEach((c, i) => {
    const columna = ws.getColumn(i + 1);
    if (c.usd) columna.numFmt = formatoUsd;
    if (c.fecha) columna.numFmt = formatoFecha;
  });
  return ws;
}

// Fila de totales: SUM de cada columna en dólares, con el resultado en centavos
// ya comprobado.
function filaTotal(ws: ExcelJS.Worksheet, etiquetaColumna: number, totales: Record<number, number>, filas: number) {
  const fila = ws.addRow([]);
  fila.getCell(etiquetaColumna).value = "Total";
  for (const [columna, centavos] of Object.entries(totales)) {
    const letra = ws.getColumn(Number(columna)).letter;
    fila.getCell(Number(columna)).value =
      filas > 0 ? { formula: `SUM(${letra}2:${letra}${filas + 1})`, result: usd(centavos) } : usd(centavos);
  }
  fila.font = { bold: true, color: { argb: carbon } };
  fila.border = { top: { style: "thin", color: { argb: gris } } };
}

export async function construirLibro(r: ReporteFinanciero): Promise<Buffer> {
  comprobarReporte(r);
  const t = r.totales;
  const libro = new ExcelJS.Workbook();
  libro.creator = "Hope Team";
  libro.created = new Date(r.generado_en);

  // ─── Resumen ─────────────────────────────────────────────────────────────
  const resumen = libro.addWorksheet("Resumen");
  resumen.columns = [{ width: 34 }, { width: 12 }, { width: 12 }, { width: 18 }, { width: 16 }, { width: 14 }, { width: 14 }];
  resumen.addRow(["Hope Team · Reporte financiero"]).font = { bold: true, size: 14, color: { argb: carbon } };
  const corte = resumen.addRow(["Fecha de corte", dia(r.corte)]);
  corte.getCell(2).numFmt = formatoFecha;
  resumen.addRow(["Generado", new Date(r.generado_en).toISOString().replace("T", " ").slice(0, 16) + " UTC"]);
  resumen.addRow(["Importes en USD. Datos registrados en la plataforma con fecha hasta el corte."]).font = { italic: true, color: { argb: gris } };
  resumen.addRow([]);

  const encabezadoCuentas = resumen.addRow(["Cuenta", "Tipo", "Estado", "Ingresos por pagos", "Otros ingresos", "Gastos", "Saldo"]);
  encabezadoCuentas.font = { bold: true, color: { argb: "FFFFFFFF" } };
  encabezadoCuentas.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rojo } };
  const primeraCuenta = resumen.rowCount + 1;
  for (const c of r.cuentas) {
    const fila = resumen.addRow([
      c.nombre,
      textoTipoCuenta[c.tipo],
      c.archivada ? "Archivada" : "Activa",
      usd(c.ingresos_pagos),
      usd(c.otros_ingresos),
      usd(c.gastos),
      usd(c.saldo),
    ]);
    for (const n of [4, 5, 6, 7]) fila.getCell(n).numFmt = formatoUsd;
  }
  const ultimaCuenta = resumen.rowCount;
  const totalCuentas = resumen.addRow(["Total"]);
  const totalesCuentas: [number, number][] = [
    [4, t.ingresos_pagos],
    [5, t.otros_ingresos],
    [6, t.gastos],
    [7, t.saldo_cuentas],
  ];
  for (const [n, centavos] of totalesCuentas) {
    const letra = resumen.getColumn(n).letter;
    totalCuentas.getCell(n).value =
      r.cuentas.length > 0 ? { formula: `SUM(${letra}${primeraCuenta}:${letra}${ultimaCuenta})`, result: usd(centavos) } : usd(centavos);
    totalCuentas.getCell(n).numFmt = formatoUsd;
  }
  totalCuentas.font = { bold: true };
  resumen.addRow([]);

  const bloque = (titulo: string, filas: [string, number | null, number][]) => {
    const encabezado = resumen.addRow([titulo, "Cantidad", "", "Importe"]);
    encabezado.font = { bold: true, color: { argb: carbon } };
    encabezado.border = { bottom: { style: "thin", color: { argb: gris } } };
    for (const [texto, cantidad, centavos] of filas) {
      const fila = resumen.addRow([texto, cantidad ?? "", "", usd(centavos)]);
      fila.getCell(4).numFmt = formatoUsd;
    }
    resumen.addRow([]);
  };
  bloque("Cotejo de pagos validados con caja y banco", [
    ["Pagos validados hasta el corte", t.pagos_validados_cantidad, t.pagos_validados],
    ["Registrados una vez en caja o banco", t.pagos_en_caja_cantidad, t.pagos_en_caja],
    ["Sin registrar en caja o banco", t.pagos_sin_registrar_cantidad, t.pagos_sin_registrar],
    ["Anulados por error de validación (no suman)", t.pagos_anulados_cantidad, t.pagos_anulados],
  ]);
  bloque("Cargos y saldos de familias", [
    ["Cargos emitidos (período iniciado)", r.cargos.length, t.cargos],
    ["Aplicado a cargos", null, t.cargos_aplicado],
    ["Pendiente de cobro", null, t.cargos_pendiente],
    ["Pagos validados aplicados", null, t.pagos_aplicado],
    ["Saldo a favor de las familias", null, t.saldo_a_favor],
  ]);
  const notas = [
    "Un pago validado entra en caja o banco una sola vez, aunque se aplique a varios cargos.",
    "Una corrección no borra: revierte el movimiento original y, si hace falta, registra el reemplazo.",
    "Los cargos cuentan desde el inicio de su período; los pagos, desde su fecha de pago.",
    "Un pago anulado por error de validación no cuenta en ningún corte; su ingreso y su reversión tienen la misma fecha.",
    "Aplicar saldo a favor a un cargo no es un ingreso nuevo: no aparece en caja ni banco.",
  ];
  for (const nota of notas) resumen.addRow([nota]).font = { color: { argb: gris } };

  // ─── Movimientos ─────────────────────────────────────────────────────────
  const movimientos = hoja(libro, "Movimientos", [
    { titulo: "Fecha", ancho: 12, fecha: true },
    { titulo: "Cuenta", ancho: 22 },
    { titulo: "Tipo", ancho: 10 },
    { titulo: "Concepto", ancho: 40 },
    { titulo: "Referencia", ancho: 18 },
    { titulo: "Recibo", ancho: 11 },
    { titulo: "Familia", ancho: 22 },
    { titulo: "Estado", ancho: 12 },
    { titulo: "Motivo", ancho: 30 },
    { titulo: "Importe (USD)", ancho: 14, usd: true },
    { titulo: "Registrado por", ancho: 28 },
    { titulo: "Registrado en (UTC)", ancho: 18 },
  ]);
  for (const m of r.movimientos) {
    movimientos.addRow([
      dia(m.fecha),
      m.cuenta,
      textoTipoMovimiento[m.tipo],
      m.concepto,
      m.referencia ?? "",
      m.recibo_numero !== null ? numeroRecibo(m.recibo_numero) : "",
      m.familia ?? "",
      textoEstadoMovimiento[m.estado],
      m.motivo ?? "",
      usd(m.importe_centavos),
      m.registrado_por ?? "",
      new Date(m.registrado_en).toISOString().replace("T", " ").slice(0, 16),
    ]);
  }
  filaTotal(movimientos, 9, { 10: t.saldo_cuentas }, r.movimientos.length);

  // ─── Cargos ──────────────────────────────────────────────────────────────
  const cargos = hoja(libro, "Cargos", [
    { titulo: "Alumno", ancho: 24 },
    { titulo: "Familias", ancho: 24 },
    { titulo: "Plan", ancho: 28 },
    { titulo: "Desde", ancho: 12, fecha: true },
    { titulo: "Hasta", ancho: 12, fecha: true },
    { titulo: "Vence", ancho: 12, fecha: true },
    { titulo: "Importe (USD)", ancho: 14, usd: true },
    { titulo: "Aplicado (USD)", ancho: 14, usd: true },
    { titulo: "Pendiente (USD)", ancho: 15, usd: true },
    { titulo: "Estado", ancho: 12 },
    { titulo: "Origen", ancho: 11 },
  ]);
  for (const c of r.cargos) {
    const estado = c.pendiente === 0 ? "Pagado" : c.aplicado > 0 ? "Parcial" : c.vence_el < r.corte ? "Vencido" : "Pendiente";
    cargos.addRow([
      c.alumno,
      c.familias ?? "",
      c.plan,
      dia(c.periodo_desde),
      dia(c.periodo_hasta),
      dia(c.vence_el),
      usd(c.importe_centavos),
      usd(c.aplicado),
      usd(c.pendiente),
      estado,
      c.origen === "tienda" ? "Tienda" : "Academia",
    ]);
  }
  filaTotal(cargos, 6, { 7: t.cargos, 8: t.cargos_aplicado, 9: t.cargos_pendiente }, r.cargos.length);

  // ─── Saldos ──────────────────────────────────────────────────────────────
  const saldos = hoja(libro, "Saldos", [
    { titulo: "Familia", ancho: 26 },
    { titulo: "Pagos validados (USD)", ancho: 20, usd: true },
    { titulo: "Aplicado (USD)", ancho: 16, usd: true },
    { titulo: "Saldo a favor (USD)", ancho: 18, usd: true },
    { titulo: "Pendiente de alumnos y tienda (USD)", ancho: 30, usd: true },
  ]);
  for (const f of r.familias) {
    saldos.addRow([f.nombre, usd(f.pagado), usd(f.aplicado), usd(f.a_favor), usd(f.pendiente_alumnos)]);
  }
  filaTotal(saldos, 1, { 2: t.pagos_validados, 3: t.pagos_aplicado, 4: t.saldo_a_favor }, r.familias.length);
  saldos.addRow([]);
  saldos.addRow(["Un alumno con dos familias suma su pendiente en ambas: el total pendiente está en la hoja Cargos."]).font = {
    italic: true,
    color: { argb: gris },
  };

  // ─── Pagos sin registrar ─────────────────────────────────────────────────
  const pendientes = hoja(libro, "Pagos sin registrar", [
    { titulo: "Fecha del pago", ancho: 14, fecha: true },
    { titulo: "Familia", ancho: 26 },
    { titulo: "Recibo", ancho: 11 },
    { titulo: "Medio", ancho: 14 },
    { titulo: "Importe (USD)", ancho: 14, usd: true },
  ]);
  for (const p of r.pagos_sin_registrar) {
    pendientes.addRow([dia(p.fecha_pago), p.familia, numeroRecibo(p.recibo_numero), textoMedio[p.medio], usd(p.importe_centavos)]);
  }
  filaTotal(pendientes, 4, { 5: t.pagos_sin_registrar }, r.pagos_sin_registrar.length);

  // ─── Pagos anulados ──────────────────────────────────────────────────────
  const anulados = hoja(libro, "Pagos anulados", [
    { titulo: "Fecha del pago", ancho: 14, fecha: true },
    { titulo: "Familia", ancho: 26 },
    { titulo: "Recibo", ancho: 11 },
    { titulo: "Medio", ancho: 14 },
    { titulo: "Importe (USD)", ancho: 14, usd: true },
    { titulo: "Anulado en (UTC)", ancho: 18 },
    { titulo: "Anulado por", ancho: 28 },
    { titulo: "Motivo", ancho: 40 },
  ]);
  for (const p of r.pagos_anulados) {
    anulados.addRow([
      dia(p.fecha_pago),
      p.familia,
      numeroRecibo(p.recibo_numero),
      textoMedio[p.medio],
      usd(p.importe_centavos),
      new Date(p.anulado_en).toISOString().replace("T", " ").slice(0, 16),
      p.anulado_por ?? "",
      p.motivo,
    ]);
  }
  filaTotal(anulados, 4, { 5: t.pagos_anulados }, r.pagos_anulados.length);
  anulados.addRow([]);
  anulados.addRow(["Informativo: estos pagos no suman en ninguna otra hoja."]).font = { italic: true, color: { argb: gris } };

  return Buffer.from(await libro.xlsx.writeBuffer());
}

export function nombreArchivo(corte: string) {
  return `hope-team-reporte-${corte}.xlsx`;
}
