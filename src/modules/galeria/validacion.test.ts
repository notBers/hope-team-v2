import { describe, expect, it } from "vitest";
import { esFecha, leerAlbum, leerAudienciaAlbum, leerMotivo, leerPublicacionAlbum } from "./validacion";

const id = "96000000-0000-4000-8000-000000000001";
const otra = "b0000000-0000-4000-8000-0000000000f1";

function form(campos: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [clave, valor] of Object.entries(campos)) for (const v of [valor].flat()) f.append(clave, v);
  return f;
}

describe("álbum", () => {
  it("acepta título, fecha y descripción y limpia espacios", () => {
    expect(leerAlbum(form({ id, version: "0", titulo: "  Torneo   final ", fecha: "2026-12-12", descripcion: " Fotos \r\n\r\n del día  " }))).toEqual({
      datos: { id, version: 0, titulo: "Torneo final", fecha: "2026-12-12", descripcion: "Fotos\n\n del día" },
    });
    expect(leerAlbum(form({ id, version: "1", titulo: "T", fecha: "2026-12-12", descripcion: "  " }))).toMatchObject({ datos: { descripcion: null } });
  });

  it("explica cada dato que falta o no es válido", () => {
    expect(leerAlbum(form({ id: "x", version: "0", titulo: "T", fecha: "2026-12-12" }))).toEqual({ error: "Recarga la página y vuelve a intentarlo." });
    expect(leerAlbum(form({ id, version: "0", titulo: " ", fecha: "2026-12-12" }))).toEqual({ error: "Escribe el título del álbum." });
    expect(leerAlbum(form({ id, version: "0", titulo: "x".repeat(121), fecha: "2026-12-12" }))).toEqual({ error: "Usa como máximo 120 caracteres en el título." });
    expect(leerAlbum(form({ id, version: "0", titulo: "T", fecha: "2026-02-30" }))).toEqual({ error: "Elige la fecha del evento." });
    expect(leerAlbum(form({ id, version: "0", titulo: "T", fecha: "2026-12-12", descripcion: "x".repeat(1001) }))).toEqual({
      error: "Usa como máximo 1000 caracteres en la descripción.",
    });
    expect(esFecha("2028-02-29")).toBe(true);
  });
});

describe("audiencia", () => {
  it("lee todo el equipo, una categoría o cuentas sin repetir", () => {
    expect(leerAudienciaAlbum(form({ version: "2", audiencia: "academia", categoria: id }))).toEqual({ datos: { version: 2, audiencia: "academia", categoria: null, familias: [] } });
    expect(leerAudienciaAlbum(form({ version: "2", audiencia: "categoria", categoria: id }))).toEqual({ datos: { version: 2, audiencia: "categoria", categoria: id, familias: [] } });
    expect(leerAudienciaAlbum(form({ version: "2", audiencia: "familias", familias: [otra, otra] }))).toEqual({
      datos: { version: 2, audiencia: "familias", categoria: null, familias: [otra] },
    });
  });

  it("rechaza una audiencia incompleta", () => {
    expect(leerAudienciaAlbum(form({ version: "2" }))).toEqual({ error: "Elige quién puede ver el álbum." });
    expect(leerAudienciaAlbum(form({ version: "2", audiencia: "categoria" }))).toEqual({ error: "Elige una categoría." });
    expect(leerAudienciaAlbum(form({ version: "2", audiencia: "familias" }))).toEqual({ error: "Elige al menos una cuenta." });
  });
});

describe("publicación y retiro", () => {
  it("exige familias, revisión y autorización de imagen por separado", () => {
    const base = { version: "4", destinatarios: otra };
    expect(leerPublicacionAlbum(form({ ...base, revisado: "si", autorizacion: "si" }))).toEqual({ datos: { version: 4, destinatarios: [otra] } });
    expect(leerPublicacionAlbum(form({ ...base, autorizacion: "si" }))).toEqual({ error: "Confirma que revisaste las fotos y las cuentas." });
    expect(leerPublicacionAlbum(form({ ...base, revisado: "si" }))).toEqual({ error: "Confirma que las fotos cuentan con la autorización de uso de imagen." });
    expect(leerPublicacionAlbum(form({ version: "4", destinatarios: "", revisado: "si", autorizacion: "si" }))).toEqual({
      error: "El álbum no llega a ninguna cuenta. Elige otra audiencia.",
    });
  });

  it("exige un motivo breve", () => {
    expect(leerMotivo(form({ motivo: "  Lo pidió  la familia " }))).toEqual({ datos: "Lo pidió la familia" });
    expect(leerMotivo(form({ motivo: "" }))).toEqual({ error: "Escribe el motivo del retiro." });
    expect(leerMotivo(form({ motivo: "x".repeat(301) }))).toEqual({ error: "Usa como máximo 300 caracteres en el motivo." });
  });
});
