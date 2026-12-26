"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { EditorFoto } from "./editor-foto";

type Accion = (previo: EstadoFormulario, form: FormData) => Promise<EstadoFormulario>;
type Pedido = { tipo: "guardar"; datos: FormData } | { tipo: "retirar" };

type Props = { guardar: Accion; retirar: Accion; tieneFoto: boolean; nombre: string };

// Guardar y retirar comparten un solo resultado: el mensaje visible es siempre
// el de la última acción y no queda uno anterior que contradiga la foto actual.
export function PanelFoto({ guardar, retirar, tieneFoto, nombre }: Props) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoFormulario, Pedido>(
    (previo, pedido) => (pedido.tipo === "guardar" ? guardar(previo, pedido.datos) : retirar(previo, new FormData())),
    {},
  );
  const formulario = useRef<HTMLFormElement>(null);
  // Elegir otra foto descarta el mensaje anterior: ya no describe lo elegido.
  const [descartado, setDescartado] = useState<number | undefined>(undefined);
  const vigente = estado.vez !== undefined && estado.vez !== descartado;

  useEffect(() => {
    if (estado.ok) formulario.current?.reset();
  }, [estado]);

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    startTransition(() => ejecutar({ tipo: "guardar", datos }));
  }

  return (
    <div className="panel-foto">
      <form ref={formulario} onSubmit={enviar} className="admin-form" aria-label={`Foto de ${nombre}`} noValidate>
        <EditorFoto etiqueta={tieneFoto ? "Foto nueva" : "Foto"} alCambiar={() => setDescartado(estado.vez)} />
        <div className="admin-form-actions">
          <button type="submit" className="primary-action admin-button" disabled={pendiente}>
            {pendiente ? "Guardando…" : tieneFoto ? "Sustituir foto" : "Guardar foto"}
          </button>
          {tieneFoto ? (
            <button
              type="button"
              className="secondary-action admin-button"
              disabled={pendiente}
              onClick={() => startTransition(() => ejecutar({ tipo: "retirar" }))}
            >
              Retirar foto
            </button>
          ) : null}
        </div>
      </form>
      {vigente && estado.error ? (
        <p className="form-alert" role="alert">
          {estado.error}
        </p>
      ) : null}
      {vigente && estado.ok && !pendiente ? (
        <p className="form-ok" role="status">
          {estado.ok}
        </p>
      ) : null}
    </div>
  );
}
