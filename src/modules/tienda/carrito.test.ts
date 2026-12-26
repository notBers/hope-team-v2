import { describe, expect, it } from "vitest";
import { agregarAlCarrito, crearAlmacen, leerGuardado, ponerCantidad } from "./carrito";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";

describe("carrito", () => {
  it("descarta lo manipulado", () => {
    expect(leerGuardado("no es json")).toEqual([]);
    expect(leerGuardado('{"a":1}')).toEqual([]);
    expect(leerGuardado(JSON.stringify([null, { variante: "x", cantidad: 1 }, { variante: a, cantidad: 0 }, { variante: b, cantidad: 99 }]))).toEqual([{ variante: b, cantidad: 20 }]);
  });

  it("suma, respeta lo disponible y quita con cero", () => {
    let l = agregarAlCarrito([], a, 2, 3);
    l = agregarAlCarrito(l, a, 5, 3);
    expect(l).toEqual([{ variante: a, cantidad: 3 }]);
    expect(agregarAlCarrito(l, b, 1, 0)).toEqual(l);
    expect(ponerCantidad(l, a, 0)).toEqual([]);
  });

  it("persiste por clave y sigue en memoria si el almacenamiento falla", () => {
    const datos = new Map<string, string>();
    const bueno = crearAlmacen("k", () => ({ getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => void datos.set(k, v) }));
    bueno.guardar([{ variante: a, cantidad: 1 }]);
    expect(leerGuardado(datos.get("k")!)).toHaveLength(1);
    expect(bueno.leer()).toBe(bueno.leer());
    const roto = crearAlmacen("k", () => {
      throw new Error("bloqueado");
    });
    expect(roto.leer()).toEqual([]);
    roto.guardar([{ variante: b, cantidad: 2 }]);
    expect(roto.leer()).toEqual([{ variante: b, cantidad: 2 }]);
  });
});
