"use client";

import { useActionState } from "react";
import type { EstadoCorreo } from "../acciones";

// Un botón que manda un correo y dice el resultado a su lado.
export function BotonCorreo({ accion, boton, etiqueta, variante = "secundario" }: { accion: () => Promise<EstadoCorreo>; boton: string; etiqueta?: string; variante?: "principal" | "secundario" }) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoCorreo>(accion, {});
  return (
    <form action={ejecutar} className="boton-correo" aria-label={etiqueta ?? boton}>
      <button type="submit" className={`${variante === "principal" ? "primary-action" : "secondary-action"} admin-button boton-chico`} disabled={pendiente} aria-label={etiqueta}>
        {pendiente ? "Enviando…" : boton}
      </button>
      {estado.error && !pendiente ? (
        <p className="form-alert" role="alert">
          {estado.error}
        </p>
      ) : null}
      {estado.ok && !pendiente ? (
        <p className="form-ok" role="status">
          {estado.ok}
        </p>
      ) : null}
    </form>
  );
}
