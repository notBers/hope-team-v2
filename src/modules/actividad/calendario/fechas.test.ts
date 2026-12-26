import { describe, expect, it } from "vitest";
import { diaEnQuito, diaSemana, diasDeSemana, esDia, horaEnQuito, lunesDe, minutosEntre, semanaPedida } from "./fechas";

describe("fechas del calendario", () => {
  it("reconoce días válidos", () => {
    expect(esDia("2026-12-15")).toBe(true);
    expect(esDia("2026-02-30")).toBe(false);
    expect(esDia("15/12/2026")).toBe(false);
    expect(esDia(undefined)).toBe(false);
  });

  it("numera los días como isodow y encuentra el lunes", () => {
    expect(diaSemana("2026-12-14")).toBe(1);
    expect(diaSemana("2026-12-20")).toBe(7);
    expect(lunesDe("2026-12-20")).toBe("2026-12-14");
    expect(lunesDe("2027-01-01")).toBe("2026-12-28");
    expect(diasDeSemana("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });

  it("usa la semana actual de Quito si la URL no trae una fecha", () => {
    // Domingo 20 a las 23:30 en Quito es lunes 21 en UTC.
    const ahora = new Date("2026-12-21T04:30:00Z");
    expect(semanaPedida(undefined, ahora)).toBe("2026-12-14");
    expect(semanaPedida("no-es-fecha", ahora)).toBe("2026-12-14");
    expect(semanaPedida("2027-01-06", ahora)).toBe("2027-01-04");
  });

  it("muestra día y hora en Quito", () => {
    expect(diaEnQuito("2026-12-16T03:00:00Z")).toBe("2026-12-15");
    expect(horaEnQuito("2026-12-15T22:00:00Z")).toBe("17:00");
    expect(minutosEntre("2026-12-15T22:00:00Z", "2026-12-15T23:30:00Z")).toBe(90);
  });
});
