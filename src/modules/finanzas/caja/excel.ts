import ExcelJS from "exceljs";
import { numeroRecibo, textoMedio, textoOrigenCargo } from "../cobros/saldos";
import { textoEstadoMovimiento, textoTipoCuenta, textoTipoMovimiento, type ReporteFinanciero } from "./datos";

// Libro de Excel del reporte financiero al corte. Con varias áreas, cada una va
// por separado y el total solo aparece al final. Los importes llegan en centavos
// enteros y se escriben en pesos con dos decimales; cada total es una fórmula SUM con su
// resultado ya calculado. Antes de escribir se comprueba que las filas sumen lo
// mismo que los totales de la base: un libro descuadrado no se entrega.

const oro = "FFD7A935";
const carbon = "FF151719";
const gris = "FF555B63";
const formatoMxn = '"$"#,##0.00;-"$"#,##0.00';
const formatoFecha = "dd/mm/yyyy";

type Columna = { titulo: string; ancho: number; mxn?: boolean; fecha?: boolean };

function pesos(centavos: number): number {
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
  exigir(sumar(r.familias, (f) => f.pagado) === t.pagos_validados, "pagos por cuenta");
  exigir(sumar(r.familias, (f) => f.a_favor) === t.saldo_a_favor, "saldo a favor por cuenta");
  exigir(t.pagos_validados === t.pagos_aplicado + t.saldo_a_favor + t.devoluciones, "pagos, aplicado, devuelto y saldo a favor");
  exigir(t.cargos_aplicado === t.pagos_aplicado, "aplicado visto desde cargos y desde pagos");
  exigir(t.pagos_validados === t.pagos_en_caja + t.pagos_sin_registrar + t.notas_credito && t.pagos_descuadrados === 0, "pagos en caja o banco");
  exigir(sumar(r.devoluciones, (d) => d.importe_centavos) === t.devoluciones, "devoluciones");
  exigir(sumar(r.notas_credito, (n) => n.importe_centavos) === t.notas_credito, "notas de crédito");
  exigir(sumar(r.pagos_sin_registrar, (p) => p.importe_centavos) === t.pagos_sin_registrar, "pagos sin registrar");
  exigir(sumar(r.pagos_anulados, (p) => p.importe_centavos) === t.pagos_anulados, "pagos anulados");
}

