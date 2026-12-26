import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { esIdValido, obtenerAlumnoVinculado } from "./alumnos";

describe("identificador de alumno", () => {
  it("acepta un UUID", () => {
    expect(esIdValido("a0000000-0000-4000-8000-0000000000a1")).toBe(true);
  });

  it.each(["", "1", "a0000000-0000-4000-8000-0000000000a1' or 1=1", "../../alumnos"])("rechaza %s", (id) => {
    expect(esIdValido(id)).toBe(false);
  });

  it("no consulta la base con un identificador inválido", async () => {
    const from = vi.fn();
    expect(await obtenerAlumnoVinculado({ from } as unknown as SupabaseClient, "no-es-un-id")).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });
});
