import { describe, expect, it } from "vitest";
import {
  destinoAdministracion,
  destinoAdministracionSeguro,
  destinoPredeterminado,
  destinoSeguro,
  validarCredenciales,
} from "./credenciales";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(campos)) form.set(clave, valor);
  return form;
}

describe("validación del acceso", () => {
  it("acepta correo completo y contraseña, recortando espacios del correo", () => {
    expect(validarCredenciales(formulario({ email: " familia@ejemplo.test ", password: "x" }))).toEqual({
      datos: { email: "familia@ejemplo.test", password: "x" },
    });
  });

  it("explica cómo corregir un correo incompleto y una contraseña vacía", () => {
    expect(validarCredenciales(formulario({ email: "nombre@", password: "" }))).toEqual({
      errores: { email: "Escribe una dirección de correo completa.", password: "Escribe tu contraseña." },
    });
  });

  it("trata campos ausentes como vacíos", () => {
    expect(validarCredenciales(new FormData())).toHaveProperty("errores.email");
  });
});

describe("destino tras el acceso", () => {
  it.each(["/familia/inicio", "/familia/alumnos/a0000000-0000-4000-8000-0000000000a1"])("conserva %s", (ruta) => {
    expect(destinoSeguro(ruta)).toBe(ruta);
  });

  it.each([undefined, "", "https://otro.test/familia", "//otro.test/familia", "/familia/../acceso", "/admin", "/familiaX", "/familia?x=1"])(
    "descarta %s",
    (ruta) => {
      expect(destinoSeguro(ruta)).toBe(destinoPredeterminado);
    },
  );
});

describe("destino tras el acceso administrativo", () => {
  it.each(["/admin", "/admin/alumnos", "/admin/alumnos/a0000000-0000-4000-8000-0000000000a1", "/admin/organizacion"])("conserva %s", (ruta) => {
    expect(destinoAdministracionSeguro(ruta)).toBe(ruta);
  });

  it.each([undefined, "", "/admin/acceso", "/admin/acceso/x", "/familia/inicio", "//otro.test/admin", "/admin/../familia", "/admin?x=1", "/adminX", "/admin/"])(
    "descarta %s",
    (ruta) => {
      expect(destinoAdministracionSeguro(ruta)).toBe(destinoAdministracion);
    },
  );
});
