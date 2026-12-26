import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { ReporteFinanciero } from "./datos";
import { comprobarReporte, construirLibro, ReporteDescuadrado } from "./excel";

// Datos ficticios del cotejo de la prueba pgTAP al 28 de febrero de 2025: un
// pago en efectivo de USD 60, una transferencia de USD 150 aplicada a dos
// cargos, un gasto, un arbitraje corregido de banco a caja y una rifa.
function reporte(): ReporteFinanciero {
  const caja = "c1";
  const banco = "c2";
  const mov = (id: string, cuenta_id: string, fecha: string, importe: number, extra: Partial<ReporteFinanciero["movimientos"][number]> = {}) => ({
    id,
    cuenta_id,
    cuenta: cuenta_id === caja ? "Caja de oficina" : "Banco del club",
    tipo: importe > 0 ? ("ingreso" as const) : ("gasto" as const),
    fecha,
    concepto: id,
    referencia: null,
    importe_centavos: importe,
    pago_id: null,
    recibo_numero: null,
    familia: null,
    estado: "vigente" as const,
    motivo: null,
    revierte_id: null,
    reemplaza_id: null,
    registrado_en: "2026-12-11T12:00:00Z",
    registrado_por: "administracion@ejemplo.test",
    ...extra,
  });
  return {
    corte: "2025-02-28",
    generado_en: "2026-12-11T12:00:00Z",
    cuentas: [
      { id: caja, nombre: "Caja de oficina", tipo: "caja", archivada: false, ingresos_pagos: 6000, otros_ingresos: 4500, gastos: 4300, saldo: 6200, movimientos: 5 },
      { id: banco, nombre: "Banco del club", tipo: "banco", archivada: false, ingresos_pagos: 15000, otros_ingresos: 0, gastos: 0, saldo: 15000, movimientos: 5 },
    ],
    movimientos: [
      mov("efectivo", caja, "2025-01-03", 6000, { pago_id: "pa", recibo_numero: 1, familia: "Familia Andrade" }),
      mov("transferencia", banco, "2025-01-10", 15000, { pago_id: "pb", recibo_numero: 2, familia: "Familia Andrade", estado: "reemplazo" }),
      mov("transferencia-original", banco, "2025-01-12", 15000, { pago_id: "pb", estado: "revertido" }),
      mov("transferencia-reversion", banco, "2025-01-12", -15000, { tipo: "ingreso", pago_id: "pb", estado: "reversion", motivo: "Fecha" }),
      mov("conos", caja, "2025-01-15", -2500),
      mov("arbitraje", banco, "2025-01-20", -1800, { estado: "revertido" }),
      mov("arbitraje-reversion", banco, "2025-01-20", 1800, { tipo: "gasto", estado: "reversion", motivo: "Efectivo" }),
      mov("arbitraje-caja", caja, "2025-01-20", -1800, { estado: "reemplazo", motivo: "Efectivo" }),
      mov("rifa", caja, "2025-02-03", 4500),
    ],
    cargos: [
      { id: "1", origen: "academia", alumno: "Lucía Andrade", familias: "Familia Andrade", plan: "Plan", periodo_desde: "2025-01-01", periodo_hasta: "2025-01-31", vence_el: "2025-01-05", importe_centavos: 6000, aplicado: 6000, pendiente: 0 },
      { id: "2", origen: "academia", alumno: "Mateo Andrade", familias: "Familia Andrade", plan: "Plan", periodo_desde: "2025-01-01", periodo_hasta: "2025-01-31", vence_el: "2025-01-05", importe_centavos: 6000, aplicado: 6000, pendiente: 0 },
      { id: "3", origen: "academia", alumno: "Mateo Andrade", familias: "Familia Andrade", plan: "Plan", periodo_desde: "2025-02-01", periodo_hasta: "2025-02-28", vence_el: "2025-02-05", importe_centavos: 6000, aplicado: 3000, pendiente: 3000 },
    ],
    familias: [{ id: "f", nombre: "Familia Andrade", pagado: 21000, aplicado: 15000, a_favor: 6000, pendiente_alumnos: 3000 }],
    pagos_sin_registrar: [],
    pagos_anulados: [],
    totales: {
      saldo_cuentas: 21200,
      ingresos_pagos: 21000,
      otros_ingresos: 4500,
      gastos: 4300,
      cargos: 18000,
      cargos_aplicado: 15000,
      cargos_pendiente: 3000,
      pagos_validados: 21000,
      pagos_validados_cantidad: 2,
      pagos_aplicado: 15000,
      saldo_a_favor: 6000,
      pagos_en_caja: 21000,
      pagos_en_caja_cantidad: 2,
      pagos_sin_registrar: 0,
      pagos_sin_registrar_cantidad: 0,
      pagos_descuadrados: 0,
      pagos_anulados: 0,
      pagos_anulados_cantidad: 0,
    },
  };
}

