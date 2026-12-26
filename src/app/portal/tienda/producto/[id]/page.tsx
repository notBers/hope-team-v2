import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { esUuid } from "../../../../../modules/academia/admin/validacion";
import { exigirSesionFamiliar } from "../../../../../modules/cuenta/sesion";
import { armarCatalogo } from "../../../../../modules/tienda/catalogo";
import { disponibles, listarCategorias, obtenerProducto } from "../../../../../modules/tienda/datos";
import { EnlaceCarrito } from "../../../../../modules/tienda/ui/enlace-carrito";
import { FotoProducto } from "../../../../../modules/tienda/ui/marcador";
import { SelectorVariante } from "../../../../../modules/tienda/ui/selector-variante";

export const metadata: Metadata = { title: "Producto" };

export default async function ProductoPage({ params }: PageProps<"/portal/tienda/producto/[id]">) {
  const { id } = await params;
  const { supabase, user } = await exigirSesionFamiliar(`/portal/tienda/producto/${id}`);
  if (!esUuid(id)) notFound();
  const [producto, categorias] = await Promise.all([obtenerProducto(supabase, id), listarCategorias(supabase)]);
  if (!producto) notFound();
  const disponible = await disponibles(
    supabase,
    producto.variantes.filter((v) => v.archivado_en === null).map((v) => v.id),
  );
  const [p] = armarCatalogo([producto], disponible, categorias);
  if (!p) notFound();

  return (
    <main className="shell admin-page tnd">
      <div className="encabezado">
        <Link className="back-link" href={p.categoriaId ? `/portal/tienda?categoria=${p.categoriaId}` : "/portal/tienda"}>
          {p.categoria ?? "Tienda"}
        </Link>
        <EnlaceCarrito cuenta={user.id} />
      </div>
      <article className="tnd-ficha">
        <FotoProducto id={p.id} nombre={p.nombre} categoria={p.categoria} conFoto={p.conFoto} grande />
        <div className="tnd-ficha-datos">
          {p.marca ? <p className="tnd-marca">{p.marca}</p> : null}
          <h1>{p.nombre}</h1>
          <SelectorVariante cuenta={user.id} variantes={p.variantes} />
          {p.descripcion ? <p className="tnd-descripcion">{p.descripcion}</p> : null}
          <p className="field-help">Recoges en el taller. El cargo se paga a Tienda y taller.</p>
        </div>
      </article>
    </main>
  );
}
