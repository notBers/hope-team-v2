"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import type { EstadoVinculo } from "../acciones";
import { finalidades, textoFinalidad } from "../tipos";

type Props = {
  familias: { id: string; nombre: string }[];
  numeroEquipo: string | null;
  accion: (previo: EstadoVinculo, form: FormData) => Promise<EstadoVinculo>;
};

const hora = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" });

export function VincularNumero({ familias, numeroEquipo, accion }: Props) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoVinculo, FormData>(accion, {});

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    startTransition(() => ejecutar(datos));
  }

  const mensaje = estado.codigo ? `HOPE ${estado.codigo}` : null;
  const enlace = mensaje && numeroEquipo ? `https://wa.me/${numeroEquipo.slice(1)}?text=${encodeURIComponent(mensaje)}` : null;

  return (
    <>
      <form onSubmit={enviar} className="admin-form" aria-label="Vincular número de WhatsApp" noValidate>
        {familias.length > 1 ? (
          <div className="field">
            <label htmlFor="wa-familia">Cuenta</label>
            <select id="wa-familia" name="familia" defaultValue={familias[0].id}>
              {familias.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nombre}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <input type="hidden" name="familia" value={familias[0]?.id ?? ""} />
        )}
        <div className="field">
          <label htmlFor="wa-telefono">Tu número de WhatsApp</label>
          <input id="wa-telefono" name="telefono" type="tel" inputMode="tel" autoComplete="tel" placeholder="55 1234 5678" required />
        </div>
        <fieldset>
          <legend>Qué mensajes quieres recibir</legend>
          {finalidades.map((f) => (
            <label key={f} className="choice">
              <input type="checkbox" name="finalidades" value={f} defaultChecked={f !== "consultas"} /> {textoFinalidad[f]}
            </label>
          ))}
        </fieldset>
        <label className="choice">
          <input type="checkbox" name="acepto" value="si" required /> El número es mío y autorizo a Hope Team a escribirme por WhatsApp para lo elegido. Puedo retirarlo cuando quiera.
        </label>
        <div className="admin-form-actions">
          <button type="submit" className="primary-action admin-button" disabled={pendiente}>
            {pendiente ? "Preparando…" : "Obtener código"}
          </button>
          {estado.error ? (
            <p className="form-alert" role="alert">
              {estado.error}
            </p>
          ) : null}
        </div>
      </form>
      {mensaje && estado.expira ? (
        <div className="wa-codigo" role="status">
          <p>Envía este mensaje desde ese WhatsApp al número del equipo:</p>
          <p className="wa-codigo-valor">{mensaje}</p>
          <p className="admin-fact">
            Vale una sola vez, hasta las {hora.format(new Date(estado.expira)).replace(/\.$/, "")} (hora de México). Cuando llegue, tu número quedará confirmado. Si pides otro código, este deja de servir.
          </p>
          {enlace ? (
            <a className="primary-action admin-button" href={enlace} target="_blank" rel="noopener noreferrer">
              Abrir WhatsApp con el mensaje
            </a>
          ) : (
            <p className="admin-fact">Todavía no hay un número de WhatsApp publicado.</p>
          )}
        </div>
      ) : null}
    </>
  );
}
