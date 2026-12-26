import { describe, expect, it } from "vitest";
import { rutaAviso } from "./aviso";
import { leerCancelacion, leerModificacion, leerProgramacion, partirDuracion } from "./validacion";

const id = "98000000-0000-4000-8000-000000000001";
const categoria = "e0000000-0000-4000-8000-000000000002";

function form(campos: Record<string, string | string[]>) {
  const datos = new FormData();
  for (const [clave, valor] of Object.entries(campos)) for (const v of [valor].flat()) datos.append(clave, v);
  return datos;
}

const base = { id, tipo: "entrenamiento", fecha: "2026-12-15", hora: "17:00", duracion: "90", unidad: "minutos" };

describe("programación", () => {
  it("acepta un entrenamiento para todo el equipo sin lugar ni entrenador", () => {
    expect(leerProgramacion(form(base))).toMatchObject({ datos: { duracion: 90, categorias: [], ubicacionId: null, entrenadorId: null, titulo: null, hasta: null, dias: null } });
  });

  it("convierte horas y días y limita a 14 días", () => {
    expect(leerProgramacion(form({ ...base, duracion: "3", unidad: "dias", categorias: [categoria] }))).toMatchObject({ datos: { duracion: 4320, categorias: [categoria] } });
    expect(leerProgramacion(form({ ...base, duracion: "15", unidad: "dias" }))).toHaveProperty("campo", "duracion");
    expect(leerProgramacion(form({ ...base, duracion: "10" }))).toHaveProperty("campo", "duracion");
    expect(partirDuracion(4320)).toEqual({ cantidad: 3, unidad: "dias" });
    expect(partirDuracion(90)).toEqual({ cantidad: 90, unidad: "minutos" });
  });

  it("repite el mismo día si no se marcan días", () => {
    expect(leerProgramacion(form({ ...base, hasta: "2027-01-31" }))).toHaveProperty("datos.dias", [2]);
    expect(leerProgramacion(form({ ...base, hasta: "2027-01-31", dias: ["4", "2", "4", "9"] }))).toHaveProperty("datos.dias", [2, 4]);
  });

  it("exige nombre en todo lo que no sea entrenamiento", () => {
    expect(leerProgramacion(form({ ...base, tipo: "rodada" }))).toEqual({ campo: "titulo", error: "Escribe el nombre de la actividad." });
    expect(leerProgramacion(form({ ...base, tipo: "torneo" }))).toHaveProperty("campo", "tipo");
    expect(leerProgramacion(form({ ...base, hasta: "2026-12-01" }))).toHaveProperty("campo", "hasta");
  });
});

describe("cambios", () => {
  it("lee alcance, versión y motivo", () => {
    expect(leerModificacion(form({ ...base, version: "3", alcance: "futuras", motivo: "  Nuevo   horario " }), "entrenamiento")).toMatchObject({
      datos: { alcance: "futuras", version: 3, motivo: "Nuevo horario" },
    });
    expect(leerModificacion(form(base), "entrenamiento")).toHaveProperty("error");
  });

  it("una cancelación necesita motivo", () => {
    expect(leerCancelacion(form({ version: "2", motivo: " " }))).toHaveProperty("campo", "motivo");
    expect(leerCancelacion(form({ version: "2", motivo: "Lluvia" }))).toEqual({ datos: { version: 2, alcance: "una", motivo: "Lluvia" } });
  });
});

describe("aviso precargado", () => {
  it("dirige a la única categoría y explica la cancelación", () => {
    const url = new URL(
      rutaAviso("cancelada", { tipo: "rodada", titulo: "Ajusco", inicio: "2026-12-15T23:00:00Z", categoria_ids: [categoria], punto_encuentro: null, motivo_cancelacion: "Lluvia" }),
      "http://x",
    );
    expect(url.pathname).toBe("/admin/avisos/nuevo");
    expect(url.searchParams.get("audiencia")).toBe(`categoria:${categoria}`);
    expect(url.searchParams.get("titulo")).toBe("Cancelación: Rodada · Ajusco");
    expect(url.searchParams.get("texto")).toContain("Motivo: Lluvia");
  });
});
