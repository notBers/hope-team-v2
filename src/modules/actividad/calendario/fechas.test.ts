import { describe, expect, it } from "vitest";
import { diaEnMexico, diaSemana, diasDeSemana, esDia, horaEnMexico, lunesDe, minutosEntre, rangoHoras, semanasDelMes, sumarMeses } from "./fechas";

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
    expect(lunesDe("2027-01-01")).toBe("2026-12-28");
    expect(diasDeSemana("2026-12-28").at(-1)).toBe("2027-01-03");
  });

  it("arma el mes con semanas completas", () => {
    const semanas = semanasDelMes("2026-12-15");
    expect(semanas[0][0]).toBe("2026-11-30");
    expect(semanas.at(-1)?.[6]).toBe("2027-01-03");
    expect(semanas.every((s) => s.length === 7)).toBe(true);
    // Febrero de 2027 empieza en lunes y cabe en cuatro semanas.
    expect(semanasDelMes("2027-02-28")).toHaveLength(4);
    expect(sumarMeses("2026-12-31", 1)).toBe("2027-01-01");
    expect(sumarMeses("2027-01-31", -1)).toBe("2026-12-01");
  });

  it("muestra día y hora de México", () => {
    expect(diaEnMexico("2026-12-16T03:00:00Z")).toBe("2026-12-15");
    expect(horaEnMexico("2026-12-15T23:00:00Z")).toBe("17:00");
    expect(minutosEntre("2026-12-15T22:00:00Z", "2026-12-15T23:30:00Z")).toBe(90);
    expect(rangoHoras("2026-12-15T23:00:00Z", "2026-12-16T00:30:00Z")).toBe("17:00 – 18:30");
    expect(rangoHoras("2026-12-15T23:00:00Z", "2026-12-17T23:00:00Z")).toMatch(/17:00 – 17 dic.*17:00/);
  });
});
