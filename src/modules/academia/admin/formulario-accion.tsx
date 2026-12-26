"use client";

import { useActionState, useEffect, useId, useRef, useState, startTransition, type FormEvent, type ReactNode } from "react";
import { AvisoCoincidencias } from "../../finanzas/cobros/aviso-coincidencias";
import type { EstadoFormulario } from "./acciones";

type Accion = (previo: EstadoFormulario, form: FormData) => Promise<EstadoFormulario>;

type Props = {
  accion: Accion;
  boton: string;
  enviando: string;
  children?: ReactNode;
  className?: string;
  variante?: "principal" | "secundario";
  limpiarAlGuardar?: boolean;
  etiqueta?: string;
  deshabilitado?: boolean;
};

// Envía con la acción de servidor sin vaciar los campos si hay un error, y
// anuncia el resultado junto al formulario.
export function FormularioAccion({
  accion,
  boton,
  enviando,
  children,
  className,
  variante = "principal",
  limpiarAlGuardar = false,
  etiqueta,
  deshabilitado = false,
}: Props) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoFormulario, FormData>(accion, {});
  const formulario = useRef<HTMLFormElement>(null);
  const id = useId();
  // Las coincidencias siguen a la vista, con el motivo escrito, hasta que la
  // operación se guarda: un error de otro campo no las oculta.
  const [corregido, setCorregido] = useState(false);
  const [visto, setVisto] = useState(estado);
  const [coincidencias, setCoincidencias] = useState(estado.coincidencias);
  if (estado !== visto) {
    setVisto(estado);
    setCorregido(false);
    if (estado.coincidencias) setCoincidencias(estado.coincidencias);
    else if (estado.ok) setCoincidencias(undefined);
  }

  useEffect(() => {
    if (estado.campo) {
      const campo = formulario.current?.elements.namedItem(estado.campo);
      if (campo instanceof HTMLElement) campo.focus();
    }
    if (estado.ok && limpiarAlGuardar) formulario.current?.reset();
  }, [estado, limpiarAlGuardar]);

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    startTransition(() => ejecutar(datos));
  }

  return (
    <form
      ref={formulario}
      onSubmit={enviar}
      onChange={(evento) => {
        const campo = evento.target;
        if ((campo instanceof HTMLInputElement || campo instanceof HTMLSelectElement) && campo.name === estado.campo) {
          setCorregido(campo.value.trim() !== "");
        }
      }}
      className={`admin-form ${className ?? ""}`}
      aria-label={etiqueta}
      noValidate
    >
      {children}
      {coincidencias ? <AvisoCoincidencias id={id} coincidencias={coincidencias} /> : null}
      <div className="admin-form-actions">
        <button
          type="submit"
          className={variante === "principal" ? "primary-action admin-button" : "secondary-action admin-button"}
          disabled={pendiente || deshabilitado}
        >
          {pendiente ? enviando : boton}
        </button>
        {estado.error && !corregido ? (
          <p className="form-alert" role="alert">
            {estado.error}
          </p>
        ) : null}
        {estado.ok && !pendiente ? (
          <p className="form-ok" role="status">
            {estado.ok}
          </p>
        ) : null}
      </div>
    </form>
  );
}
