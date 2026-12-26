import { describe, expect, it } from "vitest";
import { proximosCargos } from "./textos";

const reglas = { inicio: "2027-01-01", dias_anticipacion: 5, dias_vencimiento: 5 };

describe("próximos cargos de un plan", () => {
  it("parte del inicio configurado y aplica anticipación y vencimiento", () => {
    expect(proximosCargos("mensual", "2026-12-26", reglas, 2)).toEqual([
      { desde: "2027-01-01", hasta: "2027-01-31", emite: "2026-12-27", vence: "2027-01-06" },
      { desde: "2027-02-01", hasta: "2027-02-28", emite: "2027-01-27", vence: "2027-02-06" },
    ]);
  });
  it("omite el periodo que ya debió emitirse", () => {
    expect(proximosCargos("mensual", "2027-03-10", reglas, 1)[0].desde).toBe("2027-04-01");
  });
});
