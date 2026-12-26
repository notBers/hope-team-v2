"use client";

import { useEffect } from "react";
import { useCarrito } from "./usar-carrito";

// Tras confirmar, saca del carrito lo que ya es un pedido. Una sola vez por
// pedido: volver a abrir la página no toca un carrito nuevo.
export function VaciarComprado({ cuenta, pedido, variantes }: { cuenta: string; pedido: string; variantes: string[] }) {
  const { lineas, cambiar } = useCarrito(cuenta);
  const listo = lineas !== null;
  useEffect(() => {
    if (!listo) return;
    const marca = `hope_pedido_vaciado_${pedido}`;
    try {
      if (window.localStorage.getItem(marca)) return;
      window.localStorage.setItem(marca, "1");
    } catch {
      // Sin almacenamiento el carrito solo vive en memoria; se vacía igual.
    }
    cambiar((actuales) => actuales.filter((l) => !variantes.includes(l.variante)));
    // Solo al terminar de leer el carrito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, pedido]);
  return null;
}