async function leer(buffer: Buffer) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer as unknown as ArrayBuffer);
  return libro;
}

function resultado(celda: ExcelJS.Cell) {
  const valor = celda.value;
  return typeof valor === "object" && valor !== null && "result" in valor ? valor.result : valor;
}

describe("libro de Excel", () => {
  it("tiene una hoja por bloque con totales que cuadran", async () => {
    const libro = await leer(await construirLibro(reporte()));
    expect(libro.worksheets.map((h) => h.name)).toEqual(["Resumen", "Movimientos", "Cargos", "Saldos", "Pagos sin registrar", "Pagos anulados"]);

    const movimientos = libro.getWorksheet("Movimientos")!;
    const total = movimientos.getRow(movimientos.rowCount);
    expect(total.getCell(9).value).toBe("Total");
    expect(total.getCell(10).value).toEqual({ formula: "SUM(J2:J10)", result: 212 });
    expect(movimientos.getColumn(10).numFmt).toBe("#,##0.00;-#,##0.00");
    expect(movimientos.getRow(2).getCell(6).value).toBe("R-000001");

    const cargos = libro.getWorksheet("Cargos")!;
    const totalCargos = cargos.getRow(cargos.rowCount);
    expect([7, 8, 9].map((n) => resultado(totalCargos.getCell(n)))).toEqual([180, 150, 30]);
    expect(cargos.getRow(2).getCell(11).value).toBe("Academia");
    expect(cargos.getRow(4).getCell(10).value).toBe("Parcial");

    const saldos = libro.getWorksheet("Saldos")!;
    expect(saldos.getRow(2).values).toEqual([undefined, "Familia Andrade", 210, 150, 60, 30]);
  });

  it("escribe los importes en dólares sin errores de redondeo", async () => {
    const r = reporte();
    r.cuentas[0] = { ...r.cuentas[0], otros_ingresos: 4501, saldo: 6201 };
    r.movimientos[8] = { ...r.movimientos[8], importe_centavos: 4501 };
    r.totales = { ...r.totales, otros_ingresos: 4501, saldo_cuentas: 21201 };
    const libro = await leer(await construirLibro(r));
    const resumen = libro.getWorksheet("Resumen")!;
    const filas = resumen.getSheetValues().filter(Boolean) as unknown[][];
    const caja = filas.find((f) => f[1] === "Caja de oficina")!;
    expect(caja.slice(4, 8)).toEqual([60, 45.01, 43, 62.01]);
    const total = filas.find((f) => f[1] === "Total")!;
    expect((total[7] as { result: number }).result).toBe(212.01);
  });

  it("lista los pagos anulados sin sumarlos a los validados", async () => {
    const r = reporte();
    r.pagos_anulados = [
      {
        id: "pc",
        familia: "Familia Andrade",
        recibo_numero: 3,
        medio: "transferencia",
        fecha_pago: "2025-01-20",
        importe_centavos: 9000,
        anulado_en: "2026-12-20T15:00:00Z",
        motivo: "Validado a la familia equivocada",
        anulado_por: "administracion@ejemplo.test",
      },
    ];
    r.totales = { ...r.totales, pagos_anulados: 9000, pagos_anulados_cantidad: 1 };
    const libro = await leer(await construirLibro(r));
    const anulados = libro.getWorksheet("Pagos anulados")!;
    expect(anulados.getRow(2).getCell(3).value).toBe("R-000003");
    expect(anulados.getRow(2).getCell(8).value).toBe("Validado a la familia equivocada");
    expect(resultado(anulados.getRow(3).getCell(5))).toBe(90);
    const saldos = libro.getWorksheet("Saldos")!;
    expect(saldos.getRow(2).getCell(2).value).toBe(210);
    const descuadrado = { ...r, totales: { ...r.totales, pagos_anulados: 0 } };
    expect(() => comprobarReporte(descuadrado)).toThrow("pagos anulados");
  });

  it("no entrega un reporte descuadrado", async () => {
    const r = reporte();
    r.totales = { ...r.totales, pagos_en_caja: 27000 };
    expect(() => comprobarReporte(r)).toThrow(ReporteDescuadrado);
    const duplicado = reporte();
    duplicado.totales = { ...duplicado.totales, pagos_descuadrados: 1 };
    await expect(construirLibro(duplicado)).rejects.toThrow("pagos en caja o banco");
  });
});
