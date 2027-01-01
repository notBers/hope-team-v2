"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import type { EstadoInvitacion } from "../acciones";
import { EntregaEnlace } from "../../cuenta/enlace/entrega";
import { CamposPermisos } from "./permisos";

type Ficha = { id: string; nombre: string };

export function InvitarPersonal({
  accion,
  areas,
  entrenadores,
  mecanicos,
  clave,
}: {
  accion: (previo: EstadoInvitacion, form: FormData) => Promise<EstadoInvitacion>;
  areas: { id: string; nombre: string }[];
  entrenadores: Ficha[];
  mecanicos: Ficha[];
  clave?: string;
}) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoInvitacion, FormData>(accion, {});
  const [rol, setRol] = useState("administrador");
  const fichas = rol === "entrenador" ? entrenadores : rol === "mecanico" ? mecanicos : [];

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => ejecutar(datos));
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
          {clave ? (
            <>
              <input type="hidden" name="clave" value={clave} />
              <button type="submit" name="via" value="correo" className="primary-action admin-button" disabled={pendiente}>
                Enviar invitación
              </button>
            </>
          ) : null}
          <button type="submit" className={`${clave ? "secondary" : "primary"}-action admin-button`} disabled={pendiente}>
            {pendiente ? "Creando…" : (clave ? "Crear enlace" : "Crear invitación")}
          </button>
          {estado.error ? (
            <p className="form-alert" role="alert">
              {estado.error}
            </p>
          ) : null}
          {estado.enviado && !pendiente ? (
            <p className="form-ok" role="status">
              Invitación en camino a {estado.enviado}.
            </p>
          ) : null}
        </div>
      </form>
      {estado.enlace && estado.email && estado.caduca ? <EntregaEnlace key={estado.enlace} id="inv" tipo="alta" ruta={estado.enlace} email={estado.email} caduca={estado.caduca} /> : null}
    </>
  );
}
