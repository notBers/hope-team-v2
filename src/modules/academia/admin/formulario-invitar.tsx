"use client";

import { startTransition, useActionState, useEffect, useRef, type FormEvent } from "react";
import type { EstadoInvitar } from "./acciones";
import { EntregaEnlace } from "../../cuenta/enlace/entrega";

type Accion = (previo: EstadoInvitar, form: FormData) => Promise<EstadoInvitar>;

// Crea la invitación y muestra el enlace de un solo uso para copiarlo y
// entregarlo por el canal que use el equipo.
export function FormularioInvitar({ accion, etiqueta = "Correo de quien usará la cuenta", id = "invitar", correo, clave }: { accion: Accion; etiqueta?: string; id?: string; correo?: string; clave?: string }) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoInvitar, FormData>(accion, {});
  const formulario = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (estado.enlace || estado.ok) formulario.current?.reset();
  }, [estado]);

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget, (evento.nativeEvent as SubmitEvent).submitter);
    startTransition(() => ejecutar(datos));
  }

  return (
    <div className="admin-form">
      <form ref={formulario} onSubmit={enviar} className="admin-inline" aria-label="Crear invitación" noValidate>
        <div className="field field-grow">
          <label htmlFor={`${id}-email`}>{etiqueta}</label>
          <input id={`${id}-email`} name="email" type="email" autoComplete="off" defaultValue={correo} required />
        </div>
        <div className="admin-form-actions">
          {clave ? (
            <>
              <input type="hidden" name="clave" value={clave} />
              <button type="submit" name="via" value="correo" className="primary-action admin-button" disabled={pendiente}>
                Enviar invitación
              </button>
            </>
          ) : null}
          <button type="submit" className={`${clave ? "secondary" : "primary"}-action admin-button`} disabled={pendiente}>
            {pendiente ? "Creando…" : (clave ? "Crear enlace" : "Crear invitación")}
          </button>
        </div>
      </form>
      {estado.error && !pendiente ? (
        <p className="form-alert" role="alert">
          {estado.error}
        </p>
      ) : null}
      {estado.ok && !estado.enlace && !pendiente ? (
        <p className="form-ok" role="status">
          {estado.ok}
        </p>
      ) : null}
      {estado.enlace && !pendiente ? <EntregaEnlace key={estado.enlace.token} id={id} tipo="alta" ruta={`/invitacion/${estado.enlace.token}`} email={estado.enlace.email} caduca={estado.enlace.caduca} /> : null}
    </div>
  );
}
