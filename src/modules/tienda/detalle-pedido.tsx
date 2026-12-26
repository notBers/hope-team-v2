import { formatMxn } from "../../shared/format-mxn";
import { formatearFecha } from "../academia/admin/vigencia";
import type { LineaPedido, PedidoResumen } from "./datos";
import { textoEstadoPedido, textoPagoPedido, textoReserva } from "./textos";

// Líneas, total y estado de un pedido. La familia y la administración ven lo
// mismo; las copias de nombre y precio son las del momento de confirmar.
export function DetallePedido({ pedido }: { pedido: PedidoResumen & { lineas: LineaPedido[] } }) {
  return (
    <section className="admin-card admin-card-wide" aria-labelledby="pedido-detalle-titulo">
      <div className="tienda-pedido-titulo">
        <h2 id="pedido-detalle-titulo">Detalle</h2>
        <span className={`status-tag pedido-${pedido.estado}`}>{textoEstadoPedido[pedido.estado]}</span>
        <span className={`status-tag pedido-pago-${pedido.pago}`}>{textoPagoPedido[pedido.pago]}</span>
      </div>
      {pedido.revision ? (
        <p className="document-observation" role="note">
          <strong>Para revisar:</strong> {pedido.revision}
        </p>
      ) : null}
      <table className="admin-table" aria-label={`Productos del pedido ${pedido.numero_texto}`}>
        <thead>
          <tr>
            <th scope="col">Producto</th>
            <th scope="col">Precio</th>
            <th scope="col">Cantidad</th>
            <th scope="col">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {pedido.lineas.map((l) => (
            <tr key={l.id}>
              <th scope="row">
                {l.producto_nombre} · {l.variante_nombre}
              </th>
              <td data-etiqueta="Precio">{formatMxn(l.precio_centavos)}</td>
              <td data-etiqueta="Cantidad">{l.cantidad}</td>
              <td data-etiqueta="Subtotal">{formatMxn(l.subtotal_centavos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="balance-summary" aria-label={`Importes del pedido ${pedido.numero_texto}`}>
        <div>
          <dt>Total</dt>
          <dd>{formatMxn(pedido.total_centavos)}</dd>
        </div>
        <div>
          <dt>Pagado</dt>
          <dd>{formatMxn(pedido.aplicado_centavos)}</dd>
        </div>
        <div>
          <dt>Por pagar</dt>
          <dd>{formatMxn(pedido.estado === "cancelado" ? 0 : pedido.pendiente_centavos)}</dd>
        </div>
      </dl>
      <p className="admin-fact">
        {pedido.estado === "cancelado" ? (
          <>
            Cancelado el {formatearFecha(pedido.cancelado_en!)}
            {pedido.motivo_cancelacion ? `: ${pedido.motivo_cancelacion}` : ""}
            {/[.!?]$/.test(pedido.motivo_cancelacion ?? "") ? "" : "."} Lo pagado quedó como saldo a favor.
          </>
        ) : pedido.estado === "entregado" ? (
          <>Entregado el {formatearFecha(pedido.entregado_en!)}.</>
        ) : pedido.reserva_vigente ? (
          pedido.pago === "pagado" ? (
            <>Pagado. Las unidades quedan reservadas hasta la entrega.</>
          ) : (
            <>
              {textoReserva[pedido.reserva]} hasta el {formatearFecha(pedido.reserva_vence_en)}. Si el pago no se completa antes, la reserva se libera y lo
              pagado queda como saldo a favor.
            </>
          )
        ) : (
          <>La reserva venció. El pedido se cancelará y lo pagado quedará como saldo a favor.</>
        )}
      </p>
    </section>
  );
}
