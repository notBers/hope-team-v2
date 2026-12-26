import { describe, expect, it } from "vitest";
import { periodoPorEmitir, sePuedeReintentar } from "./textos";
import { leerConfiguracion, leerLote, leerReintento, leerTamanoLote } from "./validacion";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.set(k, v);
  return form;
}

const base = { vigente_desde: "2026-12-20", activa: "si", inicio: "2027-01-01", anticipacion: "5", vencimiento: "4", parciales: "revision" };

describe("configuración de la emisión", () => {
  it("lee una configuración mensual válida", () => {
    expect(leerConfiguracion(formulario(base), "mensual", "2026-12-20")).toEqual({
      datos: { vigenteDesde: "2026-12-20", activa: true, inicio: "2027-01-01", anticipacion: 5, vencimiento: 4, parciales: "revision" },
    });
  });

  it("no rige hacia atrás", () => {
    expect(leerConfiguracion(formulario({ ...base, vigente_desde: "2026-12-19" }), "mensual", "2026-12-20")).toEqual({
      error: "La configuración rige desde hoy o una fecha posterior.",
    });
  });

  it("exige el día 1 o el lunes según la periodicidad", () => {
    expect(leerConfiguracion(formulario({ ...base, inicio: "2027-01-02" }), "mensual", "2026-12-20")).toEqual({
      error: "El primer período de un plan mensual empieza el día 1.",
    });
    expect(leerConfiguracion(formulario({ ...base, inicio: "2027-01-05", anticipacion: "0" }), "semanal", "2026-12-20")).toEqual({
      error: "El primer período de un plan semanal empieza un lunes.",
    });
    expect("datos" in leerConfiguracion(formulario({ ...base, inicio: "2027-01-04", anticipacion: "0" }), "semanal", "2026-12-20")).toBe(true);
  });

  it("acota la anticipación y el vencimiento", () => {
    expect(leerConfiguracion(formulario({ ...base, inicio: "2027-01-04", anticipacion: "7" }), "semanal", "2026-12-20")).toEqual({
      error: "En un plan semanal la anticipación va de 0 a 6 días.",
    });
    expect(leerConfiguracion(formulario({ ...base, anticipacion: "32" }), "mensual", "2026-12-20")).toEqual({ error: "La anticipación va de 0 a 31 días." });
    expect(leerConfiguracion(formulario({ ...base, anticipacion: "-1" }), "mensual", "2026-12-20")).toEqual({ error: "La anticipación va de 0 a 31 días." });
    expect(leerConfiguracion(formulario({ ...base, vencimiento: "61" }), "mensual", "2026-12-20")).toEqual({
      error: "El vencimiento va de 0 a 60 días desde el inicio del período.",
    });
  });

  it("rechaza reglas de parciales y periodicidades no soportadas", () => {
    expect(leerConfiguracion(formulario({ ...base, parciales: "redondear" }), "mensual", "2026-12-20")).toEqual({
      error: "Elige qué hacer con los períodos parciales.",
    });
    expect(leerConfiguracion(formulario(base), "sin_confirmar", "2026-12-20")).toEqual({
      error: "La emisión automática solo está disponible para planes mensuales o semanales.",
    });
  });
});

describe("lotes y reintentos", () => {
  const clave = "8f2a5a4e-9c1d-4b7e-8a39-2f6d1c0b9e71";
  const plan = "94200000-0000-4000-8000-0000000000a1";

  it("un lote manual lleva solo la fecha, hoy o anterior", () => {
    expect(leerLote(formulario({ clave, fecha: "2026-12-20" }), "2026-12-20")).toEqual({ datos: { fecha: "2026-12-20", plan: null, periodo: null, clave } });
    expect(leerLote(formulario({ clave, fecha: "2026-12-21" }), "2026-12-20")).toEqual({ error: "La fecha de la emisión es hoy o anterior." });
  });

  it("una recuperación lleva plan y período juntos", () => {
    expect(leerLote(formulario({ clave, fecha: "2026-12-20", plan }), "2026-12-20")).toEqual({
      error: "Para recuperar un período indica el plan y el inicio del período.",
    });
    expect(leerLote(formulario({ clave, fecha: "2026-12-20", plan, periodo: "2027-01-01" }), "2026-12-20")).toEqual({
      datos: { fecha: "2026-12-20", plan, periodo: "2027-01-01", clave },
    });
  });

  it("sin clave de operación no envía nada", () => {
    expect(leerLote(formulario({ fecha: "2026-12-20" }), "2026-12-20")).toEqual({ error: "Vuelve a cargar la página e inténtalo de nuevo." });
  });

  it("el reintento pide motivo y el tamaño del lote va de 1 a 200", () => {
    expect(leerReintento(formulario({ motivo: "  " }))).toEqual({ error: "Escribe el motivo del reintento." });
    expect(leerReintento(formulario({ motivo: " Falla  corregida " }))).toEqual({ datos: "Falla corregida" });
    expect(leerTamanoLote(formulario({ lote_maximo: "0" }))).toEqual({ error: "El tamaño del lote va de 1 a 200." });
    expect(leerTamanoLote(formulario({ lote_maximo: "200" }))).toEqual({ datos: 200 });
  });

  it("solo se reintenta lo omitido, en revisión o fallido", () => {
    expect(["pendiente", "emitido", "cubierto", "beca", "omitido", "revision", "fallido"].filter((e) => sePuedeReintentar(e as never))).toEqual([
      "omitido",
      "revision",
      "fallido",
    ]);
  });
});

describe("período que toca emitir", () => {
  it("mensual: el mes que contiene la fecha más la anticipación", () => {
    expect(periodoPorEmitir("mensual", "2024-12-27", 5)).toEqual({ desde: "2025-01-01", hasta: "2025-01-31" });
    expect(periodoPorEmitir("mensual", "2024-12-26", 5)).toEqual({ desde: "2024-12-01", hasta: "2024-12-31" });
    expect(periodoPorEmitir("mensual", "2025-01-27", 5)).toEqual({ desde: "2025-02-01", hasta: "2025-02-28" });
  });

  it("semanal: de lunes a domingo", () => {
    expect(periodoPorEmitir("semanal", "2025-01-06", 0)).toEqual({ desde: "2025-01-06", hasta: "2025-01-12" });
    expect(periodoPorEmitir("semanal", "2025-01-12", 0)).toEqual({ desde: "2025-01-06", hasta: "2025-01-12" });
    expect(periodoPorEmitir("semanal", "2025-01-30", 0)).toEqual({ desde: "2025-01-27", hasta: "2025-02-02" });
  });
});
