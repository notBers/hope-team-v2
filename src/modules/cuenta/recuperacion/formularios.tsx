"use client";

import { useActionState } from "react";
import { guardarNuevaContrasena, type EstadoContrasena } from "./acciones";
import { maximoContrasena, minimoContrasena } from "./validacion";

export function FormularioNuevaContrasena() {
  const [estado, accion, enviando] = useActionState<EstadoContrasena, FormData>(guardarNuevaContrasena, {});
  const errores = estado.errores ?? {};
  return (
    <form action={accion} className="access-form" aria-label="Elegir contraseña" noValidate>
      {errores.formulario ? (
        <p className="form-alert" role="alert">
          {errores.formulario}
        </p>
      ) : null}
      <div className="field">
        <label htmlFor="password">Contraseña nueva</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={minimoContrasena}
          maxLength={maximoContrasena}
          aria-invalid={errores.password ? true : undefined}
          aria-describedby={errores.password ? "password-error password-ayuda" : "password-ayuda"}
        />
        <p id="password-ayuda" className="access-hint">
          Al menos {minimoContrasena} caracteres. Una frase corta es fácil de recordar y difícil de adivinar.
        </p>
        {errores.password ? (
          <p id="password-error" className="field-error">
            {errores.password}
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="confirmacion">Repite la contraseña</label>
        <input
          id="confirmacion"
          name="confirmacion"
          type="password"
          autoComplete="new-password"
          maxLength={maximoContrasena}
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
        {enviando ? "Guardando…" : "Guardar contraseña"}
      </button>
    </form>
  );
}
