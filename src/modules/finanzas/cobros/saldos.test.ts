import { describe, expect, it } from "vitest";
import {
  describirPeriodo,
  detalleImporte,
  disponiblePago,
  estadoCargo,
  mesDe,
  neto,
  numeroRecibo,
  saldoCargo,
  venceSugerido,
} from "./saldos";

const cargo = { importe_centavos: 6000, vence_el: "2026-12-05", anulado_en: null };

describe("saldos de cargos y pagos", () => {
  it("un abono de USD 100 aplicado a un cargo de USD 60 deja USD 40 a favor", () => {
    const aplicaciones = [{ importe_centavos: 6000 }];
    expect(disponiblePago({ estado: "validado", importe_centavos: 10000 }, neto(aplicaciones))).toBe(4000);
    expect(saldoCargo(cargo, neto(aplicaciones))).toBe(0);
    expect(estadoCargo(cargo, neto(aplicaciones), "2026-12-10")).toBe("pagado");
  });

  it("una corrección compensa la aplicación y el importe vuelve a estar disponible", () => {
    const movimientos = [{ importe_centavos: 6000 }, { importe_centavos: -6000 }];
    expect(neto(movimientos)).toBe(0);
    expect(disponiblePago({ estado: "validado", importe_centavos: 10000 }, neto(movimientos))).toBe(10000);
    expect(saldoCargo(cargo, neto(movimientos))).toBe(6000);
  });

  it("un comprobante sin validar no deja saldo a favor", () => {
    expect(disponiblePago({ estado: "en_revision", importe_centavos: null }, 0)).toBe(0);
    expect(disponiblePago({ estado: "observado", importe_centavos: null }, 0)).toBe(0);
  });

  it("distingue pendiente, parcial, vencido y anulado", () => {
    expect(estadoCargo(cargo, 0, "2026-12-05")).toBe("pendiente");
    expect(estadoCargo(cargo, 0, "2026-12-06")).toBe("vencido");
    expect(estadoCargo(cargo, 2500, "2026-12-06")).toBe("parcial");
    expect(estadoCargo({ ...cargo, anulado_en: "2026-12-01T00:00:00Z" }, 0, "2026-12-06")).toBe("anulado");
    expect(saldoCargo({ ...cargo, anulado_en: "2026-12-01T00:00:00Z" }, 0)).toBe(0);
  });
});

describe("períodos", () => {
  it("calcula el mes completo, con años bisiestos", () => {
    expect(mesDe("2026-12-09")).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
    expect(mesDe("2028-02-10")).toEqual({ desde: "2028-02-01", hasta: "2028-02-29" });
    expect(mesDe("2026-02-28")).toEqual({ desde: "2026-02-01", hasta: "2026-02-28" });
  });

  it("propone el día 5 como vencimiento, nunca antes del período", () => {
    expect(venceSugerido("2026-12-01")).toBe("2026-12-05");
    expect(venceSugerido("2026-12-09")).toBe("2026-12-13");
  });

  it("nombra un mes completo por su nombre y otro período por sus días", () => {
    expect(describirPeriodo("2026-12-01", "2026-12-31")).toBe("diciembre de 2026");
    expect(describirPeriodo("2026-12-09", "2026-12-31")).toMatch(/^9 dic.* 2026 – 31 dic.* 2026$/);
  });
});

describe("textos", () => {
  it("explica un importe calculado y uno indicado", () => {
    const beca = { id: "b", tipo: "beca" as const, modalidad: "porcentaje" as const, porcentaje: 50, importe_centavos: null };
    expect(detalleImporte({ modo: "calculado", tarifa_centavos: 6000, beneficios: [beca], motivo_importe: null })).toBe(
      "Tarifa $60.00; Beca: 50 % de descuento.",
    );
    expect(detalleImporte({ modo: "manual", tarifa_centavos: 6000, beneficios: [], motivo_importe: "Mes parcial" })).toBe(
      "Importe indicado por la administración: Mes parcial. Referencia: Tarifa $60.00.",
    );
  });

  it("numera los recibos con seis cifras", () => {
    expect(numeroRecibo(7)).toBe("R-000007");
  });
});
