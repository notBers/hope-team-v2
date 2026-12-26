"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { EstadoInvitar } from "./acciones";
import { formatearFecha } from "./vigencia";

type Accion = (previo: EstadoInvitar, form: FormData) => Promise<EstadoInvitar>;

// Crea la invitación y muestra el enlace de un solo uso para copiarlo y
// entregarlo al representante por el canal que use el club.
export function FormularioInvitar({ accion }: { accion: Accion }) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoInvitar, FormData>(accion, {});
  const [copiado, setCopiado] = useState<string | null>(null);
  const formulario = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (estado.enlace) formulario.current?.reset();
  }, [estado]);

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    startTransition(() => ejecutar(datos));
  }

  // Solo existe tras la respuesta de la acción, ya en el navegador.
  const enlace = estado.enlace ? `${window.location.origin}/invitacion/${estado.enlace.token}` : null;
  const token = estado.enlace?.token ?? null;

  return (
    <div className="admin-form">
      <form ref={formulario} onSubmit={enviar} className="admin-inline" aria-label="Invitar representante" noValidate>
        <div className="field field-grow">
          <label htmlFor="invitar-email">Correo del representante</label>
          <input id="invitar-email" name="email" type="email" autoComplete="off" required />
        </div>
        <div className="admin-form-actions">
          <button type="submit" className="primary-action admin-button" disabled={pendiente}>
            {pendiente ? "Creando…" : "Crear invitación"}
          </button>
        </div>
      </form>
      {estado.error && !pendiente ? (
        <p className="form-alert" role="alert">
          {estado.error}
        </p>
      ) : null}
      {estado.enlace && enlace && !pendiente ? (
        <div className="admin-notice invitation-link" role="status">
          <p>
            Invitación para <strong>{estado.enlace.email}</strong>. Copia el enlace y entrégalo al representante. Sirve una sola vez, caduca el{" "}
            {formatearFecha(estado.enlace.caduca)} y no se vuelve a mostrar.
          </p>
          <div className="field">
            <label htmlFor="enlace-invitacion">Enlace de invitación</label>
            <input id="enlace-invitacion" value={enlace} readOnly onFocus={(e) => e.currentTarget.select()} />
          </div>
          <button
            type="button"
            className="secondary-action admin-button"
            onClick={() => navigator.clipboard?.writeText(enlace).then(() => setCopiado(token), () => setCopiado(null))}
          >
            {copiado === token ? "Enlace copiado" : "Copiar enlace"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
