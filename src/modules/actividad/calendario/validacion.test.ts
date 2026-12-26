import { describe, expect, it } from "vitest";
import { leerCancelacion, leerModificacion, leerProgramacion } from "./validacion";

const id = "98000000-0000-4000-8000-000000000001";
const cancha = "e2000000-0000-4000-8000-000000000001";
const entrenador = "e3000000-0000-4000-8000-000000000001";
const grupo = "e0000000-0000-4000-8000-000000000002";

function form(campos: Record<string, string | string[]>) {
  const datos = new FormData();
  for (const [clave, valor] of Object.entries(campos)) {
    for (const v of Array.isArray(valor) ? valor : [valor]) datos.append(clave, v);
  }
  return datos;
}

const base = { id, tipo: "entrenamiento", grupo, fecha: "2026-12-15", hora: "17:00", duracion: "90", cancha, entrenador };

describe("programación", () => {
  it("acepta una fecha suelta", () => {
    expect(leerProgramacion(form(base))).toEqual({
      datos: { id, tipo: "entrenamiento", grupoId: grupo, fecha: "2026-12-15", hora: "17:00", duracion: 90, canchaId: cancha, entrenadorId: entrenador, titulo: null, hasta: null, dias: null },
    });
  });

  it("repite el mismo día de la semana si no se marcan días", () => {
    const leido = leerProgramacion(form({ ...base, hasta: "2027-01-31" }));
    expect("datos" in leido && leido.datos.dias).toEqual([2]);
  });

  it("ordena y quita días repetidos o fuera de rango", () => {
    const leido = leerProgramacion(form({ ...base, hasta: "2027-01-31", dias: ["4", "2", "4", "9"] }));
    expect("datos" in leido && leido.datos.dias).toEqual([2, 4]);
  });

  it("rechaza datos incompletos o incoherentes", () => {
    expect(leerProgramacion(form({ ...base, tipo: "torneo" }))).toEqual({ error: "Elige entrenamiento o partido." });
    expect(leerProgramacion(form({ ...base, tipo: "partido" }))).toEqual({ error: "Escribe el rival o el nombre del partido." });
    expect(leerProgramacion(form({ ...base, hora: "25:00" }))).toEqual({ error: "Indica la hora de inicio." });
    expect(leerProgramacion(form({ ...base, duracion: "10" }))).toEqual({ error: "La duración debe estar entre 15 y 480 minutos." });
    expect(leerProgramacion(form({ ...base, hasta: "2026-12-01" }))).toEqual({ error: "La fecha final de la serie no puede ser anterior a la primera." });
    expect(leerProgramacion(form({ ...base, cancha: "" }))).toEqual({ error: "Elige una cancha." });
  });
});

describe("cambios", () => {
  it("lee alcance, versión y motivo", () => {
    const leido = leerModificacion(form({ ...base, version: "3", alcance: "futuras", motivo: "  Nuevo   horario " }), "entrenamiento");
    expect("datos" in leido && [leido.datos.alcance, leido.datos.version, leido.datos.motivo]).toEqual(["futuras", 3, "Nuevo horario"]);
  });

  it("por defecto cambia solo esta fecha", () => {
    const leido = leerModificacion(form({ ...base, version: "1" }), "entrenamiento");
    expect("datos" in leido && leido.datos.alcance).toBe("una");
  });

  it("exige versión y título en un partido", () => {
    expect(leerModificacion(form(base), "entrenamiento")).toEqual({ error: "Recarga la página y vuelve a intentarlo." });
    expect(leerModificacion(form({ ...base, version: "1" }), "partido")).toEqual({ error: "Escribe el rival o el nombre del partido." });
  });

  it("una cancelación necesita motivo", () => {
    expect(leerCancelacion(form({ version: "2", motivo: " " }))).toEqual({ error: "Escribe el motivo de la cancelación." });
    expect(leerCancelacion(form({ version: "2", motivo: "Lluvia", alcance: "futuras" }))).toEqual({ datos: { version: 2, alcance: "futuras", motivo: "Lluvia" } });
  });
});
