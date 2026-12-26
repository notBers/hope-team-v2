"use client";

import { useActionState } from "react";
import { iniciarSesion, type EstadoAcceso } from "./acciones";

type AccionAcceso = (previo: EstadoAcceso, form: FormData) => Promise<EstadoAcceso>;

export function FormularioAcceso({ siguiente, accionAcceso = iniciarSesion }: { siguiente: string; accionAcceso?: AccionAcceso }) {
  const [estado, accion, enviando] = useActionState<EstadoAcceso, FormData>(accionAcceso, {});
  const errores = estado.errores ?? {};

  return (
    <form action={accion} className="access-form" noValidate>
      <input type="hidden" name="siguiente" value={siguiente} />
      {errores.formulario ? (
        <p className="form-alert" role="alert">
          {errores.formulario}
        </p>
      ) : null}
      <div className="field">
        <label htmlFor="email">Correo electrónico</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={estado.email}
          aria-invalid={errores.email ? true : undefined}
          aria-describedby={errores.email ? "email-error" : undefined}
        />
        {errores.email ? (
          <p id="email-error" className="field-error">
            {errores.email}
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="password">Contraseña</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={errores.password ? true : undefined}
          aria-describedby={errores.password ? "password-error" : undefined}
        />
        {errores.password ? (
          <p id="password-error" className="field-error">
            {errores.password}
          </p>
        ) : null}
      </div>
      <button type="submit" className="primary-action" disabled={enviando}>
        {enviando ? "Ingresando…" : "Ingresar"}
      </button>
    </form>
  );
}
