import { describe, expect, it } from "vitest";
import { imagenServicio, leerBandeja, leerSolicitud } from "./reglas";

const id = "11111111-1111-4111-8111-111111111111";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ familia: id, plan: id, clave: id, ...campos })) form.append(k, v);
  return form;
}

describe("servicios", () => {
  it("valida la solicitud", () => {
    expect(leerSolicitud(formulario({}), false)).toEqual({ datos: { familia: id, alumno: null, plan: id, cantidad: 1, fecha: null, nota: null, clave: id } });
    expect(leerSolicitud(formulario({}), true)).toEqual({ error: "Elige para quién es el servicio.", campo: "alumno" });
    expect(leerSolicitud(formulario({ cantidad: "21" }), false)).toHaveProperty("error");
    expect(leerSolicitud(formulario({ cantidad: "2.5" }), false)).toHaveProperty("error");
    expect(leerSolicitud(formulario({ clave: "x" }), false)).toHaveProperty("error");
  });

  it("elige la foto de marca y la bandeja", () => {
    expect(imagenServicio("Pensión de bicicleta")).toBe("/marca/resguardo.jpg");
    expect(imagenServicio("Alimentación en rodada")).toBe("/marca/comida.jpg");
    expect(imagenServicio("Barrita energética")).toBe("/marca/barrita.jpg");
    expect(imagenServicio("Campamento")).toBe("/marca/campamento.jpg");
    expect(leerBandeja(undefined)).toBe("pendientes");
    expect(leerBandeja("aprobadas")).toBe("aprobadas");
  });
});
