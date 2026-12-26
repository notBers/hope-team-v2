"use client";

import Link from "next/link";
import { formatMxn } from "../../../shared/format-mxn";
import { ponerCantidad } from "../carrito";
import { textoDisponible, type ProductoCatalogo } from "../catalogo";
import { maximaCantidad, textoCarrito } from "../validacion";
import { FotoProducto } from "./marcador";
import { useCarrito } from "./usar-carrito";

export function VistaCarrito({ cuenta, catalogo }: { cuenta: string; catalogo: ProductoCatalogo[] }) {
  const { lineas, cambiar } = useCarrito(cuenta);
  if (lineas === null) {
    return (
      <div className="cargando" aria-busy="true">
        <div className="esqueleto" />
        <div className="esqueleto" />
        <span className="sr-only">Cargando tu carrito</span>
      </div>
    );
  }
  const variantes = new Map(catalogo.flatMap((p) => p.variantes.map((v) => [v.id, { p, v }] as const)));
  const filas = lineas.flatMap((l) => {
    const x = variantes.get(l.variante);
    return x ? [{ ...l, ...x }] : [];
  });
  const retiradas = lineas.length - filas.length;
  const problema = filas.some((f) => f.cantidad > f.v.disponible);
  const total = filas.reduce((t, f) => t + f.v.precio * f.cantidad, 0);

  const limpiar = retiradas > 0 ? (
    <p className="aviso-alerta">
      {retiradas === 1 ? "Un producto de tu carrito ya no se vende." : `${retiradas} productos de tu carrito ya no se venden.`}{" "}
      <button type="button" className="secondary-action admin-button boton-chico" onClick={() => cambiar((a) => a.filter((l) => variantes.has(l.variante)))}>
        Quitar
      </button>
    </p>
  ) : null;

  if (filas.length === 0) {
    return (
      <>
        {limpiar}
        <div className="vacio">
          <h2>Tu carrito está vacío</h2>
          <p>Lo que agregues se guarda en este navegador.</p>
          <Link className="primary-action admin-button" href="/portal/tienda">
            Ver la tienda
          </Link>
        </div>
      </>
    );
  }

  return (
    <div className="tnd-carrito">
      <div>
        {limpiar}
        <ul className="tnd-lineas" aria-label="Productos en el carrito">
          {filas.map((f) => (
            <li key={f.variante}>
              <Link href={`/portal/tienda/producto/${f.p.id}`} tabIndex={-1} aria-hidden="true">
                <FotoProducto id={f.p.id} nombre={f.p.nombre} categoria={null} conFoto={f.p.conFoto} />
              </Link>
              <div className="tnd-linea-datos">
                <Link href={`/portal/tienda/producto/${f.p.id}`}>
                  <strong>{f.p.nombre}</strong>
                </Link>
                <span className="tenue">
                  {f.v.nombre} · {formatMxn(f.v.precio)}
                </span>
                {f.cantidad > f.v.disponible ? (
                  <span className="estado-tag" data-tono="peligro">
                    {textoDisponible(f.v.disponible)}
                  </span>
                ) : null}
                <div className="tnd-linea-acciones">
                  <div className="tnd-cantidad" role="group" aria-label={`Cantidad de ${f.p.nombre} ${f.v.nombre}`}>
                    <button type="button" aria-label="Una pieza menos" disabled={f.cantidad <= 1} onClick={() => cambiar((a) => ponerCantidad(a, f.variante, f.cantidad - 1))}>
                      −
                    </button>
                    <output aria-live="polite">{f.cantidad}</output>
                    <button
                      type="button"
                      aria-label="Una pieza más"
                      disabled={f.cantidad >= Math.min(f.v.disponible, maximaCantidad)}
                      onClick={() => cambiar((a) => ponerCantidad(a, f.variante, f.cantidad + 1))}
                    >
                      +
                    </button>
                  </div>
                  <button type="button" className="secondary-action admin-button boton-chico" onClick={() => cambiar((a) => ponerCantidad(a, f.variante, 0))}>
                    Quitar
                  </button>
                </div>
              </div>
              <span className="importe cifra">{formatMxn(f.v.precio * f.cantidad)}</span>
            </li>
          ))}
        </ul>
      </div>
      <aside className="tnd-resumen" aria-label="Resumen del carrito">
        <p className="tnd-total">
          <span>Total</span>
          <strong className="cifra">{formatMxn(total)}</strong>
        </p>
        <p className="field-help">Recoges en el taller. En el siguiente paso ves cuánto se cubre con tu saldo a favor.</p>
        {problema || retiradas > 0 ? (
          <p className="field-help">Ajusta las cantidades marcadas para continuar.</p>
        ) : (
          <Link className="primary-action admin-button" href={`/portal/tienda/revisar?l=${encodeURIComponent(textoCarrito(filas))}`}>
            Revisar pedido
          </Link>
        )}
      </aside>
    </div>
  );
}
