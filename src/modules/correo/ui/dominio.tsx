"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { revisarDominio, type EstadoDominio } from "../acciones";
import { textoEstadoDominio, textoRegistros } from "../resend";

export function PanelDominio({ inicial }: { inicial: string }) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoDominio, FormData>(revisarDominio, {});
  const [copiado, setCopiado] = useState(false);
  const d = estado.dominio;
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    startTransition(() => ejecutar(datos));
  }
  return (
    <div className="admin-form">
      <form onSubmit={enviar} className="admin-inline" aria-label="Dominio en Resend" noValidate>
        <div className="field field-grow">
          <label htmlFor="dominio">Dominio</label>
          <input id="dominio" name="dominio" defaultValue={inicial} autoCapitalize="none" autoComplete="off" />
        </div>
        <div className="admin-form-actions">
          <button type="submit" className="primary-action admin-button" disabled={pendiente}>
            {pendiente ? "Consultando…" : d ? "Volver a comprobar" : "Registrar y comprobar"}
          </button>
        </div>
      </form>
      {estado.error && !pendiente ? (
        <p className="form-alert" role="alert">
          {estado.error}
        </p>
      ) : null}
      {d && !pendiente ? (
        <div role="status">
          <p>
            <strong>{d.name}</strong>: {textoEstadoDominio(d.status)}
          </p>
          <ul className="filas registros-dns" aria-label="Registros DNS">
            {d.records.map((r, i) => (
              <li key={i} className="fila">
                <div className="fila-cuerpo">
                  <span>
                    {r.type} · {r.name}
                    {r.priority === undefined ? "" : ` · prioridad ${r.priority}`}
                  </span>
                  <span className="muted">{r.value}</span>
                </div>
                <span className="estado-tag" data-tono={r.status === "verified" ? "ok" : "acero"}>
                  {textoEstadoDominio(r.status)}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="secondary-action admin-button"
            onClick={() =>
              navigator.clipboard?.writeText(textoRegistros(d)).then(
                () => setCopiado(true),
                () => setCopiado(false),
              )
            }
          >
            {copiado ? "Registros copiados" : "Copiar registros"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
