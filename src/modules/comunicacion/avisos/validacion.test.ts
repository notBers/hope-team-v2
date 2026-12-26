import { describe, expect, it } from "vitest";
import { leerAudiencia, leerAviso, leerPublicacion, limpiarCuerpo, valorAudiencia } from "./validacion";

const id = "9a000000-0000-4000-8000-000000000001";
const grupo = "e0000000-0000-4000-8000-000000000002";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(campos)) form.set(clave, valor);
  return form;
}

describe("audiencia", () => {
  it("lee toda la academia y una audiencia con identificador", () => {
    expect(leerAudiencia("academia")).toEqual({ datos: { audiencia: "academia", audienciaId: null } });
    expect(leerAudiencia(`grupo:${grupo}`)).toEqual({ datos: { audiencia: "grupo", audienciaId: grupo } });
    expect(leerAudiencia(valorAudiencia("familia", grupo))).toEqual({ datos: { audiencia: "familia", audienciaId: grupo } });
  });

  it("rechaza tipos desconocidos o identificadores inválidos", () => {
    for (const valor of ["", "todos", "grupo:", "grupo:123", `alumno:${grupo}`, `grupo:${grupo}:extra`, null]) {
      expect(leerAudiencia(valor)).toEqual({ error: "Elige a quién va dirigido el aviso." });
    }
  });
});

describe("texto del aviso", () => {
  it("conserva los párrafos y quita espacios sobrantes", () => {
    expect(limpiarCuerpo("  Hola  \r\n\r\nLleven agua.  \n\n")).toBe("Hola\n\nLleven agua.");
  });

  it("lee un borrador completo", () => {
    const leido = leerAviso(formulario({ id, version: "0", titulo: "  Cambio   de cancha ", cuerpo: "Texto", audiencia: `grupo:${grupo}` }));
    expect(leido).toEqual({ datos: { id, version: 0, titulo: "Cambio de cancha", cuerpo: "Texto", audiencia: "grupo", audienciaId: grupo } });
  });

  it("exige título, texto y una versión válida", () => {
    const base = { id, version: "1", titulo: "Hola", cuerpo: "Texto", audiencia: "academia" };
    expect(leerAviso(formulario({ ...base, titulo: " " }))).toEqual({ error: "Escribe el título del aviso." });
    expect(leerAviso(formulario({ ...base, cuerpo: " \n " }))).toEqual({ error: "Escribe el texto del aviso." });
    expect(leerAviso(formulario({ ...base, titulo: "x".repeat(121) }))).toEqual({ error: "Usa como máximo 120 caracteres en el título." });
    expect(leerAviso(formulario({ ...base, cuerpo: "x".repeat(4001) }))).toEqual({ error: "Usa como máximo 4000 caracteres en el texto del aviso." });
    expect(leerAviso(formulario({ ...base, version: "-1" }))).toEqual({ error: "Recarga la página y vuelve a intentarlo." });
    expect(leerAviso(formulario({ ...base, id: "x" }))).toEqual({ error: "Recarga la página y vuelve a intentarlo." });
  });
});

describe("publicación", () => {
  it("exige la confirmación y los destinatarios de la vista previa", () => {
    expect(leerPublicacion(formulario({ version: "2", destinatarios: `${id},${grupo}`, confirmar: "si" }))).toEqual({ datos: { version: 2, destinatarios: [id, grupo] } });
    expect(leerPublicacion(formulario({ version: "2", destinatarios: `${id},${grupo}` }))).toEqual({
      error: "Confirma que revisaste el texto y los destinatarios.",
    });
    expect(leerPublicacion(formulario({ version: "2", destinatarios: "", confirmar: "si" }))).toEqual({
      error: "Este aviso no llega a ninguna familia. Elige otra audiencia.",
    });
  });
});
