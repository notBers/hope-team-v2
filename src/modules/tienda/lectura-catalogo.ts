import type { SupabaseClient } from "@supabase/supabase-js";
import { armarCatalogo } from "./catalogo";
import { disponibles, listarCategorias, listarProductos } from "./datos";

export async function leerCatalogo(supabase: SupabaseClient) {
  const [productos, categorias] = await Promise.all([listarProductos(supabase), listarCategorias(supabase)]);
  const disponible = await disponibles(
    supabase,
    productos.flatMap((p) => p.variantes.filter((v) => v.archivado_en === null).map((v) => v.id)),
  );
  return { catalogo: armarCatalogo(productos, disponible, categorias), categorias };
}
