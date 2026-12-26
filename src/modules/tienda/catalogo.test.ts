import { describe, expect, it } from "vitest";
import { armarCatalogo, filtrarCatalogo, marcasDe, textoDisponible } from "./catalogo";
import type { Producto, Variante } from "./datos";

const variante = (id: string, precio: number): Variante => ({ id, producto_id: "p", nombre: id, precio_centavos: precio, existencias: 9, archivado_en: null, sku: `SKU-${id}`, minimo: 2 });
const producto = (id: string, nombre: string, variantes: Variante[], extra: Partial<Producto> = {}): Producto => ({
  id,
  nombre,
  descripcion: null,
  imagen_ruta: null,
  archivado_en: null,
  marca: null,
  categoria_id: null,
  creado_en: "2026-01-01",
  variantes,
  ...extra,
});

describe("catálogo", () => {
  const catalogo = armarCatalogo(
    [
      producto("1", "Casco Enduro", [variante("m", 200000), variante("g", 250000)], { marca: "Fox", categoria_id: "c" }),
      producto("2", "Guantes", [variante("u", 50000)], { marca: "Alpine", creado_en: "2026-02-01" }),
      producto("3", "Sin variantes", []),
    ],
    new Map([
      ["m", 0],
      ["g", 2],
      ["u", 0],
    ]),
    [{ id: "c", nombre: "Protección", orden: 1 }],
  );

  it("calcula precio desde lo que sí hay y el estado", () => {
    expect(catalogo).toHaveLength(2);
    expect(catalogo[0]).toMatchObject({ desde: 250000, existencia: "ultimas", categoria: "Protección" });
    expect(catalogo[1].existencia).toBe("agotado");
    expect(textoDisponible(1)).toBe("Última pieza");
  });

  it("filtra por texto sin acentos, marca y categoría, y deja lo agotado al final", () => {
    const todo = { q: "", categoria: null, marca: null, orden: "novedades" as const };
    expect(filtrarCatalogo(catalogo, todo).map((p) => p.id)).toEqual(["1", "2"]);
    expect(filtrarCatalogo(catalogo, { ...todo, q: "proteccion sku-g" }).map((p) => p.id)).toEqual(["1"]);
    expect(filtrarCatalogo(catalogo, { ...todo, marca: "Alpine" }).map((p) => p.id)).toEqual(["2"]);
    expect(filtrarCatalogo(catalogo, { ...todo, orden: "precio_menor" }).map((p) => p.id)).toEqual(["2", "1"]);
    expect(marcasDe(catalogo)).toEqual(["Alpine", "Fox"]);
  });
});
