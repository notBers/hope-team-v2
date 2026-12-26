import type { Metadata } from "next";
import Link from "next/link";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../../modules/areas/areas";
import { disponibles, historialInventario, listarProductos, type TipoMovimiento } from "../../../../../modules/tienda/datos";
import { textoMovimientoInventario } from "../../../../../modules/tienda/textos";
import { PestanasTienda } from "../../../../../modules/tienda/ui/pestanas-admin";
import { Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { construirRuta, leerPagina, TAMANO_PAGINA, valor } from "../../../../../shared/listados";

export const metadata: Metadata = { title: "Inventario" };

export default async function InventarioPage({ searchParams }: PageProps<"/admin/tienda/inventario">) {
  const { supabase } = await exigirArea("/admin/tienda/inventario", "tienda");
  const p = await searchParams;
  const tipos = Object.keys(textoMovimientoInventario) as TipoMovimiento[];
  const tipo = tipos.find((t) => t === valor(p, "tipo")) ?? null;
  const pagina = leerPagina(valor(p, "pagina"));
  const [productos, movimientos] = await Promise.all([
    listarProductos(supabase),
    historialInventario(supabase, { tipo, desde: (pagina - 1) * TAMANO_PAGINA, tamano: TAMANO_PAGINA }),
  ]);
  const variantes = productos.flatMap((x) => x.variantes.filter((v) => v.archivado_en === null).map((v) => ({ x, v })));
  const disponible = await disponibles(
    supabase,
    variantes.map(({ v }) => v.id),
  );
  const bajos = variantes
    .filter(({ v }) => (disponible.get(v.id) ?? 0) <= v.minimo)
    .sort((a, b) => (disponible.get(a.v.id) ?? 0) - (disponible.get(b.v.id) ?? 0));

  return (
    <main className="shell admin-page tnd">
      <h1>Inventario</h1>
      <PestanasTienda actual="/admin/tienda/inventario" />

      <section aria-labelledby="bajo-titulo">
        <h2 id="bajo-titulo">Inventario bajo</h2>
        {bajos.length === 0 ? (
          <p className="empty-note">Todo está arriba de su mínimo.</p>
        ) : (
          <table className="admin-table" aria-label="Variantes en su mínimo">
            <thead>
              <tr>
                <th scope="col">Producto</th>
                <th scope="col">SKU</th>
                <th scope="col" className="importe">
                  Disponibles
                </th>
                <th scope="col" className="importe">
                  Mínimo
                </th>
              </tr>
            </thead>
            <tbody>
              {bajos.map(({ x, v }) => (
                <tr key={v.id}>
                  <th scope="row">
                    <Link href={`/admin/tienda/productos/${x.id}`}>
                      {x.nombre} · {v.nombre}
                    </Link>
                  </th>
                  <td data-etiqueta="SKU">{v.sku ?? "Sin SKU"}</td>
                  <td data-etiqueta="Disponibles" className="importe">
                    {disponible.get(v.id) ?? 0}
                  </td>
                  <td data-etiqueta="Mínimo" className="importe">
                    {v.minimo}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="admin-block" aria-labelledby="movimientos-titulo">
        <h2 id="movimientos-titulo">Movimientos</h2>
        <nav className="admin-tabs" aria-label="Tipo de movimiento">
          <Link href="/admin/tienda/inventario" aria-current={!tipo ? "page" : undefined}>
            Todos
          </Link>
          {tipos.map((t) => (
            <Link key={t} href={construirRuta("/admin/tienda/inventario", { tipo: t })} aria-current={tipo === t ? "page" : undefined}>
              {textoMovimientoInventario[t]}
            </Link>
          ))}
        </nav>
        <ResumenResultados total={movimientos.total} pagina={pagina} unidad={["movimiento", "movimientos"]} />
        {movimientos.filas.length === 0 ? (
          <p className="empty-note">No hay movimientos de este tipo.</p>
        ) : (
          <ul className="tnd-filas" aria-label="Movimientos de inventario">
            {movimientos.filas.map((m) => (
              <li key={m.id}>
                <div>
                  <span>
                    <Link href={`/admin/tienda/productos/${m.variante.producto.id}`}>
                      {m.variante.producto.nombre} · {m.variante.nombre}
                    </Link>
                    <span className="tenue">
                      {formatearFecha(m.creado_en)}
                      {m.motivo ? ` · ${m.motivo}` : ""}
                    </span>
                  </span>
                  <span>
                    {textoMovimientoInventario[m.tipo]}
                    {m.voucher_id ? (
                      <>
                        {" · "}
                        <Link className="enlace" href={`/admin/taller/${m.voucher_id}`}>
                          ver voucher
                        </Link>
                      </>
                    ) : null}
                    {m.pedido_id ? (
                      <>
                        {" · "}
                        <Link className="enlace" href={`/admin/tienda/pedidos/${m.pedido_id}`}>
                          ver pedido
                        </Link>
                      </>
                    ) : null}
                  </span>
                  <span className="importe cifra">
                    {m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad} · quedan {m.existencias_despues}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Paginacion total={movimientos.total} pagina={pagina} enlace={(n) => construirRuta("/admin/tienda/inventario", { tipo, pagina: n })} etiqueta="Páginas de movimientos" />
      </section>
    </main>
  );
}
