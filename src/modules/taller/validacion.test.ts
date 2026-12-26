import { describe, expect, it } from "vitest";
import { leerBici, leerConceptos, leerFecha, leerTexto, leerVersion } from "./validacion";

const id = "11111111-1111-4111-8111-111111111111";
const concepto = { tipo: "mano_obra", descripcion: "Ajuste", variante_id: null, cantidad: 1, precio_centavos: 25000 };

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  return form;
}

describe("taller: validación", () => {
  it("conceptos del presupuesto", () => {
    const json = (x: unknown) => JSON.stringify(x);
    expect(leerConceptos(json([concepto]), true)).toEqual({ datos: [concepto] });
    expect(leerConceptos(json([]), false)).toEqual({ datos: [] });
    expect(leerConceptos(json([]), true)).toHaveProperty("error");
    expect(leerConceptos(json([{ ...concepto, precio_centavos: 0 }]), true)).toHaveProperty("error");
    expect(leerConceptos(json([{ ...concepto, precio_centavos: 10.5 }]), false)).toHaveProperty("error");
    expect(leerConceptos(json([{ ...concepto, cantidad: 101 }]), false)).toHaveProperty("error");
    expect(leerConceptos(json([{ ...concepto, variante_id: id }]), false)).toEqual({ error: "Elige una refacción del inventario." });
    expect(leerConceptos(json(Array.from({ length: 41 }, () => concepto)), false)).toHaveProperty("error");
    expect(leerConceptos("no es json", false)).toHaveProperty("error");
  });

  it("bicicleta, fecha, texto y versión", () => {
    expect(leerBici(formulario({ marca: " Trek ", modelo: "Marlin" }))).toMatchObject({ datos: { marca: "Trek", tipo: "trail" } });
    expect(leerBici(formulario({ modelo: "Marlin" }))).toHaveProperty("error");
    expect(leerBici(formulario({ marca: "Trek", modelo: "M", anio: "99" }))).toHaveProperty("error");
    expect(leerFecha(formulario({ fecha: "2026-02-30" }), "fecha")).toHaveProperty("error");
    expect(leerFecha(formulario({ fecha: "2026-13-01" }), "fecha")).toHaveProperty("error");
    expect(leerFecha(formulario({}), "fecha")).toEqual({ datos: null });
    expect(leerTexto(formulario({ x: "a\r\nb" }), "x", "algo", 10)).toEqual({ datos: "a\nb" });
    expect(leerTexto(formulario({}), "x", "algo", 10, false)).toEqual({ datos: null });
    expect(leerVersion(formulario({ version: "3" }))).toEqual({ datos: 3 });
    expect(leerVersion(formulario({}))).toHaveProperty("error");
  });
});
