"use client";

import { useActionState, useId } from "react";
import { maximoContrasena, minimoContrasena } from "../recuperacion/validacion";
import type { EstadoContrasena } from "./acciones";

type Accion = (previo: EstadoContrasena, form: FormData) => Promise<EstadoContrasena>;

function Campo({ nombre, etiqueta, error, ayuda, completar }: { nombre: string; etiqueta: string; error?: string; ayuda?: string; completar: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{etiqueta}</label>
      <input id={id} name={nombre} type="password" autoComplete={completar} maxLength={maximoContrasena} aria-invalid={error ? true : undefined} aria-describedby={error || ayuda ? `${id}-nota` : undefined} />
      {error || ayuda ? (
        <p id={`${id}-nota`} className={error ? "field-error" : "access-hint"}>
          {error ?? ayuda}
        </p>
      ) : null}
    </div>
  );
}

export function FormularioContrasena({ accion, email, pedirActual = false }: { accion: Accion; email: string; pedirActual?: boolean }) {
  const [estado, ejecutar, enviando] = useActionState<EstadoContrasena, FormData>(accion, {});
  const errores = estado.errores ?? {};
  return (
    <form action={ejecutar} className="access-form" aria-label="Elegir contraseña" noValidate>
      {errores.formulario ? (
        <p className="form-alert" role="alert">
          {errores.formulario}
        </p>
      ) : null}
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      {pedirActual ? <Campo nombre="actual" etiqueta="Contraseña actual" error={errores.actual} completar="current-password" /> : null}
      <Campo nombre="password" etiqueta="Contraseña nueva" error={errores.password} ayuda={`Al menos ${minimoContrasena} caracteres.`} completar="new-password" />
      <Campo nombre="confirmacion" etiqueta="Repite la contraseña" error={errores.confirmacion} completar="new-password" />
      <button type="submit" className="primary-action" disabled={enviando}>
        {enviando ? "Guardando…" : "Guardar contraseña"}
      </button>
    </form>
  );
}
