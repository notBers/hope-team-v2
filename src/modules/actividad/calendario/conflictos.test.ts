import { describe, expect, it } from "vitest";
import { buscarChoques } from "./conflictos";

const sesion = (id: string, inicio: string, fin: string, cancha: string, entrenador: string, estado = "programada") => ({
  id,
  inicio: `2026-12-15T${inicio}:00Z`,
  fin: `2026-12-15T${fin}:00Z`,
  estado,
  cancha_id: cancha,
  entrenador_id: entrenador,
});

describe("choques", () => {
  it("avisa de la misma cancha o el mismo responsable a la vez", () => {
    const choques = buscarChoques([
      sesion("a", "22:00", "23:30", "c1", "e1"),
      sesion("b", "23:00", "23:45", "c1", "e2"),
      sesion("c", "23:15", "23:50", "c2", "e1"),
    ]);
    expect(choques.get("a")).toEqual({ cancha: ["b"], responsable: ["c"] });
    expect(choques.get("b")).toEqual({ cancha: ["a"], responsable: [] });
    expect(choques.get("c")).toEqual({ cancha: [], responsable: ["a"] });
  });

  it("no cuenta sesiones contiguas ni canceladas", () => {
    const choques = buscarChoques([
      sesion("a", "22:00", "23:00", "c1", "e1"),
      sesion("b", "23:00", "23:45", "c1", "e1"),
      sesion("c", "22:30", "23:30", "c1", "e1", "cancelada"),
    ]);
    expect(choques.size).toBe(0);
  });
});
