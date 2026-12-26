import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirSesionFamiliar } from "../../../../../modules/cuenta/sesion";
import { cancelarPedidoFamilia } from "../../../../../modules/tienda/acciones";
import { obtenerPedido } from "../../../../../modules/tienda/datos";
import { DetallePedido } from "../../../../../modules/tienda/detalle-pedido";
import { formatUsd } from "../../../../../shared/format-usd";
import { valor } from "../../../../../shared/listados";

export const metadata: Metadata = { title: "Pedido | Leones FC" };

export default async function PedidoFamiliaPage({ params, searchParams }: PageProps<"/familia/tienda/pedidos/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirSesionFamiliar(`/familia/tienda/pedidos/${id}`);
  if (!esUuid(id)) notFound();
  // RLS solo devuelve pedidos de las cuentas familiares propias.
  const pedido = await obtenerPedido(supabase, id);
  if (!pedido) notFound();
  const confirmado = valor(await searchParams, "confirmado") === "1";
  const porPagar = pedido.estado === "confirmado" && pedido.reserva_vigente && pedido.pendiente_centavos > 0;

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/familia/tienda">
        Volver a la tienda
      </Link>
      <h1>Pedido {pedido.numero_texto}</h1>
      <p className="admin-lead">Confirmado el {formatearFecha(pedido.confirmado_en)}.</p>
      {confirmado && pedido.estado === "confirmado" ? (
        <p className="form-ok" role="status">
          {pedido.pendiente_centavos === 0
            ? "Pedido confirmado y pagado con tu saldo a favor."
            : pedido.aplicado_centavos > 0
              ? `Pedido confirmado. Usamos ${formatUsd(pedido.aplicado_centavos)} de tu saldo a favor.`
              : "Pedido confirmado."}
        </p>
      ) : null}
      <div className="admin-sections">
        <DetallePedido pedido={pedido} />
        {porPagar ? (
          <section className="admin-card" aria-labelledby="pagar-titulo">
            <h2 id="pagar-titulo">Pagar el resto</h2>
            <p className="admin-fact">
              Transfiere <strong>{formatUsd(pedido.pendiente_centavos)}</strong> y envía el comprobante marcando este pedido. Puedes pagarlo junto con las mensualidades en una sola transferencia.
            </p>
            <p>
              <Link className="primary-action admin-button" href={`/familia/pagos/enviar?pedido=${pedido.id}`}>
                Enviar comprobante
              </Link>
            </p>
          </section>
        ) : null}
        {pedido.estado === "confirmado" ? (
          <section className="admin-card" aria-labelledby="cancelar-titulo">
            <h2 id="cancelar-titulo">Cancelar el pedido</h2>
            <FormularioAccion
              accion={cancelarPedidoFamilia.bind(null, pedido.id)}
              boton="Cancelar pedido"
              enviando="Cancelando…"
              variante="secundario"
              etiqueta="Cancelar pedido"
            >
              <input type="hidden" name="clave" value={randomUUID()} />
              <p className="field-help">
                {pedido.aplicado_centavos > 0 ? `Si lo cancelas, los ${formatUsd(pedido.aplicado_centavos)} que ya pagaste quedan como saldo a favor para tus próximos cargos. No se devuelve dinero.` : "Si lo cancelas, los productos dejan de estar reservados para ti. Todavía no pagaste nada de este pedido."}
              </p>
            </FormularioAccion>
          </section>
        ) : null}
      </div>
    </main>
  );
}
