import { describe, expect, it } from "vitest";
import { destinoPorRol, leerCorreo, leerNuevaContrasena } from "./validacion";

const form = (datos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(datos)) f.set(k, v);
  return f;
};

describe("recuperación de contraseña", () => {
  it("valida el correo sin decir si existe", () => {
    expect(leerCorreo(form({ email: " ana@ejemplo.test " }))).toEqual({ email: "ana@ejemplo.test" });
    expect(leerCorreo(form({ email: "ana@" }))).toEqual({ error: "Escribe una dirección de correo completa." });
  });

  it("exige longitud y confirmación de la contraseña nueva", () => {
    expect(leerNuevaContrasena(form({ password: "corta", confirmacion: "corta" }))).toEqual({ errores: { password: "Usa al menos 8 caracteres." } });
    expect(leerNuevaContrasena(form({ password: "x".repeat(73), confirmacion: "" }))).toEqual({ errores: { password: "Usa como máximo 72 caracteres." } });
    expect(leerNuevaContrasena(form({ password: "        ", confirmacion: "        " }))).toEqual({ errores: { password: "La contraseña no puede ser solo espacios." } });
    expect(leerNuevaContrasena(form({ password: "una frase larga", confirmacion: "otra" }))).toEqual({ errores: { confirmacion: "Las dos contraseñas no coinciden." } });
    expect(leerNuevaContrasena(form({ password: "una frase larga", confirmacion: "una frase larga" }))).toEqual({ password: "una frase larga" });
  });

  it("aplica el límite real de bcrypt a contraseñas multibyte", () => {
    const password = "á".repeat(36);
    expect(leerNuevaContrasena(form({ password, confirmacion: password }))).toEqual({ password });
    const demasiadoLarga = password + "a";
    expect(leerNuevaContrasena(form({ password: demasiadoLarga, confirmacion: demasiadoLarga }))).toEqual({
      errores: { password: "Acorta la contraseña si usas emojis o caracteres especiales." },
    });
  });

  it("devuelve a cada cuenta a su espacio", () => {
    expect(destinoPorRol({ administrador: true, entrenador: true })).toBe("/admin/alumnos");
    expect(destinoPorRol({ administrador: false, entrenador: true })).toBe("/entrenador/calendario");
    expect(destinoPorRol({ administrador: false, entrenador: false })).toBe("/portal/inicio");
  });
});
