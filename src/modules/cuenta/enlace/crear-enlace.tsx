"use client";

import { useActionState, useId } from "react";
import type { EstadoEnlace } from "./acciones";
import { EntregaEnlace } from "./entrega";

// Un botón que crea el enlace (de alta o de contraseña) y lo muestra debajo.
export function CrearEnlace({ accion, boton, etiqueta, tipo }: { accion: (previo: EstadoEnlace) => Promise<EstadoEnlace>; boton: string; etiqueta: string; tipo: "alta" | "contrasena" }) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoEnlace>(accion, {});
  const id = useId();
  return (
    <div className="crear-enlace">
      <form action={ejecutar} aria-label={etiqueta}>
        <button type="submit" className="secondary-action admin-button boton-chico" disabled={pendiente} aria-label={etiqueta}>
          {pendiente ? "Creando…" : boton}
        </button>
      </form>
      {estado.error && !pendiente ? (
        <p className="form-alert" role="alert">
          {estado.error}
        </p>
      ) : null}
      {estado.enlace && !pendiente ? <EntregaEnlace key={estado.enlace.ruta} id={id} tipo={tipo} {...estado.enlace} /> : null}
    </div>
  );
}
