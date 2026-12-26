import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { mensajeDeError } from "../../../../modules/academia/admin/validacion";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { listarFamiliasPropias } from "../../../../modules/finanzas/cobros/datos";
import { confirmarPedido } from "../../../../modules/tienda/acciones";
import { vistaPedido } from "../../../../modules/tienda/datos";
import { leerCarrito, textoCarrito } from "../../../../modules/tienda/validacion";
import { formatUsd } from "../../../../shared/format-usd";
import { construirRuta, valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Revisar pedido | Leones FC" };

export default async function RevisarPedidoPage({ searchParams }: PageProps<"/familia/tienda/revisar">) {
  const { supabase } = await exigirSesionFamiliar("/familia/tienda");
  const parametros = await searchParams;
  const lineas = leerCarrito(valor(parametros, "l"));
  if (!lineas) redirect("/familia/tienda");
  const carrito = textoCarrito(lineas);
  const volver = construirRuta("/familia/tienda", { l: carrito });
  const familias = await listarFamiliasPropias(supabase);
  const pedida = valor(parametros, "f");
  const familia = familias.length === 1 ? familias[0] : familias.find((f) => f.id === pedida);

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={volver}>
        Cambiar productos
      </Link>
      <h1>Revisar pedido</h1>
      {familias.length === 0 ? (
        <p className="empty-note">Tu cuenta familiar no está activa. Consulta con la administración del club.</p>
      ) : !familia ? (
        <section className="admin-card admin-block" aria-labelledby="cuenta-titulo">
          <h2 id="cuenta-titulo">¿A qué cuenta va el pedido?</h2>
          <form className="admin-form" method="get" action="/familia/tienda/revisar">
            <input type="hidden" name="l" value={carrito} />
            <div className="field">
              <label htmlFor="revisar-familia">Cuenta familiar</label>
              <select id="revisar-familia" name="f" required defaultValue="">
                <option value="" disabled>
                  Elige la cuenta
                </option>
                {familias.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nombre}
                  </option>
                ))}
              </select>
            </div>
            <button className="primary-action admin-button" type="submit">
              Continuar
            </button>
          </form>
        </section>
      ) : (
        <Vista supabase={supabase} familia={familia} lineas={lineas} carrito={carrito} volver={volver} varias={familias.length > 1} />
      )}
    </main>
  );
}

async function Vista({
  supabase,
  familia,
  lineas,
  carrito,
  volver,
  varias,
}: {
  supabase: Awaited<ReturnType<typeof exigirSesionFamiliar>>["supabase"];
  familia: { id: string; nombre: string };
  lineas: { variante: string; cantidad: number }[];
  carrito: string;
  volver: string;
  varias: boolean;
}) {
  const resultado = await vistaPedido(supabase, familia.id, lineas);
  if ("error" in resultado) {
    return (
      <>
        <p className="form-alert" role="alert">
          {mensajeDeError(resultado.error)}
        </p>
        <p className="admin-fact">
          <Link href={volver}>Vuelve a la tienda</Link> para cambiar las cantidades.
        </p>
      </>
    );
  }
  const { vista } = resultado;
  return (
    <div className="admin-sections">
      <section className="admin-card admin-card-wide" aria-labelledby="revisar-lineas-titulo">
        <h2 id="revisar-lineas-titulo">{varias ? `Pedido para ${familia.nombre}` : "Productos"}</h2>
        <table className="admin-table" aria-label="Productos del pedido">
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col">Precio</th>
              <th scope="col">Cantidad</th>
              <th scope="col">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {vista.lineas.map((l) => (
              <tr key={l.variante}>
                <th scope="row">
                  {l.producto} · {l.variante_nombre}
                </th>
                <td data-etiqueta="Precio">{formatUsd(l.precio_centavos)}</td>
                <td data-etiqueta="Cantidad">{l.cantidad}</td>
                <td data-etiqueta="Subtotal">{formatUsd(l.subtotal_centavos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="balance-summary" aria-label="Pago del pedido">
          <div>
            <dt>Total</dt>
            <dd>{formatUsd(vista.total_centavos)}</dd>
          </div>
          <div>
            <dt>Se usa de tu saldo a favor</dt>
            <dd>{formatUsd(vista.a_aplicar_centavos)}</dd>
          </div>
          <div>
            <dt>Por pagar por transferencia</dt>
            <dd>{formatUsd(vista.pendiente_centavos)}</dd>
          </div>
        </dl>
      </section>

      <section className="admin-card admin-card-wide" aria-labelledby="revisar-confirmar-titulo">
        <h2 id="revisar-confirmar-titulo">Confirmar</h2>
        <p className="admin-fact">
          {vista.pendiente_centavos === 0
            ? "Tu saldo a favor cubre el pedido completo. La administración te avisará cuando esté listo para entregar."
            : `Reservamos los productos durante ${vista.dias_reserva === 1 ? "1 día" : `${vista.dias_reserva} días`}. Transfiere ${formatUsd(vista.pendiente_centavos)} y envía el comprobante desde Pagos antes de que venza la reserva; si no, el pedido se cancela y lo aplicado vuelve a tu saldo a favor.`}
        </p>
        <FormularioAccion accion={confirmarPedido} boton="Confirmar pedido" enviando="Confirmando…" etiqueta="Confirmar pedido">
          <input type="hidden" name="clave" value={randomUUID()} />
          <input type="hidden" name="familia" value={familia.id} />
          <input type="hidden" name="carrito" value={carrito} />
          <input type="hidden" name="total" value={vista.total_centavos} />
        </FormularioAccion>
      </section>
    </div>
  );
}
