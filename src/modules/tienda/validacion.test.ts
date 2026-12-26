import { describe, expect, it } from "vitest";
import { leerAjuste, leerCarrito, leerDiasReserva, leerProducto, leerVariante, numeroPedido, textoCarrito } from "./validacion";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  return form;
}

describe("tienda: cantidades y carrito", () => {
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
    expect(leerVariante(formulario({ nombre: "Talla M", precio: "25", existencias: "3" }), true)).toEqual({ datos: { nombre: "Talla M", precio: 2500, existencias: 3, sku: null } });
    expect(leerVariante(formulario({ nombre: "Talla M", precio: "25.50" }), false)).toEqual({ datos: { nombre: "Talla M", precio: 2550, existencias: null, sku: null } });
    expect(leerVariante(formulario({ nombre: "Talla M", precio: "25", existencias: "-1" }), true)).toHaveProperty("error");
    expect(leerVariante(formulario({ nombre: "", precio: "25" }), false)).toEqual({ error: "Escribe la talla, color o presentación." });
    expect(leerAjuste(formulario({ cantidad: "-2", motivo: "Prenda dañada", clave: a }))).toEqual({ datos: { cantidad: -2, motivo: "Prenda dañada", clave: a } });
    expect(leerAjuste(formulario({ cantidad: "0", motivo: "x", clave: a }))).toHaveProperty("error");
    expect(leerVariante(formulario({ nombre: "M", precio: "25", sku: "cas-m.01" }), false)).toMatchObject({ datos: { sku: "CAS-M.01" } });
    expect(leerVariante(formulario({ nombre: "M", precio: "25", sku: "con espacio" }), false)).toHaveProperty("error");
    expect(leerProducto(formulario({ nombre: "Casco", marca: "  Fox  ", categoria: a }))).toEqual({ datos: { nombre: "Casco", descripcion: null, marca: "Fox", categoria: a } });
    expect(leerProducto(formulario({ nombre: "Casco", categoria: "x" }))).toHaveProperty("error");
    expect(leerDiasReserva(formulario({ dias: "31" }))).toEqual({ error: "La reserva dura entre 1 y 30 días." });
    expect(numeroPedido(42)).toBe("P-000042");
  });
});
