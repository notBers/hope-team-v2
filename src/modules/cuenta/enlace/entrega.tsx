"use client";

import { useState } from "react";

const dia = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// El enlace se ve una sola vez. «Copiar mensaje» lo deja listo para pegarlo donde se hable con la persona.
export function EntregaEnlace({ id, ruta, email, caduca, tipo }: { id: string; ruta: string; email: string; caduca: string; tipo: "alta" | "contrasena" }) {
  const [copiado, setCopiado] = useState<"mensaje" | "enlace" | null>(null);
  const enlace = `${window.location.origin}${ruta}`;
  const vence = dia.format(new Date(caduca));
  const mensaje =
    tipo === "alta"
      ? `Hola. Este es tu acceso a Hope Team:\n${enlace}\n\nÁbrelo y elige tu contraseña. Vas a entrar con este correo: ${email}\nEl enlace sirve una vez y vence el ${vence}.`
      : `Hola. Con este enlace eliges una contraseña nueva para Hope Team:\n${enlace}\n\nTu correo es ${email}\nEl enlace sirve una vez y vence el ${vence}.`;
  const copiar = (que: "mensaje" | "enlace") =>
    navigator.clipboard?.writeText(que === "mensaje" ? mensaje : enlace).then(
      () => setCopiado(que),
      () => setCopiado(null),
    );
  return (
    <div className="admin-notice invitation-link" role="status">
      <p>
        Enlace para <strong>{email}</strong>. Envíalo solo a esa persona. Vence el {vence}.
      </p>
      <div className="field">
        <label htmlFor={`${id}-enlace`}>{tipo === "alta" ? "Enlace de invitación" : "Enlace de contraseña"}</label>
        <input id={`${id}-enlace`} value={enlace} readOnly onFocus={(e) => e.currentTarget.select()} />
      </div>
      <div className="admin-form-actions">
        <button type="button" className="primary-action admin-button" onClick={() => copiar("mensaje")}>
          {copiado === "mensaje" ? "Mensaje copiado" : "Copiar mensaje"}
        </button>
        <button type="button" className="secondary-action admin-button" onClick={() => copiar("enlace")}>
          {copiado === "enlace" ? "Enlace copiado" : "Copiar enlace"}
        </button>
      </div>
    </div>
  );
}
