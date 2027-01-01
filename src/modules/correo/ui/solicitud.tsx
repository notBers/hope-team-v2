"use client";

import Link from "next/link";
import { useActionState } from "react";
import { solicitarEnlace, type EstadoSolicitud } from "../acciones";

// Un campo de correo para «Primera vez» y «Olvidé mi contraseña».
export function FormularioSolicitud({ etiqueta }: { etiqueta: string }) {
  const [estado, accion, enviando] = useActionState<EstadoSolicitud, FormData>(solicitarEnlace, {});
  if (estado.enviado) {
    return (
      <div className="form-ok access-sent" role="status">
        <p>Si ese correo está registrado, el enlace te llega en unos minutos. Búscalo también en correo no deseado.</p>
        <p>¿No llegó? Escríbele a Tata o a Ursu.</p>
      </div>
    );
  }
  return (
    <form action={accion} className="access-form" aria-label={etiqueta} noValidate>
      <div className="field">
        <label htmlFor="email">Correo electrónico</label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoComplete="email"
          defaultValue={estado.email}
          aria-invalid={estado.error ? true : undefined}
          aria-describedby={estado.error ? "email-error" : undefined}
        />
        {estado.error ? (
          <p id="email-error" className="field-error" role="alert">
            {estado.error}
          </p>
        ) : null}
      </div>
      <button type="submit" className="primary-action" disabled={enviando}>
        {enviando ? "Enviando…" : "Enviarme el enlace"}
      </button>
    </form>
  );
}

export function PasosSinCorreo({ primeraVez = false }: { primeraVez?: boolean }) {
  return (
    <ol className="access-pasos">
      <li>{primeraVez ? "Escríbele a Tata o a Ursu y dile con qué correo quieres entrar." : "Escríbele a Tata o a Ursu y dile con qué correo entras."}</li>
      <li>Te manda un enlace.</li>
      <li>{primeraVez ? "Ábrelo y elige tu contraseña." : "Ábrelo y elige tu contraseña nueva."}</li>
    </ol>
  );
}

export function VolverAEntrar() {
  return (
    <p className="access-links">
      <Link href="/acceso">Volver a entrar</Link>
    </p>
  );
}
