import { describe, expect, it } from "vitest";
import { leerAltaAlumno, leerCategoria, leerDatosAlumno, leerGrupo, mensajeDeError } from "./validacion";
import { estaVigente, formatearFecha } from "./vigencia";

const categoria = "c0000000-0000-4000-8000-0000000000c1";
const familia = "c0000000-0000-4000-8000-0000000000f1";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(campos)) form.set(clave, valor);
  return form;
}

describe("datos del alumno", () => {
  it("limpia espacios y conserva tildes", () => {
    expect(leerDatosAlumno(formulario({ nombres: "  María   José ", apellidos: "Núñez", categoria }))).toEqual({
      datos: { nombres: "María José", apellidos: "Núñez", categoriaId: categoria },
    });
  });

  it("explica el primer dato que falta", () => {
    expect(leerDatosAlumno(formulario({ nombres: " ", apellidos: "", categoria }))).toEqual({ campo: "nombres", error: "Escribe los nombres." });
    expect(leerDatosAlumno(formulario({ nombres: "Ana", apellidos: "", categoria }))).toEqual({ campo: "apellidos", error: "Escribe los apellidos." });
    expect(leerDatosAlumno(formulario({ nombres: "Ana", apellidos: "Paz", categoria: "x" }))).toEqual({ campo: "categoria", error: "Elige una categoría." });
  });

  it("limita la longitud", () => {
    expect(leerDatosAlumno(formulario({ nombres: "a".repeat(81), apellidos: "Paz", categoria }))).toHaveProperty("error");
  });

  it("en el alta, familia y grupo son opcionales pero deben ser identificadores", () => {
    expect(leerAltaAlumno(formulario({ nombres: "Ana", apellidos: "Paz", categoria, familia: "", grupo: "" }))).toEqual({
      datos: { nombres: "Ana", apellidos: "Paz", categoriaId: categoria, familiaId: null, grupoId: null },
    });
    expect(leerAltaAlumno(formulario({ nombres: "Ana", apellidos: "Paz", categoria, familia }))).toHaveProperty("datos.familiaId", familia);
    expect(leerAltaAlumno(formulario({ nombres: "Ana", apellidos: "Paz", categoria, grupo: "1 or 1=1" }))).toEqual({
      campo: "grupo",
      error: "Elige un grupo de la lista.",
    });
  });
});

describe("organización", () => {
  it("lee una categoría nueva con orden", () => {
    expect(leerCategoria(formulario({ id: "", nombre: "Sub 9", orden: "5" }))).toEqual({ datos: { id: null, nombre: "Sub 9", orden: 5 } });
  });

  it.each(["-1", "1.5", "abc", "1000"])("rechaza el orden %s", (orden) => {
    expect(leerCategoria(formulario({ nombre: "Sub 9", orden }))).toHaveProperty("error");
  });

  it("exige categoría para el grupo", () => {
    expect(leerGrupo(formulario({ nombre: "Sub 12 C" }))).toEqual({ campo: "categoria", error: "Elige una categoría." });
  });
});

describe("mensajes de error", () => {
  it("muestra las reglas de negocio y oculta detalles técnicos", () => {
    expect(mensajeDeError({ code: "P0001", message: "El alumno ya está en ese grupo." })).toBe("El alumno ya está en ese grupo.");
    expect(mensajeDeError({ code: "42501", message: "permission denied for table alumnos" })).not.toContain("alumnos");
    expect(mensajeDeError({ code: "23505", message: "duplicate key value violates unique constraint" })).not.toContain("constraint");
  });
});

describe("vigencia y fechas", () => {
  const ahora = new Date("2026-12-09T12:00:00Z");
  it("aplica inicio y fin", () => {
    expect(estaVigente("2026-12-01T00:00:00Z", null, ahora)).toBe(true);
    expect(estaVigente("2026-12-10T00:00:00Z", null, ahora)).toBe(false);
    expect(estaVigente("2026-12-01T00:00:00Z", "2026-12-09T12:00:00Z", ahora)).toBe(false);
    expect(estaVigente("2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z", ahora)).toBe(true);
  });

  it("muestra la hora de México", () => {
    expect(formatearFecha("2026-12-09T03:30:00Z")).toMatch(/8 dic.* 2026.*22:30/);
  });
});
