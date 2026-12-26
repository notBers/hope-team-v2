import type { Metadata } from "next";
import Link from "next/link";
import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { listarPedidos } from "../../../../modules/tienda/datos";
import { textoEstadoPedido, textoPagoPedido } from "../../../../modules/tienda/textos";
import { formatMxn } from "../../../../shared/format-mxn";
import { Paginacion, ResumenResultados } from "../../../../shared/listado";
import { construirRuta, leerPagina, TAMANO_PAGINA, valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Mis pedidos" };

export default async function MisPedidosPage({ searchParams }: PageProps<"/portal/tienda/pedidos">) {
  const { supabase } = await exigirSesionFamiliar("/portal/tienda/pedidos");
  const pagina = leerPagina(valor(await searchParams, "pagina"));
  // RLS limita los pedidos a las cuentas propias.
  const pedidos = await listarPedidos(supabase, { desde: (pagina - 1) * TAMANO_PAGINA, tamano: TAMANO_PAGINA });
  return (
    <main className="shell admin-page tnd">
      <Link className="back-link" href="/portal/tienda">
        Tienda
      </Link>
      <h1>Mis pedidos</h1>
      {pedidos.total === 0 ? (
        <div className="vacio">
          <h2>Todavía no tienes pedidos</h2>
          <Link className="primary-action admin-button" href="/portal/tienda">
            Ver la tienda
          </Link>
        </div>
      ) : (
        <>
          <ResumenResultados total={pedidos.total} pagina={pagina} unidad={["pedido", "pedidos"]} />
          <ul className="tnd-filas" aria-label="Mis pedidos">
            {pedidos.filas.map((p) => (
              <li key={p.id}>
                <Link href={`/portal/tienda/pedidos/${p.id}`}>
                  <span>
                    <strong>Pedido {p.numero_texto}</strong>
                    <span className="tenue">{formatearFecha(p.confirmado_en)}</span>
                  </span>
                  <span className={`status-tag pedido-${p.estado}`}>
                    {textoEstadoPedido[p.estado]}
                    {p.estado === "confirmado" ? ` · ${textoPagoPedido[p.pago].toLowerCase()}` : ""}
                  </span>
                  <span className="importe cifra">{formatMxn(p.total_centavos)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Paginacion total={pedidos.total} pagina={pagina} enlace={(n) => construirRuta("/portal/tienda/pedidos", { pagina: n })} etiqueta="Páginas de pedidos" />
        </>
      )}
    </main>
  );
}
