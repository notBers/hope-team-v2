"use client";

import { useActionState, useState } from "react";
import { invitarATodos, type EstadoCorreo } from "../acciones";

type Envio = "invitar" | "recordar";

const correos = (n: number) => (n === 1 ? "1 correo" : `${n} correos`);

// Dos pasos: el primero dice cuántos correos salen y el segundo los manda.
export function EnvioATodos({ clave, porInvitar, porRecordar }: { clave: string; porInvitar: number; porRecordar: number }) {
  const [abierto, setAbierto] = useState<Envio | null>(null);
  const [estado, ejecutar, pendiente] = useActionState<EstadoCorreo>(async () => {
    const r = await invitarATodos(clave, abierto === "recordar");
    setAbierto(null);
    return r;
  }, {});
  const total = abierto === "recordar" ? porRecordar : porInvitar;
  return (
    <div className="envio-todos">
      {abierto ? (
        <form action={ejecutar} className="admin-notice" aria-label={abierto === "recordar" ? "Recordar a los que faltan" : "Invitar a todos"}>
          <p>
            {total === 1 ? "Sale" : "Salen"} <strong>{correos(total)}</strong>
            {abierto === "recordar" ? " a quienes recibieron su enlace hace dos días o más y no han entrado." : " a quienes todavía no reciben su enlace."}
          </p>
          <div className="admin-form-actions">
            <button type="submit" className="primary-action admin-button" disabled={pendiente} autoFocus>
              {pendiente ? "Enviando…" : `Enviar ${correos(total)}`}
            </button>
            <button type="button" className="secondary-action admin-button" disabled={pendiente} onClick={() => setAbierto(null)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="admin-form-actions">
          <button type="button" className="primary-action admin-button" disabled={porInvitar === 0} onClick={() => setAbierto("invitar")}>
            Invitar a todos ({porInvitar})
          </button>
          <button type="button" className="secondary-action admin-button" disabled={porRecordar === 0} onClick={() => setAbierto("recordar")}>
            Recordar a los que faltan ({porRecordar})
          </button>
        </div>
      )}
      {estado.error && !pendiente ? (
        <p className="form-alert" role="alert">
          {estado.error}
        </p>
      ) : null}
      {estado.ok && !pendiente && !abierto ? (
        <p className="form-ok" role="status">
          {estado.ok}
        </p>
      ) : null}
    </div>
  );
}
