import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../../../modules/areas/areas";
import { numeroRecibo } from "../../../../../../modules/finanzas/cobros/saldos";
import { cancelarPedidoAdmin, entregarPedido } from "../../../../../../modules/tienda/acciones";
import { obtenerPedido } from "../../../../../../modules/tienda/datos";
import { DetallePedido } from "../../../../../../modules/tienda/detalle-pedido";
import { formatMxn } from "../../../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Pedido" };

export default async function PedidoAdminPage({ params }: PageProps<"/admin/tienda/pedidos/[id]">) {
  const { id } = await params;
  const { supabase, area, puedeGestionar } = await exigirArea(`/admin/tienda/pedidos/${id}`, "tienda");
  if (!esUuid(id)) notFound();
  const pedido = await obtenerPedido(supabase, id);
  if (!pedido || pedido.area_id !== area.id) notFound();

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/tienda/pedidos">
        Volver a pedidos
      </Link>
      <h1>Pedido {pedido.numero_texto}</h1>
      <p className="admin-lead">
        <Link href={`/admin/familias/${pedido.familia_id}`}>{pedido.familia}</Link> · confirmado {formatearFecha(pedido.confirmado_en)}
      </p>
      <div className="admin-sections">
        <DetallePedido pedido={pedido} />

        <section className="admin-card" aria-labelledby="pagos-pedido-titulo">
          <h2 id="pagos-pedido-titulo">Pagos aplicados</h2>
          {pedido.aplicaciones.length === 0 ? (
            <p className="empty-note">Ningún pago aplicado todavía.</p>
          ) : (
            <ul className="admin-history" aria-label="Pagos aplicados al pedido">
              {pedido.aplicaciones.map((a) => (
                <li key={a.id}>
                  <strong>{formatMxn(a.importe_centavos)}</strong>
                  <span>
                    {a.origen === "automatica" ? "Saldo a favor" : a.origen === "manual" ? "Aplicado a mano" : a.origen === "anulacion" ? "Pago anulado" : "Cancelación"}
                    {a.pago ? (
                      <>
                        {" · "}
                        <Link href={`/admin/pagos/${a.pago.id}`}>
                          {a.pago.recibo_numero !== null ? `Recibo ${numeroRecibo(a.pago.recibo_numero)}` : "Pago"}
                        </Link>
                      </>
                    ) : null}
                    {" · "}
                    {formatearFecha(a.creado_en)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {pedido.estado === "confirmado" && pedido.pendiente_centavos > 0 ? (
            <p className="admin-fact">
              Lo que falta llegará por transferencia. Revisa el comprobante en{" "}
              <Link href={`/admin/pagos?estado=en_revision`}>Pagos</Link> y aplícalo a «Tienda · Pedido {pedido.numero_texto}».
            </p>
          ) : null}
        </section>

        {pedido.estado === "confirmado" && puedeGestionar ? (
          <section className="admin-card" aria-labelledby="acciones-pedido-titulo">
            <h2 id="acciones-pedido-titulo">Entrega y cancelación</h2>
            {pedido.pago === "pagado" ? (
              <FormularioAccion accion={entregarPedido.bind(null, pedido.id)} boton="Marcar como entregado" enviando="Guardando…" etiqueta="Entregar pedido">
                <input type="hidden" name="clave" value={randomUUID()} />
                <p className="field-help">Las piezas salen de las existencias del taller.</p>
              </FormularioAccion>
            ) : (
              <p className="admin-fact">Se entrega cuando el cargo esté pagado por completo.</p>
            )}
            <details className="admin-details">
              <summary>Cancelar pedido</summary>
              <FormularioAccion accion={cancelarPedidoAdmin.bind(null, pedido.id)} boton="Cancelar pedido" enviando="Cancelando…" variante="secundario" etiqueta="Cancelar pedido">
                <input type="hidden" name="clave" value={randomUUID()} />
                <div className="field">
                  <label htmlFor="cancelar-motivo">Motivo</label>
                  <input id="cancelar-motivo" name="motivo" maxLength={300} required autoComplete="off" />
                </div>
                <p className="field-help">
                  {pedido.aplicado_centavos > 0 ? `Al cancelar, las piezas vuelven a estar disponibles y los ${formatMxn(pedido.aplicado_centavos)} pagados quedan como saldo a favor de la cuenta.` : "Al cancelar, las piezas vuelven a estar disponibles y se anula el cargo."}
                </p>
              </FormularioAccion>
            </details>
          </section>
        ) : null}
      </div>
    </main>
  );
}
