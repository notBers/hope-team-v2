import { describe, expect, it } from "vitest";
import { siguienteCargo } from "./siguiente";

const plan = { periodicidad: "mensual", vigente_hasta: null, en_pausa_hasta: null };

describe("siguiente periodo de un plan", () => {
  it("empieza al día siguiente del último cargo emitido", () => {
    expect(siguienteCargo(plan, "2026-12-31", "2026-12-26")).toBe("2027-01-01");
  });
  it("no anuncia nada con pausa, fin de vigencia, cargo antiguo o cobro único", () => {
    expect(siguienteCargo({ ...plan, en_pausa_hasta: "2027-02-01" }, "2026-12-31", "2026-12-26")).toBeNull();
    expect(siguienteCargo({ ...plan, vigente_hasta: "2026-12-31" }, "2026-12-31", "2026-12-26")).toBeNull();
    expect(siguienteCargo(plan, "2026-10-31", "2026-12-26")).toBeNull();
    expect(siguienteCargo({ ...plan, periodicidad: "unica" }, "2026-12-31", "2026-12-26")).toBeNull();
    expect(siguienteCargo(plan, null, "2026-12-26")).toBeNull();
  });
});
