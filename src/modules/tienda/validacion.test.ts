import { describe, expect, it } from "vitest";
import { leerAjuste, leerCantidades, leerCarrito, leerDiasReserva, leerVariante, numeroPedido, textoCarrito } from "./validacion";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  return form;
}

describe("tienda: cantidades y carrito", () => {
  it("toma solo las cantidades mayores que cero", () => {
    expect(leerCantidades(formulario({ [`cantidad-${b}`]: "2", [`cantidad-${a}`]: "0", otro: "x" }))).toEqual({ datos: [{ variante: b, cantidad: 2 }] });
    expect(leerCantidades(formulario({ [`cantidad-${a}`]: "" }))).toEqual({ error: "Elige al menos un producto." });
    expect(leerCantidades(formulario({ [`cantidad-${a}`]: "21" }))).toEqual({ error: "Elige entre 1 y 20 unidades de cada producto." });
    expect(leerCantidades(formulario({ "cantidad-no-uuid": "1" }))).toEqual({ error: "El pedido no es válido. Recarga la página." });
  });

  it("el carrito de la URL va y vuelve ordenado y rechaza lo manipulado", () => {
    const texto = textoCarrito([
      { variante: b, cantidad: 1 },
      { variante: a, cantidad: 3 },
    ]);
    expect(texto).toBe(`${a}:3,${b}:1`);
    expect(leerCarrito(texto)).toEqual([
      { variante: a, cantidad: 3 },
      { variante: b, cantidad: 1 },
    ]);
    expect(leerCarrito(`${a}:1,${a}:2`)).toBeNull();
    expect(leerCarrito(`${a}:0`)).toBeNull();
    expect(leerCarrito(`${a}:21`)).toBeNull();
    expect(leerCarrito(`${a}:1:2`)).toBeNull();
    expect(leerCarrito("")).toBeNull();
    expect(leerCarrito(undefined)).toBeNull();
  });
});

describe("tienda: administración", () => {
  it("valida precio, existencias, ajustes y días de reserva", () => {
    expect(leerVariante(formulario({ nombre: "Talla M", precio: "25", existencias: "3" }), true)).toEqual({ datos: { nombre: "Talla M", precio: 2500, existencias: 3 } });
    expect(leerVariante(formulario({ nombre: "Talla M", precio: "25.50" }), false)).toEqual({ datos: { nombre: "Talla M", precio: 2550, existencias: null } });
    expect(leerVariante(formulario({ nombre: "Talla M", precio: "25", existencias: "-1" }), true)).toHaveProperty("error");
    expect(leerVariante(formulario({ nombre: "", precio: "25" }), false)).toEqual({ error: "Escribe la talla, color o presentación." });
    expect(leerAjuste(formulario({ cantidad: "-2", motivo: "Prenda dañada", clave: a }))).toEqual({ datos: { cantidad: -2, motivo: "Prenda dañada", clave: a } });
    expect(leerAjuste(formulario({ cantidad: "0", motivo: "x", clave: a }))).toHaveProperty("error");
    expect(leerDiasReserva(formulario({ dias: "31" }))).toEqual({ error: "La reserva dura entre 1 y 30 días." });
    expect(numeroPedido(42)).toBe("P-000042");
  });
});
