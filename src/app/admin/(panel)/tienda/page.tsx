import type { Metadata } from "next";
import Link from "next/link";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { configurarTienda, crearProducto } from "../../../../modules/tienda/acciones";
import { diasReserva, disponibles, listarProductos } from "../../../../modules/tienda/datos";
import { formatUsd } from "../../../../shared/format-usd";

export const metadata: Metadata = { title: "Tienda | Administración Leones FC" };

export default async function TiendaAdminPage() {
  const { supabase } = await exigirAdministrador("/admin/tienda");
  const [productos, dias] = await Promise.all([listarProductos(supabase, { archivados: true }), diasReserva(supabase)]);
  const disponible = await disponibles(
    supabase,
    productos.flatMap((p) => p.variantes.filter((v) => v.archivado_en === null).map((v) => v.id)),
  );
  const activos = productos.filter((p) => p.archivado_en === null);
  const archivados = productos.filter((p) => p.archivado_en !== null);

  return (
    <main className="shell admin-page">
      <h1>Tienda</h1>
      <p className="admin-lead">
        Aquí cargas los productos con sus precios y existencias. Cuando una familia confirma un pedido, la mercadería queda reservada y el importe se carga a su cuenta, descontando su saldo a favor. <Link href="/admin/tienda/pedidos">Ver pedidos</Link>
      </p>

      <div className="admin-sections">
        <section className="admin-card admin-card-wide" aria-labelledby="productos-titulo">
          <h2 id="productos-titulo">Productos</h2>
          {activos.length === 0 ? (
            <p className="empty-note">Todavía no hay productos en la tienda.</p>
          ) : (
            <ul className="admin-history tienda-productos" aria-label="Productos">
              {activos.map((p) => {
                const variantes = p.variantes.filter((v) => v.archivado_en === null);
                return (
                  <li key={p.id}>
                    <Link className="cargo-concepto" href={`/admin/tienda/productos/${p.id}`}>
                      {p.nombre}
                    </Link>
                    <span>
                      {variantes.length === 0
                        ? "Sin variantes a la venta"
                        : variantes.map((v) => `${v.nombre} ${formatUsd(v.precio_centavos)} · ${disponible.get(v.id) ?? 0} disp.`).join(" · ")}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {archivados.length > 0 ? (
            <details className="admin-details">
              <summary>Archivados ({archivados.length})</summary>
              <ul className="admin-history" aria-label="Productos archivados">
                {archivados.map((p) => (
                  <li key={p.id}>
                    <Link href={`/admin/tienda/productos/${p.id}`}>{p.nombre}</Link>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>

        <section className="admin-card" aria-labelledby="nuevo-producto-titulo">
          <h2 id="nuevo-producto-titulo">Nuevo producto</h2>
          <FormularioAccion accion={crearProducto} boton="Crear producto" enviando="Creando…" etiqueta="Nuevo producto">
            <div className="field">
              <label htmlFor="producto-nombre">Nombre</label>
              <input id="producto-nombre" name="nombre" maxLength={120} required autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="producto-descripcion">Descripción (opcional)</label>
              <textarea id="producto-descripcion" name="descripcion" maxLength={600} rows={3} />
            </div>
            <p className="field-help">Después agregas tallas o presentaciones con su precio y existencias.</p>
          </FormularioAccion>
        </section>

        <section className="admin-card" aria-labelledby="reserva-titulo">
          <h2 id="reserva-titulo">Reserva</h2>
          <p className="admin-fact">
            Un pedido reserva la mercadería durante <strong>{dias === 1 ? "1 día" : `${dias} días`}</strong>. Si no se paga completo en ese plazo, el pedido se cancela, la mercadería vuelve a estar disponible y lo que la familia ya pagó queda como saldo a favor.
          </p>
          <FormularioAccion accion={configurarTienda} boton="Guardar" enviando="Guardando…" variante="secundario" etiqueta="Duración de la reserva">
            <div className="field">
              <label htmlFor="reserva-dias">Días de reserva</label>
              <input id="reserva-dias" name="dias" type="number" min={1} max={30} required defaultValue={dias} />
            </div>
          </FormularioAccion>
        </section>
      </div>
    </main>
  );
}
