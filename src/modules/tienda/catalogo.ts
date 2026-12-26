import { normalizarBusqueda } from "../../shared/listados";
import type { Categoria, Producto } from "./datos";

// Catálogo tal como lo ve quien compra: solo variantes a la venta, con lo
// disponible que calculó la base.

export const pocasPiezas = 3;

export const ordenes = [
  { valor: "novedades", texto: "Novedades" },
  { valor: "precio_menor", texto: "Precio: menor a mayor" },
  { valor: "precio_mayor", texto: "Precio: mayor a menor" },
  { valor: "nombre", texto: "Nombre" },
] as const;
export type Orden = (typeof ordenes)[number]["valor"];

export type Existencia = "agotado" | "ultimas" | "disponible";

export type VarianteCatalogo = { id: string; nombre: string; sku: string | null; precio: number; disponible: number };

export type ProductoCatalogo = {
  id: string;
  nombre: string;
  descripcion: string | null;
  marca: string | null;
  categoriaId: string | null;
  categoria: string | null;
  conFoto: boolean;
  creado: string;
  variantes: VarianteCatalogo[];
  desde: number;
  variosPrecios: boolean;
  disponible: number;
  existencia: Existencia;
};

export function estadoExistencia(disponible: number): Existencia {
  if (disponible <= 0) return "agotado";
  return disponible <= pocasPiezas ? "ultimas" : "disponible";
}

export function textoDisponible(disponible: number): string {
  if (disponible <= 0) return "Agotado";
  if (disponible === 1) return "Última pieza";
  return disponible <= pocasPiezas ? `Últimas ${disponible} piezas` : `${disponible} disponibles`;
}

export function armarCatalogo(productos: Producto[], disponibles: Map<string, number>, categorias: Categoria[]): ProductoCatalogo[] {
  const nombres = new Map(categorias.map((c) => [c.id, c.nombre]));
  return productos.flatMap((p) => {
    const variantes = p.variantes
      .filter((v) => v.archivado_en === null)
      .map((v) => ({ id: v.id, nombre: v.nombre, sku: v.sku, precio: v.precio_centavos, disponible: Math.max(0, disponibles.get(v.id) ?? 0) }));
    if (p.archivado_en !== null || variantes.length === 0) return [];
    const conPiezas = variantes.filter((v) => v.disponible > 0);
    const precios = (conPiezas.length > 0 ? conPiezas : variantes).map((v) => v.precio);
    const disponible = variantes.reduce((t, v) => t + v.disponible, 0);
    return [
      {
        id: p.id,
        nombre: p.nombre,
        descripcion: p.descripcion,
        marca: p.marca,
        categoriaId: p.categoria_id,
        categoria: p.categoria_id ? (nombres.get(p.categoria_id) ?? null) : null,
        conFoto: p.imagen_ruta !== null,
        creado: p.creado_en,
        variantes,
        desde: Math.min(...precios),
        variosPrecios: new Set(precios).size > 1,
        disponible,
        existencia: estadoExistencia(disponible),
      },
    ];
  });
}

export type FiltroCatalogo = { q: string; categoria: string | null; marca: string | null; orden: Orden };

export function marcasDe(catalogo: ProductoCatalogo[]): string[] {
  return [...new Set(catalogo.map((p) => p.marca).filter((m): m is string => !!m))].sort((a, b) => a.localeCompare(b, "es"));
}

export function filtrarCatalogo(catalogo: ProductoCatalogo[], f: FiltroCatalogo): ProductoCatalogo[] {
  const palabras = normalizarBusqueda(f.q).split(" ").filter(Boolean);
  const porNombre = (a: ProductoCatalogo, b: ProductoCatalogo) => a.nombre.localeCompare(b.nombre, "es");
  const comparar: Record<Orden, (a: ProductoCatalogo, b: ProductoCatalogo) => number> = {
    // Lo agotado va al final; lo demás, por fecha de alta.
    novedades: (a, b) => Number(a.disponible === 0) - Number(b.disponible === 0) || b.creado.localeCompare(a.creado) || porNombre(a, b),
    precio_menor: (a, b) => a.desde - b.desde || porNombre(a, b),
    precio_mayor: (a, b) => b.desde - a.desde || porNombre(a, b),
    nombre: porNombre,
  };
  return catalogo
    .filter((p) => {
      if (f.categoria && p.categoriaId !== f.categoria) return false;
      if (f.marca && p.marca !== f.marca) return false;
      if (palabras.length === 0) return true;
      const texto = normalizarBusqueda([p.nombre, p.marca, p.categoria, p.descripcion, ...p.variantes.map((v) => v.sku)].filter(Boolean).join(" "));
      return palabras.every((palabra) => texto.includes(palabra));
    })
    .sort(comparar[f.orden]);
}
