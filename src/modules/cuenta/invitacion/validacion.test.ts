import { describe, expect, it } from "vitest";
import { enlaceConFormato, estadoInvitacion, validarContrasenaNueva } from "./validacion";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(campos)) form.set(clave, valor);
  return form;
}

describe("enlace de invitación", () => {
  it("acepta 43 caracteres base64url y rechaza otras formas", () => {
    expect(enlaceConFormato("DmsMtqU0xxulJHLgAVWFaLe7W_FQK0sCEyeFRaaDECw")).toBe(true);
    for (const valor of ["", "corto", "DmsMtqU0xxulJHLgAVWFaLe7W_FQK0sCEyeFRaaDEC=", "../../admin", undefined, 43]) {
      expect(enlaceConFormato(valor)).toBe(false);
    }
  });
});

describe("contraseña nueva", () => {
  it("acepta una contraseña de 8 caracteres confirmada", () => {
    expect(validarContrasenaNueva(formulario({ password: "clave-123", confirmacion: "clave-123" }))).toEqual({ datos: { password: "clave-123" } });
  });

  it("explica una contraseña corta, demasiado larga o sin confirmar", () => {
    expect(validarContrasenaNueva(formulario({ password: "corta", confirmacion: "corta" }))).toEqual({ errores: { password: "Usa al menos 8 caracteres." } });
    expect(validarContrasenaNueva(formulario({ password: "ñ".repeat(40), confirmacion: "ñ".repeat(40) }))).toEqual({
      errores: { password: "Usa una contraseña más corta." },
    });
    expect(validarContrasenaNueva(formulario({ password: "clave-123", confirmacion: "clave-124" }))).toEqual({
      errores: { confirmacion: "Las contraseñas no coinciden." },
    });
  });
});

describe("estado de una invitación", () => {
  const ahora = new Date("2026-12-09T12:00:00Z");
  const base = { usada_en: null, cancelada_en: null, caduca_en: "2026-12-16T12:00:00Z" };

  it("distingue vigente, usada, cancelada y caducada", () => {
    expect(estadoInvitacion(base, ahora)).toBe("vigente");
    expect(estadoInvitacion({ ...base, usada_en: "2026-12-10T00:00:00Z" }, ahora)).toBe("usada");
    expect(estadoInvitacion({ ...base, cancelada_en: "2026-12-10T00:00:00Z" }, ahora)).toBe("cancelada");
    expect(estadoInvitacion({ ...base, caduca_en: "2026-12-09T12:00:00Z" }, ahora)).toBe("caducada");
  });
});
