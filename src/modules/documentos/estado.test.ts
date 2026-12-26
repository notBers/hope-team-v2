import { describe, expect, it } from "vitest";
import { admiteSubida, describirResumen, describirResumenBreve, resumirDocumentos } from "./estado";

describe("estado de los documentos", () => {
  it("permite subir o sustituir mientras no esté aprobado", () => {
    expect(admiteSubida(null)).toBe(true);
    expect(admiteSubida("pendiente")).toBe(true);
    expect(admiteSubida("observada")).toBe(true);
    expect(admiteSubida("aprobada")).toBe(false);
  });

  it("resume los documentos de un alumno empezando por lo que requiere acción", () => {
    expect(describirResumen(resumirDocumentos(["observada", null, "pendiente", "aprobada", "aprobada"]))).toBe(
      "Documentos: 1 con corrección pedida · 1 por subir · 1 en revisión · 2 aprobados.",
    );
    expect(describirResumen(resumirDocumentos([null, null, null]))).toBe("Documentos: 3 por subir.");
    expect(describirResumen(resumirDocumentos([]))).toBe("Sin documentos solicitados.");
  });

  it("en la ficha del alumno omite el prefijo que ya da el título", () => {
    expect(describirResumenBreve(resumirDocumentos(["observada", "aprobada"]))).toBe("1 con corrección pedida · 1 aprobado.");
    expect(describirResumenBreve(resumirDocumentos([null, null, null]))).toBe("3 por subir.");
    expect(describirResumenBreve(resumirDocumentos([]))).toBe("Sin documentos solicitados.");
  });
});
