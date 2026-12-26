import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { liberarReservasVencidas } from "../../../../../modules/tienda/acciones";
import { listarPedidos, type BandejaPedidos } from "../../../../../modules/tienda/datos";
import { bandejasPedidos, textoEstadoPedido, textoPagoPedido } from "../../../../../modules/tienda/textos";
import { formatUsd } from "../../../../../shared/format-usd";
import { Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { construirRuta, leerPagina, TAMANO_PAGINA, valor } from "../../../../../shared/listados";

export const metadata: Metadata = { title: "Pedidos de la tienda | Administración Leones FC" };

export default async function PedidosAdminPage({ searchParams }: PageProps<"/admin/tienda/pedidos">) {
  const { supabase } = await exigirAdministrador("/admin/tienda/pedidos");
  const parametros = await searchParams;
  const pedida = valor(parametros, "bandeja");
  const bandeja = (bandejasPedidos.find((b) => b.valor === pedida) ?? bandejasPedidos[0]).valor as BandejaPedidos;
  const pagina = leerPagina(valor(parametros, "pagina"));
  const ruta = (p: number) => construirRuta("/admin/tienda/pedidos", { bandeja, pagina: p });
  const { filas, total } = await listarPedidos(supabase, { bandeja, desde: (pagina - 1) * TAMANO_PAGINA, tamano: TAMANO_PAGINA });
  if (pagina > 1 && filas.length === 0 && total > 0) redirect(ruta(Math.ceil(total / TAMANO_PAGINA)));
  const revision = bandeja === "revision" ? total : (await listarPedidos(supabase, { bandeja: "revision", tamano: 1 })).total;

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/tienda">
        Volver a la tienda
      </Link>
      <h1>Pedidos</h1>
      <p className="admin-lead">
        Cuando una familia paga un pedido por transferencia, el comprobante llega a Pagos para que lo revises. Entrega solo los pedidos que figuran como pagados.
      </p>
      <nav className="admin-tabs" aria-label="Estado de los pedidos">
        {bandejasPedidos.map((b) => (
          <Link key={b.valor} href={construirRuta("/admin/tienda/pedidos", { bandeja: b.valor })} aria-current={b.valor === bandeja ? "page" : undefined}>
            {b.texto}
            {b.valor === "revision" && revision > 0 ? ` (${revision})` : ""}
          </Link>
        ))}
      </nav>
      {bandeja === "por_pagar" ? (
        <FormularioAccion accion={liberarReservasVencidas} boton="Liberar reservas vencidas" enviando="Liberando…" variante="secundario" etiqueta="Liberar reservas vencidas">
          <p className="field-help">Cancela los pedidos cuya reserva venció sin pagarse completos. Lo que cada familia ya había pagado queda como saldo a favor.</p>
        </FormularioAccion>
      ) : null}
      <ResumenResultados total={total} pagina={pagina} unidad={["pedido", "pedidos"]} />
      {filas.length === 0 ? (
        <p className="empty-note">No hay pedidos en esta bandeja.</p>
      ) : (
        <ul className="document-list" aria-label="Pedidos">
          {filas.map((p) => (
            <li key={p.id} className="admin-card document-card">
              <div className="document-heading">
                <h2 className="tienda-pedido-titulo">
                  <Link href={`/admin/tienda/pedidos/${p.id}`}>
                    {p.numero_texto} · {p.familia} · {formatUsd(p.total_centavos)}
                  </Link>
                </h2>
                <span className={`status-tag ${p.estado === "confirmado" ? `pedido-pago-${p.pago}` : `pedido-${p.estado}`}`}>{p.estado === "confirmado" ? textoPagoPedido[p.pago] : textoEstadoPedido[p.estado]}</span>
              </div>
              <p className="admin-fact">
                Confirmado {formatearFecha(p.confirmado_en)}
                {p.estado === "confirmado" ? ` · pendiente ${formatUsd(p.pendiente_centavos)}` : ""}
                {p.estado === "confirmado" && !p.reserva_vigente ? " · reserva vencida" : ""}
                {p.estado === "confirmado" && p.reserva_vigente && p.pago !== "pagado" ? ` · reserva hasta ${formatearFecha(p.reserva_vence_en)}` : ""}
              </p>
              {p.revision ? (
                <p className="document-observation" role="note">
                  {p.revision}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Paginacion pagina={pagina} total={total} enlace={ruta} etiqueta="Páginas de pedidos" />
    </main>
  );
}