function hoja(libro: ExcelJS.Workbook, nombre: string, columnas: Columna[]) {
  const ws = libro.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = columnas.map((c) => ({ header: c.titulo, width: c.ancho }));
  const cabecera = ws.getRow(1);
  cabecera.font = { bold: true, color: { argb: carbon } };
  cabecera.fill = { type: "pattern", pattern: "solid", fgColor: { argb: oro } };
  cabecera.alignment = { vertical: "middle" };
  columnas.forEach((c, i) => {
    const columna = ws.getColumn(i + 1);
    if (c.mxn) columna.numFmt = formatoMxn;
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
      filas > 0 ? { formula: `SUM(${letra}2:${letra}${filas + 1})`, result: pesos(centavos) } : pesos(centavos);
  }
  fila.font = { bold: true, color: { argb: carbon } };
  fila.border = { top: { style: "thin", color: { argb: gris } } };
}

const nombreArea = (r: ReporteFinanciero) => r.areas.map((a) => a.nombre).join(" y ");

// Bloques de un área en la hoja de resumen.
function resumenArea(resumen: ExcelJS.Worksheet, r: ReporteFinanciero) {
  const t = r.totales;
  resumen.addRow([`Área: ${nombreArea(r)}`]).font = { bold: true, size: 12, color: { argb: carbon } };
  const encabezadoCuentas = resumen.addRow(["Cuenta", "Tipo", "Estado", "Ingresos por pagos", "Otros ingresos", "Gastos", "Saldo"]);
  encabezadoCuentas.font = { bold: true, color: { argb: carbon } };
  encabezadoCuentas.fill = { type: "pattern", pattern: "solid", fgColor: { argb: oro } };
  const primeraCuenta = resumen.rowCount + 1;
  for (const c of r.cuentas) {
    const fila = resumen.addRow([
      c.nombre,
      textoTipoCuenta[c.tipo],
      c.archivada ? "Archivada" : "Activa",
      pesos(c.ingresos_pagos),
      pesos(c.otros_ingresos),
      pesos(c.gastos),
      pesos(c.saldo),
    ]);
    for (const n of [4, 5, 6, 7]) fila.getCell(n).numFmt = formatoMxn;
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
      r.cuentas.length > 0 ? { formula: `SUM(${letra}${primeraCuenta}:${letra}${ultimaCuenta})`, result: pesos(centavos) } : pesos(centavos);
    totalCuentas.getCell(n).numFmt = formatoMxn;
  }
  totalCuentas.font = { bold: true };
  resumen.addRow([]);

  // Devuelve las filas escritas para poder referirlas en el cuadre.
  const bloque = (titulo: string, filas: [string, number | null, number][]) => {
    const encabezado = resumen.addRow([titulo, "Cantidad", "", "Importe"]);
    encabezado.font = { bold: true, color: { argb: carbon } };
    encabezado.border = { bottom: { style: "thin", color: { argb: gris } } };
    const numeros = filas.map(([texto, cantidad, centavos]) => {
      const fila = resumen.addRow([texto, cantidad ?? "", "", pesos(centavos)]);
      fila.getCell(4).numFmt = formatoMxn;
      return fila.number;
    });
    resumen.addRow([]);
    return numeros;
  };
  const [validados, enCaja, sinRegistrar] = bloque("Cotejo de pagos validados con caja y banco", [
    ["Pagos validados hasta el corte", t.pagos_validados_cantidad, t.pagos_validados],
    ["Registrados una vez en caja o banco", t.pagos_en_caja_cantidad, t.pagos_en_caja],
    ["Sin registrar en caja o banco", t.pagos_sin_registrar_cantidad, t.pagos_sin_registrar],
    ["Anulados por error de validación (no suman)", t.pagos_anulados_cantidad, t.pagos_anulados],
  ]);
  const [, aplicadoPagos, aFavor] = [
    ...bloque("Cargos y saldos", [
      ["Cargos emitidos (período iniciado)", r.cargos.length, t.cargos],
      ["Aplicado a cargos", null, t.cargos_aplicado],
      ["Saldo a favor", null, t.saldo_a_favor],
      ["Pendiente de cobro", null, t.cargos_pendiente],
    ]),
  ];
  const [devoluciones, notas] = bloque("Devoluciones y notas de crédito", [
    ["Dinero devuelto", r.devoluciones.length, t.devoluciones],
    ["Notas de crédito (no son dinero recibido)", r.notas_credito.length, t.notas_credito],
  ]);

  const cuadre = resumen.addRow(["Cuadre", "", "", "Diferencia"]);
  cuadre.font = { bold: true, color: { argb: carbon } };
  cuadre.border = { bottom: { style: "thin", color: { argb: gris } } };
  const diferencia = (texto: string, formula: string, centavos: number) => {
    const fila = resumen.addRow([texto, "", "", { formula, result: pesos(centavos) }]);
    fila.getCell(4).numFmt = formatoMxn;
  };
  diferencia(
    "Validados − en caja − sin registrar − notas de crédito",
    `D${validados}-D${enCaja}-D${sinRegistrar}-D${notas}`,
    t.pagos_validados - t.pagos_en_caja - t.pagos_sin_registrar - t.notas_credito,
  );
  diferencia(
    "Saldo a favor − (validados − aplicado − devuelto)",
    `D${aFavor}-(D${validados}-D${aplicadoPagos}-D${devoluciones})`,
    t.saldo_a_favor - (t.pagos_validados - t.pagos_aplicado - t.devoluciones),
  );
  resumen.addRow([]);
}

// Cada área en su columna y, solo al final, la suma.
function totalPorArea(resumen: ExcelJS.Worksheet, reportes: ReporteFinanciero[]) {
  const encabezado = resumen.addRow(["Total por área", ...reportes.map(nombreArea), "Total"]);
  encabezado.font = { bold: true, color: { argb: carbon } };
  encabezado.fill = { type: "pattern", pattern: "solid", fgColor: { argb: oro } };
  const conceptos: [string, keyof ReporteFinanciero["totales"]][] = [
    ["Saldo en cajas y bancos", "saldo_cuentas"],
    ["Pagos validados", "pagos_validados"],
    ["Pendiente de cobro", "cargos_pendiente"],
    ["Saldo a favor", "saldo_a_favor"],
    ["Devoluciones", "devoluciones"],
    ["Notas de crédito", "notas_credito"],
  ];
  const ultima = resumen.getColumn(reportes.length + 1).letter;
  for (const [texto, clave] of conceptos) {
    const fila = resumen.addRow([texto, ...reportes.map((r) => pesos(r.totales[clave]))]);
    fila.getCell(reportes.length + 2).value = {
      formula: `SUM(B${fila.number}:${ultima}${fila.number})`,
      result: pesos(sumar(reportes, (r) => r.totales[clave])),
    };
    for (let n = 2; n <= reportes.length + 2; n++) fila.getCell(n).numFmt = formatoMxn;
  }
  resumen.addRow([]);
}

export async function construirLibro(entrada: ReporteFinanciero | ReporteFinanciero[]): Promise<Buffer> {
  const reportes = Array.isArray(entrada) ? entrada : [entrada];
  reportes.forEach(comprobarReporte);
  const [primero] = reportes;
  const libro = new ExcelJS.Workbook();
  libro.creator = "Hope Team";
  libro.created = new Date(primero.generado_en);
  // Filas de todas las áreas, cada una con el nombre de la suya.
  const filasDe = <T,>(tomar: (r: ReporteFinanciero) => T[]) => reportes.flatMap((r) => tomar(r).map((fila) => ({ fila, area: nombreArea(r) })));
  const totalDe = (clave: keyof ReporteFinanciero["totales"]) => sumar(reportes, (r) => r.totales[clave]);

  // ─── Resumen ─────────────────────────────────────────────────────────────
  const resumen = libro.addWorksheet("Resumen");
  resumen.columns = [{ width: 52 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 16 }, { width: 14 }, { width: 14 }];
  resumen.addRow(["Hope Team · Reporte financiero"]).font = { bold: true, size: 14, color: { argb: carbon } };
  resumen.addRow(["Área", reportes.length > 1 ? `Consolidado: ${reportes.map(nombreArea).join(" · ")}` : nombreArea(primero)]).font = { bold: true };
  const corte = resumen.addRow(["Fecha de corte", dia(primero.corte)]);
  corte.getCell(2).numFmt = formatoFecha;
  resumen.addRow(["Generado", new Date(primero.generado_en).toISOString().replace("T", " ").slice(0, 16) + " UTC"]);
  resumen.addRow(["Importes en pesos mexicanos (MXN), con fecha hasta el corte."]).font = { italic: true, color: { argb: gris } };
  resumen.addRow([]);

  for (const r of reportes) resumenArea(resumen, r);
  if (reportes.length > 1) totalPorArea(resumen, reportes);

  const notas = [
    "Un pago validado entra en caja o banco una sola vez, aunque se aplique a varios cargos.",
    "Una corrección no borra: revierte el movimiento original y, si hace falta, registra el reemplazo.",
    "Los cargos cuentan desde el inicio de su período; los pagos, desde su fecha de pago.",
    "Un pago anulado por error de validación no cuenta en ningún corte; su ingreso y su reversión tienen la misma fecha.",
    "Aplicar saldo a favor a un cargo no es un ingreso nuevo: no aparece en caja ni banco.",
    "Una nota de crédito reduce lo que se debe sin que entre dinero.",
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
    { titulo: "Cuenta de pago", ancho: 22 },
    { titulo: "Estado", ancho: 12 },
    { titulo: "Motivo", ancho: 30 },
    { titulo: "Importe (MXN)", ancho: 16, mxn: true },
    { titulo: "Registrado por", ancho: 28 },
    { titulo: "Registrado en (UTC)", ancho: 18 },
    { titulo: "Área", ancho: 20 },
  ]);
  for (const { fila: m, area } of filasDe((r) => r.movimientos)) {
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
      pesos(m.importe_centavos),
      m.registrado_por ?? "",
      new Date(m.registrado_en).toISOString().replace("T", " ").slice(0, 16),
      area,
    ]);
  }
  filaTotal(movimientos, 9, { 10: totalDe("saldo_cuentas") }, filasDe((r) => r.movimientos).length);

  // ─── Cargos ──────────────────────────────────────────────────────────────
  const cargos = hoja(libro, "Cargos", [
    { titulo: "Alumno u origen", ancho: 24 },
    { titulo: "Cuentas", ancho: 24 },
    { titulo: "Concepto", ancho: 28 },
    { titulo: "Desde", ancho: 12, fecha: true },
    { titulo: "Hasta", ancho: 12, fecha: true },
    { titulo: "Vence", ancho: 12, fecha: true },
    { titulo: "Importe (MXN)", ancho: 16, mxn: true },
    { titulo: "Aplicado (MXN)", ancho: 14, mxn: true },
    { titulo: "Pendiente (MXN)", ancho: 15, mxn: true },
    { titulo: "Estado", ancho: 12 },
    { titulo: "Origen", ancho: 13 },
    { titulo: "Área", ancho: 20 },
  ]);
  for (const { fila: c, area } of filasDe((r) => r.cargos)) {
    const estado = c.pendiente === 0 ? "Pagado" : c.aplicado > 0 ? "Parcial" : c.vence_el < primero.corte ? "Vencido" : "Pendiente";
    cargos.addRow([
      c.alumno,
      c.familias ?? "",
      c.plan,
      dia(c.periodo_desde),
      dia(c.periodo_hasta),
      dia(c.vence_el),
      pesos(c.importe_centavos),
      pesos(c.aplicado),
      pesos(c.pendiente),
      estado,
      textoOrigenCargo[c.origen],
      area,
    ]);
  }
  filaTotal(cargos, 6, { 7: totalDe("cargos"), 8: totalDe("cargos_aplicado"), 9: totalDe("cargos_pendiente") }, filasDe((r) => r.cargos).length);

  // ─── Saldos ──────────────────────────────────────────────────────────────
  const saldos = hoja(libro, "Saldos", [
    { titulo: "Cuenta", ancho: 26 },
    { titulo: "Pagos validados", ancho: 20, mxn: true },
    { titulo: "Aplicado o devuelto", ancho: 20, mxn: true },
    { titulo: "Saldo a favor", ancho: 18, mxn: true },
    { titulo: "Pendiente de pago", ancho: 20, mxn: true },
    { titulo: "Área", ancho: 20 },
  ]);
  const cuentasConSaldo = filasDe((r) => r.familias);
  for (const { fila: f, area } of cuentasConSaldo) {
    saldos.addRow([f.nombre, pesos(f.pagado), pesos(f.aplicado), pesos(f.a_favor), pesos(f.pendiente_alumnos), area]);
  }
  filaTotal(
    saldos,
    1,
    { 2: totalDe("pagos_validados"), 3: totalDe("pagos_aplicado") + totalDe("devoluciones"), 4: totalDe("saldo_a_favor") },
    cuentasConSaldo.length,
  );
  saldos.addRow([]);
  saldos.addRow(["Un alumno con dos cuentas suma su pendiente en ambas: el total pendiente está en la hoja Cargos."]).font = {
    italic: true,
    color: { argb: gris },
  };

  // ─── Devoluciones y notas de crédito ─────────────────────────────────────
  for (const [nombre, tomar, clave] of [
    ["Devoluciones", (r: ReporteFinanciero) => r.devoluciones, "devoluciones"],
    ["Notas de crédito", (r: ReporteFinanciero) => r.notas_credito, "notas_credito"],
  ] as const) {
    const ws = hoja(libro, nombre, [
      { titulo: "Fecha", ancho: 12, fecha: true },
      { titulo: "Cuenta", ancho: 26 },
      { titulo: "Recibo", ancho: 11 },
      { titulo: "Motivo", ancho: 40 },
      { titulo: "Importe (MXN)", ancho: 16, mxn: true },
      { titulo: "Área", ancho: 20 },
    ]);
    const filas = filasDe(tomar);
    for (const { fila: d, area } of filas) {
      ws.addRow([dia(d.fecha), d.familia, d.recibo_numero !== null ? numeroRecibo(d.recibo_numero) : "", d.motivo, pesos(d.importe_centavos), area]);
    }
    filaTotal(ws, 4, { 5: totalDe(clave) }, filas.length);
  }

  // ─── Pagos sin registrar ─────────────────────────────────────────────────
  const pendientes = hoja(libro, "Pagos sin registrar", [
    { titulo: "Fecha del pago", ancho: 14, fecha: true },
    { titulo: "Cuenta", ancho: 26 },
    { titulo: "Recibo", ancho: 11 },
    { titulo: "Medio", ancho: 14 },
    { titulo: "Importe (MXN)", ancho: 16, mxn: true },
    { titulo: "Área", ancho: 20 },
  ]);
  for (const { fila: p, area } of filasDe((r) => r.pagos_sin_registrar)) {
    pendientes.addRow([dia(p.fecha_pago), p.familia, numeroRecibo(p.recibo_numero), textoMedio[p.medio], pesos(p.importe_centavos), area]);
  }
  filaTotal(pendientes, 4, { 5: totalDe("pagos_sin_registrar") }, filasDe((r) => r.pagos_sin_registrar).length);

  // ─── Pagos anulados ──────────────────────────────────────────────────────
  const anulados = hoja(libro, "Pagos anulados", [
    { titulo: "Fecha del pago", ancho: 14, fecha: true },
    { titulo: "Cuenta", ancho: 26 },
    { titulo: "Recibo", ancho: 11 },
    { titulo: "Medio", ancho: 16 },
    { titulo: "Importe (MXN)", ancho: 16, mxn: true },
    { titulo: "Anulado en (UTC)", ancho: 18 },
    { titulo: "Anulado por", ancho: 28 },
    { titulo: "Motivo", ancho: 40 },
    { titulo: "Área", ancho: 20 },
  ]);
  for (const { fila: p, area } of filasDe((r) => r.pagos_anulados)) {
    anulados.addRow([
      dia(p.fecha_pago),
      p.familia,
      numeroRecibo(p.recibo_numero),
      textoMedio[p.medio],
      pesos(p.importe_centavos),
      new Date(p.anulado_en).toISOString().replace("T", " ").slice(0, 16),
      p.anulado_por ?? "",
      p.motivo,
      area,
    ]);
  }
  filaTotal(anulados, 4, { 5: totalDe("pagos_anulados") }, filasDe((r) => r.pagos_anulados).length);
  anulados.addRow([]);
  anulados.addRow(["Informativo: estos pagos no suman en ninguna otra hoja."]).font = { italic: true, color: { argb: gris } };

  return Buffer.from(await libro.xlsx.writeBuffer());
}

export function nombreArchivo(corte: string) {
  return `hope-team-reporte-${corte}.xlsx`;
}
