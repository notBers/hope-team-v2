import { describe, expect, it } from "vitest";
import { leerCoincidencias } from "./coincidencias";
import { leerMotivoCoincidencia } from "./validacion";

const fila = {
  id: "20200000-0000-4000-8000-000000000001",
  motivo: "referencia",
  estado: "validado",
  origen: "administracion",
  medio: "transferencia",
  importe_centavos: 6000,
  fecha_pago: "2026-11-02",
  referencia: "TRF-0042",
  recibo_numero: 12,
};

function formulario(valor: string) {
  const form = new FormData();
  form.set("motivo_coincidencia", valor);
  return form;
}

describe("coincidencias de pagos", () => {
  it("lee el detalle JSON que envía la base", () => {
    expect(leerCoincidencias(JSON.stringify([fila]))).toEqual([fila]);
  });

  it("descarta detalles ausentes, mal formados o con filas inesperadas", () => {
    expect(leerCoincidencias(null)).toEqual([]);
    expect(leerCoincidencias("no es json")).toEqual([]);
    expect(leerCoincidencias(JSON.stringify({ id: "x" }))).toEqual([]);
    expect(leerCoincidencias(JSON.stringify([{ ...fila, motivo: "otro" }, { ...fila, importe_centavos: 1.5 }, fila]))).toEqual([fila]);
  });

  it("el motivo es opcional, se limpia y tiene un máximo", () => {
    expect(leerMotivoCoincidencia(formulario("   "))).toEqual({ datos: null });
    expect(leerMotivoCoincidencia(formulario("  Dos   hermanos "))).toEqual({ datos: "Dos hermanos" });
    expect(leerMotivoCoincidencia(formulario("x".repeat(301)))).toEqual({ error: "Usa como máximo 300 caracteres en el motivo." });
  });
});
