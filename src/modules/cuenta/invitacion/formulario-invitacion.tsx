"use client";

import { useActionState } from "react";
import { aceptarInvitacion, type EstadoAceptacion } from "./acciones";
import { minimoContrasena } from "./validacion";

export function FormularioInvitacion({ token, email }: { token: string; email: string }) {
  const [estado, accion, enviando] = useActionState<EstadoAceptacion, FormData>(aceptarInvitacion.bind(null, token), {});
  const errores = estado.errores ?? {};

  return (
    <form action={accion} className="access-form" noValidate>
      {errores.formulario ? (
        <p className="form-alert" role="alert">
          {errores.formulario}
        </p>
      ) : null}
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      <div className="field">
        <label htmlFor="password">Contraseña nueva</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={minimoContrasena}
          aria-invalid={errores.password ? true : undefined}
          aria-describedby={errores.password ? "password-error" : "password-ayuda"}
        />
        {errores.password ? (
          <p id="password-error" className="field-error">
            {errores.password}
          </p>
        ) : (
          <p id="password-ayuda" className="muted">
            Al menos {minimoContrasena} caracteres.
          </p>
        )}
      </div>
      <div className="field">
        <label htmlFor="confirmacion">Repite la contraseña</label>
        <input
          id="confirmacion"
          name="confirmacion"
          type="password"
          autoComplete="new-password"
          aria-invalid={errores.confirmacion ? true : undefined}
          aria-describedby={errores.confirmacion ? "confirmacion-error" : undefined}
        />
        {errores.confirmacion ? (
          <p id="confirmacion-error" className="field-error">
            {errores.confirmacion}
          </p>
        ) : null}
      </div>
      <button type="submit" className="primary-action" disabled={enviando}>
        {enviando ? "Creando cuenta…" : "Crear cuenta"}
      </button>
    </form>
  );
}
