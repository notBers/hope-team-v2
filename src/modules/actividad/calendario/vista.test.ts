import { describe, expect, it } from "vitest";
import { diaEnMexico } from "./fechas";
import { filtrarSesiones, leerFiltrosCalendario, moverFecha, rangoVista, rutaCalendario, sesionesDelDia } from "./vista";

const categoria = "c0000000-0000-4000-8000-0000000000c1";
// Domingo 20 a las 23:30 en México es lunes 21 en UTC.
const ahora = new Date("2026-12-21T05:30:00Z");

describe("vista y filtros", () => {
  it("usa la vista inicial y el día de México, y descarta valores desconocidos", () => {
    expect(leerFiltrosCalendario({ vista: "anual", fecha: "x", tipo: "partido", categoria: "1" }, ["mes", "semana"], ahora)).toEqual({
      vista: "mes",
      fecha: "2026-12-20",
      tipo: null,
      categoria: null,
    });
    expect(leerFiltrosCalendario({ vista: "semana", tipo: "rodada", categoria }, ["mes", "semana"], ahora)).toMatchObject({ vista: "semana", tipo: "rodada", categoria });
  });

  it("escribe la ruta canónica", () => {
    const base = { vista: "mes" as const, fecha: "2026-12-20", tipo: null, categoria: null };
    expect(rutaCalendario("/c", base, "mes", "2026-12-20")).toBe("/c");
    expect(rutaCalendario("/c", { ...base, vista: "agenda", fecha: "2027-01-04", tipo: "carrera" }, "mes", "2026-12-20")).toBe("/c?vista=agenda&fecha=2027-01-04&tipo=carrera");
  });

  it("pide como máximo 62 días y avanza según la vista", () => {
    expect(rangoVista("mes", "2026-12-20")).toEqual({ desde: "2026-11-30", hasta: "2027-01-03" });
    expect(rangoVista("semana", "2026-12-20")).toEqual({ desde: "2026-12-14", hasta: "2026-12-20" });
    expect(rangoVista("agenda", "2026-12-20").hasta).toBe("2027-01-23");
    expect(moverFecha("mes", "2026-12-20", 1)).toBe("2027-01-01");
    expect(moverFecha("semana", "2026-12-20", -1)).toBe("2026-12-13");
  });

  it("filtra por tipo y categoría sin ocultar lo que es para todo el equipo", () => {
    const sesiones = [
      { id: "a", tipo: "rodada", categoria_ids: [] },
      { id: "b", tipo: "entrenamiento", categoria_ids: [categoria] },
      { id: "c", tipo: "entrenamiento", categoria_ids: ["otra"] },
    ];
    expect(filtrarSesiones(sesiones, { tipo: null, categoria }).map((s) => s.id)).toEqual(["a", "b"]);
    expect(filtrarSesiones(sesiones, { tipo: "entrenamiento", categoria: null }).map((s) => s.id)).toEqual(["b", "c"]);
  });

  it("repite en cada día las actividades largas", () => {
    const campamento = [{ inicio: "2026-12-15T15:00:00Z", fin: "2026-12-17T06:00:00Z" }];
    expect(sesionesDelDia(campamento, "2026-12-16", diaEnMexico)).toHaveLength(1);
    expect(sesionesDelDia(campamento, "2026-12-17", diaEnMexico)).toHaveLength(0);
  });
});
