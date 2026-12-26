"use client";

import { useEffect } from "react";

// Al volver desde una ficha, la URL trae el ancla de la fila abierta. Se lleva la
// fila a la vista y el foco a su enlace, para seguir desde el mismo punto con teclado.
export function VolverAFila() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!/^(alumno|familia|documento|pago|movimiento|cargo|pedido|aviso|envio|album|foto)-[0-9a-f-]{36}$/.test(id)) return;
    const fila = document.getElementById(id);
    if (!fila) return;
    fila.scrollIntoView({ block: "center" });
    fila.querySelector<HTMLAnchorElement>("a[href]")?.focus({ preventScroll: true });
  }, []);
  return null;
}
