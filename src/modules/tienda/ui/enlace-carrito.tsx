"use client";

import Link from "next/link";
import { Icono } from "../../../shared/iconos";
import { useCarrito } from "./usar-carrito";

export function EnlaceCarrito({ cuenta }: { cuenta: string }) {
  const { lineas } = useCarrito(cuenta);
  const piezas = (lineas ?? []).reduce((t, l) => t + l.cantidad, 0);
  return (
    <Link className="secondary-action admin-button" href="/portal/tienda/carrito">
      <Icono nombre="carrito" tamano={18} />
      Carrito
      {piezas > 0 ? (
        <span className="nav-cuenta">
          {piezas}
          <span className="sr-only"> piezas</span>
        </span>
      ) : null}
    </Link>
  );
}
