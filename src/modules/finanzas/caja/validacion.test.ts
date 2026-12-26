import { describe, expect, it } from "vitest";
import { leerCorreccionMovimiento, leerCorte, leerCuenta, leerMovimiento, leerPagoEnCuenta } from "./validacion";

const clave = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const cuenta = "e4000000-0000-4000-8000-000000000001";
const pago = "a0000000-0000-4000-8000-0000000000f1";
const hoy = "2026-12-11";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.set(k, v);
  return form;
}

describe("cuentas", () => {
  it("lee nombre y tipo", () => {
    expect(leerCuenta(formulario({ nombre: "  Caja   chica ", tipo: "caja" }))).toEqual({ datos: { nombre: "Caja chica", tipo: "caja" } });
  });
  it("rechaza otros tipos", () => {
    expect(leerCuenta(formulario({ nombre: "Tarjeta", tipo: "tarjeta" }))).toEqual({ error: "Elige si es una caja o una cuenta bancaria." });
  });
});

describe("movimientos", () => {
  const base = { cuenta, tipo: "gasto", fecha: "2026-12-10", concepto: "Compra de conos", importe: "25,50", clave };

  it("convierte el importe a centavos enteros", () => {
    expect(leerMovimiento(formulario(base), hoy)).toEqual({
      datos: { cuentaId: cuenta, tipo: "gasto", fecha: "2026-12-10", concepto: "Compra de conos", referencia: null, centavos: 2550, clave },
    });
  });
  it("no admite fechas futuras ni importes con más de dos decimales", () => {
    expect(leerMovimiento(formulario({ ...base, fecha: "2026-12-12" }), hoy)).toEqual({ error: "La fecha del movimiento no puede ser futura." });
    expect("error" in leerMovimiento(formulario({ ...base, importe: "10.555" }), hoy)).toBe(true);
  });
  it("exige concepto, tipo y clave", () => {
    expect(leerMovimiento(formulario({ ...base, concepto: "  " }), hoy)).toEqual({ error: "Escribe el concepto." });
    expect(leerMovimiento(formulario({ ...base, tipo: "traslado" }), hoy)).toEqual({ error: "Elige si es un ingreso o un gasto." });
    expect("error" in leerMovimiento(formulario({ ...base, clave: "" }), hoy)).toBe(true);
  });
});

describe("pago en caja o banco", () => {
  it("no admite una fecha anterior al pago", () => {
    expect(leerPagoEnCuenta(formulario({ pago, cuenta, fecha: "2026-12-01", clave }), hoy, "2026-12-03")).toEqual({
      error: "El dinero no puede entrar antes de la fecha del pago.",
    });
    expect(leerPagoEnCuenta(formulario({ pago, cuenta, fecha: "2026-12-03", clave }), hoy, "2026-12-03")).toEqual({
      datos: { pagoId: pago, cuentaId: cuenta, fecha: "2026-12-03", clave },
    });
  });
});

describe("corrección", () => {
  it("revertir solo pide motivo y clave", () => {
    expect(leerCorreccionMovimiento(formulario({ motivo: "Duplicado", accion: "revertir", clave }), hoy, false)).toEqual({
      datos: { reemplazar: false, motivo: "Duplicado", clave },
    });
  });
  it("el reemplazo de un pago solo cambia cuenta y fecha", () => {
    expect(leerCorreccionMovimiento(formulario({ motivo: "Otra cuenta", accion: "reemplazar", cuenta, fecha: "2026-12-09", importe: "1", clave }), hoy, true)).toEqual({
      datos: { reemplazar: true, motivo: "Otra cuenta", clave, cuentaId: cuenta, fecha: "2026-12-09", tipo: null, concepto: null, referencia: null, centavos: null },
    });
  });
  it("el reemplazo de un movimiento manual pide todos los datos", () => {
    expect(leerCorreccionMovimiento(formulario({ motivo: "Importe", accion: "reemplazar", clave }), hoy, false)).toEqual({ error: "Elige la cuenta." });
  });
  it("exige motivo", () => {
    expect(leerCorreccionMovimiento(formulario({ motivo: " ", accion: "revertir", clave }), hoy, false)).toEqual({ error: "Escribe el motivo." });
  });
});

describe("fecha de corte", () => {
  it("usa hoy si no se indica y rechaza fechas futuras o inexistentes", () => {
    expect(leerCorte(undefined, hoy)).toEqual({ datos: hoy });
    expect(leerCorte("2026-11-30", hoy)).toEqual({ datos: "2026-11-30" });
    expect(leerCorte("2026-12-12", hoy)).toEqual({ error: "La fecha de corte no puede ser futura." });
    expect("error" in leerCorte("2026-02-30", hoy)).toBe(true);
    expect("error" in leerCorte(["2026-11-30", "2026-11-29"], hoy)).toBe(true);
  });
});
