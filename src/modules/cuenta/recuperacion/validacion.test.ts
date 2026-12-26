import { describe, expect, it } from "vitest";
import { destinoPorRol, leerCorreo, leerNuevaContrasena, origenPermitido } from "./validacion";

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

  it("solo vuelve a un origen permitido", () => {
    expect(origenPermitido({ URL_APLICACION: "https://club.example/ruta" }, "otro.example", "https")).toBe("https://club.example");
    expect(origenPermitido({ URL_APLICACION: "http://club.example" }, null, null)).toBeNull();
    expect(origenPermitido({ URL_APLICACION: "no es url" }, null, null)).toBeNull();
    expect(origenPermitido({ URL_APLICACION: "ftp://localhost" }, null, null)).toBeNull();
    expect(origenPermitido({ URL_APLICACION: "https://usuario:clave@club.example" }, null, null)).toBeNull();
    expect(origenPermitido({}, "127.0.0.1:3100", null)).toBe("http://127.0.0.1:3100");
    expect(origenPermitido({}, "localhost:3000", "https")).toBe("https://localhost:3000");
    expect(origenPermitido({}, "atacante.example", "https")).toBeNull();
    expect(origenPermitido({}, "127.0.0.1@atacante.example", null)).toBeNull();
  });

  it("devuelve a cada cuenta a su espacio", () => {
    expect(destinoPorRol({ administrador: true, entrenador: true })).toBe("/admin/alumnos");
    expect(destinoPorRol({ administrador: false, entrenador: true })).toBe("/entrenador/calendario");
    expect(destinoPorRol({ administrador: false, entrenador: false })).toBe("/familia/inicio");
  });
});
