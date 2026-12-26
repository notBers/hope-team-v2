import { describe, expect, it } from "vitest";
import { destinoSeguro, siguienteValido, validarCredenciales } from "./credenciales";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(campos)) form.set(clave, valor);
  return form;
}

describe("validación del acceso", () => {
  it("acepta correo completo y contraseña, recortando espacios del correo", () => {
    expect(validarCredenciales(formulario({ email: " rider@ejemplo.test ", password: "x" }))).toEqual({ datos: { email: "rider@ejemplo.test", password: "x" } });
  });
  it("explica cómo corregir un correo incompleto y una contraseña vacía", () => {
    expect(validarCredenciales(formulario({ email: "nombre@", password: "" }))).toEqual({
      errores: { email: "Escribe una dirección de correo completa.", password: "Escribe tu contraseña." },
    });
  });
});

describe("destino tras el acceso", () => {
  it("conserva la ruta si el rol la permite", () => {
    expect(destinoSeguro("/admin/pagos", ["admin"])).toBe("/admin/pagos");
    expect(destinoSeguro("/portal/taller", ["entrenador", "portal"])).toBe("/portal/taller");
  });
  it("lleva al inicio del rol si la ruta es de otro espacio", () => {
    expect(destinoSeguro("/admin/pagos", ["portal"])).toBe("/portal/inicio");
    expect(destinoSeguro("/portal/inicio", ["mecanico"])).toBe("/mecanico");
  });
  it.each([undefined, "", "https://otro.test/admin", "//otro.test/admin", "/admin/../portal", "/admin?x=1", "/adminX", "/admin/"])("descarta %s", (ruta) => {
    expect(destinoSeguro(ruta, ["admin"])).toBe("/admin");
    expect(siguienteValido(ruta)).toBe("");
  });
});
