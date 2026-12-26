import { describe, expect, it } from "vitest";
import { estadoPeriodo, estadoTarifa, hoyEnMexicoIso, importeReferencia, sumarDias, tarifaEn } from "./vigencia";

const tarifas = [
  { id: "t1", importe_centavos: 6000, vigente_desde: "2026-01-01", anulada_en: null },
  { id: "t2", importe_centavos: 6500, vigente_desde: "2027-01-01", anulada_en: null },
  { id: "t3", importe_centavos: 7000, vigente_desde: "2027-02-01", anulada_en: "2026-12-09T10:00:00Z" },
];

describe("vigencia de tarifas", () => {
  it("una tarifa rige hasta la víspera de la siguiente", () => {
    expect(tarifaEn(tarifas, "2026-12-31")?.id).toBe("t1");
    expect(tarifaEn(tarifas, "2027-01-01")?.id).toBe("t2");
    expect(tarifaEn(tarifas, "2025-12-31")).toBeNull();
  });

  it("una tarifa anulada no rige nunca", () => {
    expect(tarifaEn(tarifas, "2027-03-01")?.id).toBe("t2");
  });

  it("clasifica las tarifas respecto de hoy", () => {
    expect(tarifas.map((t) => estadoTarifa(t, tarifas, "2026-12-09"))).toEqual(["vigente", "programada", "anulada"]);
    expect(tarifas.map((t) => estadoTarifa(t, tarifas, "2027-01-15"))).toEqual(["anterior", "vigente", "anulada"]);
  });
});

describe("vigencia de planes y beneficios", () => {
  it("el último día está incluido", () => {
    const periodo = { vigente_desde: "2027-01-01", vigente_hasta: "2027-01-31", anulado_en: null };
    expect(estadoPeriodo(periodo, "2026-12-31")).toBe("programado");
    expect(estadoPeriodo(periodo, "2027-01-31")).toBe("vigente");
    expect(estadoPeriodo(periodo, "2027-02-01")).toBe("finalizado");
    expect(estadoPeriodo({ ...periodo, anulado_en: "2026-12-09T10:00:00Z" }, "2027-01-15")).toBe("anulado");
  });

  it("calcula el día en la Ciudad de México, no en UTC", () => {
    expect(hoyEnMexicoIso(new Date("2026-12-10T05:59:00Z"))).toBe("2026-12-09");
    expect(hoyEnMexicoIso(new Date("2026-12-10T06:00:00Z"))).toBe("2026-12-10");
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("importe de referencia", () => {
  it("sin beneficios es la tarifa", () => {
    expect(importeReferencia(6000, [])).toEqual({ tipo: "tarifa", centavos: 6000 });
    expect(importeReferencia(null, [])).toEqual({ tipo: "sin_tarifa" });
  });

  it("aplica un único beneficio en centavos enteros", () => {
    expect(importeReferencia(6000, [{ modalidad: "porcentaje", porcentaje: 50, importe_centavos: null }])).toEqual({
      tipo: "con_beneficio",
      centavos: 3000,
      tarifa: 6000,
    });
    // 33 % de 2.005 centavos: 1.343,35 → 1.343.
    expect(importeReferencia(2005, [{ modalidad: "porcentaje", porcentaje: 33, importe_centavos: null }])).toMatchObject({ centavos: 1343 });
    // 50 % de 2.005: 1.002,5 → 1.003 (la mitad sube).
    expect(importeReferencia(2005, [{ modalidad: "porcentaje", porcentaje: 50, importe_centavos: null }])).toMatchObject({ centavos: 1003 });
    expect(importeReferencia(2000, [{ modalidad: "descuento", porcentaje: null, importe_centavos: 2500 }])).toMatchObject({ centavos: 0 });
    expect(importeReferencia(9000, [{ modalidad: "precio", porcentaje: null, importe_centavos: 4500 }])).toMatchObject({ centavos: 4500 });
  });

  it("no acumula beneficios mientras la regla no esté confirmada", () => {
    const beca = { modalidad: "porcentaje" as const, porcentaje: 50, importe_centavos: null };
    const hermanos = { modalidad: "porcentaje" as const, porcentaje: 10, importe_centavos: null };
    expect(importeReferencia(6000, [beca, hermanos])).toEqual({ tipo: "acumulacion_pendiente", tarifa: 6000, beneficios: 2 });
  });
});
