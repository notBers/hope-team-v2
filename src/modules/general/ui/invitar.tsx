"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import type { EstadoInvitacion } from "../acciones";
import { CamposPermisos } from "./permisos";

type Ficha = { id: string; nombre: string };

export function InvitarPersonal({
  accion,
  areas,
  entrenadores,
  mecanicos,
}: {
  accion: (previo: EstadoInvitacion, form: FormData) => Promise<EstadoInvitacion>;
  areas: { id: string; nombre: string }[];
  entrenadores: Ficha[];
  mecanicos: Ficha[];
}) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoInvitacion, FormData>(accion, {});
  const [rol, setRol] = useState("administrador");
  const [copiado, setCopiado] = useState<string | null>(null);
  const enlace = estado.enlace && typeof window !== "undefined" ? new URL(estado.enlace, window.location.origin).href : null;
  const fichas = rol === "entrenador" ? entrenadores : rol === "mecanico" ? mecanicos : [];

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    startTransition(() => ejecutar(datos));
  }

  async function copiar() {
    if (!enlace) return;
    try {
      await navigator.clipboard.writeText(enlace);
      setCopiado(enlace);
    } catch {
      // Sin portapapeles: el enlace queda seleccionable en el campo.
    }
  }

  return (
    <>
      <form onSubmit={enviar} className="admin-form" aria-label="Invitar personal" noValidate>
        <div className="field">
          <label htmlFor="inv-rol">Rol</label>
          <select id="inv-rol" name="rol" value={rol} onChange={(e) => setRol(e.target.value)}>
            <option value="administrador">Administración</option>
            <option value="entrenador">Entrenador</option>
            <option value="mecanico">Mecánico</option>
          </select>
        </div>
        <div className="field-pair">
          <div className="field">
            <label htmlFor="inv-nombre">Nombre</label>
            <input id="inv-nombre" name="nombre" maxLength={80} required autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="inv-email">Correo</label>
            <input id="inv-email" name="email" type="email" required autoComplete="off" />
          </div>
        </div>
        {rol === "administrador" ? (
          <>
            <CamposPermisos prefijo="inv" areas={areas} />
            <label className="choice">
              <input type="checkbox" name="general" value="si" /> Acceso general (personal, permisos, áreas y auditoría)
            </label>
          </>
        ) : fichas.length > 0 ? (
          <div className="field">
            <label htmlFor="inv-ficha">Ficha existente (opcional)</label>
            <select id="inv-ficha" key={rol} name={`ficha-${rol}`} defaultValue="">
              <option value="">Crear una nueva</option>
              {fichas.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nombre}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="admin-form-actions">
          <button type="submit" className="primary-action admin-button" disabled={pendiente}>
            {pendiente ? "Creando…" : "Crear invitación"}
          </button>
          {estado.error ? (
            <p className="form-alert" role="alert">
              {estado.error}
            </p>
          ) : null}
        </div>
      </form>
      {enlace ? (
        <div className="form-ok" role="status">
          <p>Envía este enlace a {estado.email}. Solo se muestra ahora.</p>
          <div className="field">
            <label htmlFor="inv-enlace">Enlace de invitación</label>
            <input id="inv-enlace" readOnly value={enlace} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <button type="button" className="secondary-action admin-button boton-chico" onClick={copiar}>
            {copiado === enlace ? "Copiado" : "Copiar enlace"}
          </button>
        </div>
      ) : null}
    </>
  );
}
