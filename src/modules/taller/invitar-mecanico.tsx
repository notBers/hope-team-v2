"use client";

import { useActionState, useState } from "react";
import { invitarMecanico, type EstadoInvitacionMecanico } from "./acciones";

// La invitación se comparte a mano: se muestra el enlace para copiarlo.
export function InvitarMecanico({ id, nombre }: { id: string; nombre: string }) {
  const [estado, accion, enviando] = useActionState<EstadoInvitacionMecanico, FormData>(invitarMecanico.bind(null, id, nombre), {});
  const [copiado, setCopiado] = useState(false);
  const enlace = estado.enlace && typeof window !== "undefined" ? `${window.location.origin}${estado.enlace}` : null;

  return (
    <div className="tll-invitar">
      <form className="admin-form" action={accion} noValidate>
        <div className="field">
          <label htmlFor={`correo-${id}`}>Correo de {nombre}</label>
          <input id={`correo-${id}`} name="email" type="email" autoComplete="off" />
        </div>
        <div className="admin-form-actions">
          <button type="submit" className="secondary-action admin-button" disabled={enviando}>
            {enviando ? "Creando…" : "Crear invitación"}
          </button>
          {estado.error ? (
            <p className="form-alert" role="alert">
              {estado.error}
            </p>
          ) : null}
        </div>
      </form>
      {enlace ? (
        <div className="form-ok" role="status">
          <p>Comparte este enlace. Solo se muestra ahora.</p>
          <p className="tll-enlace-invitacion">{enlace}</p>
          <button
            type="button"
            className="secondary-action admin-button boton-chico"
            onClick={async () => {
              await navigator.clipboard.writeText(enlace);
              setCopiado(true);
            }}
          >
            {copiado ? "Copiado" : "Copiar enlace"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
