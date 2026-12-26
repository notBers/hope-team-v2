"use client";

import { startTransition, useActionState, useRef, useState, type FormEvent } from "react";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import type { FilaAsistencia, Invitable } from "./datos";
import { estados, etiquetasEstado, maximoMotivo, maximoNota } from "./validacion";

type Accion = (previo: EstadoFormulario, form: FormData) => Promise<EstadoFormulario>;

type Props = {
  accion: Accion;
  // Clave de la operación. La página genera una nueva después de cada guardado;
  // un reintento del mismo envío reutiliza la misma.
  operacion: string;
  filas: FilaAsistencia[];
  invitables: Invitable[];
};

const hora = new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", dateStyle: "short", timeStyle: "short" });

function Fila({ fila, pendiente }: { fila: FilaAsistencia; pendiente: boolean }) {
  const id = fila.alumno_id;
  const invitado = fila.invitado ?? !fila.en_lista;
  return (
    <li className={`asistencia-fila${fila.estado ? "" : " is-pendiente"}`}>
      <input type="hidden" name="alumno" value={id} />
      <input type="hidden" name={`version:${id}`} value={fila.version} />
      <input type="hidden" name={`antes:${id}`} value={fila.estado ?? ""} />
      <input type="hidden" name={`nota_antes:${id}`} value={fila.nota_interna ?? ""} />
      <fieldset className="asistencia-estados" disabled={pendiente}>
        <legend>
          <span className="asistencia-nombre">{fila.alumno}</span>
          {invitado ? <span className="status-tag is-invitado">Invitado</span> : null}
          {fila.estado ? null : <span className="status-tag is-sin-marca">Pendiente</span>}
        </legend>
        <div className="asistencia-opciones">
          {estados.map((estado) => (
            <label key={estado} className={`asistencia-opcion is-${estado}`}>
              <input type="radio" name={`estado:${id}`} value={estado} defaultChecked={fila.estado === estado} />
              <span>{etiquetasEstado[estado]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field asistencia-nota">
        <label htmlFor={`nota-${id}`}>Nota interna</label>
        <input
          id={`nota-${id}`}
          name={`nota:${id}`}
          maxLength={maximoNota}
          defaultValue={fila.nota_interna ?? ""}
          disabled={pendiente}
          aria-label={`Nota interna de ${fila.alumno}`}
        />
      </div>
      {fila.autor && fila.actualizado_en ? (
        <p className="asistencia-autor">
          Guardado por {fila.autor}, {hora.format(new Date(fila.actualizado_en))}
        </p>
      ) : null}
    </li>
  );
}

// Lista de la sesión con una marca por alumno. Se puede guardar con alumnos
// pendientes y seguir después: solo se envían las filas marcadas que cambiaron.
// Cambiar una marca ya guardada pide el motivo de la corrección.
export function FormularioAsistencia({ accion, operacion, filas, invitables }: Props) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoFormulario, FormData>(accion, {});
  const [agregados, setAgregados] = useState<Invitable[]>([]);
  const [elegido, setElegido] = useState("");
  // Lo que la persona cambió desde el último guardado. Cada guardado trae una
  // clave nueva: entonces se vuelve a partir de lo que tiene la base.
  const guardadas = filas.filter((f) => f.estado !== null).length;
  const [revision, setRevision] = useState({ operacion, corrige: false, marcadas: guardadas });
  const formulario = useRef<HTMLFormElement>(null);

  const guardados = new Set(filas.map((f) => f.alumno_id));
  // Tras guardar, los invitados añadidos aparecen ya en la lista de la base.
  const nuevos = agregados.filter((a) => !guardados.has(a.alumno_id));
  const disponibles = invitables.filter((i) => !agregados.some((a) => a.alumno_id === i.alumno_id));
  const total = filas.length + nuevos.length;
  const { corrige, marcadas } =
    revision.operacion === operacion ? revision : { corrige: false, marcadas: guardadas };

  function revisar() {
    const datos = new FormData(formulario.current ?? undefined);
    let cambios = false;
    let conMarca = 0;
    for (const id of datos.getAll("alumno")) {
      const actual = datos.get(`estado:${id}`);
      if (actual) conMarca += 1;
      const version = Number(datos.get(`version:${id}`));
      const notaCambio = String(datos.get(`nota:${id}`) ?? "").trim() !== String(datos.get(`nota_antes:${id}`) ?? "").trim();
      if (version > 0 && (actual !== datos.get(`antes:${id}`) || notaCambio)) cambios = true;
    }
    setRevision({ operacion, corrige: cambios, marcadas: conMarca });
  }

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    startTransition(() => ejecutar(datos));
  }

  function agregar() {
    const alumno = invitables.find((i) => i.alumno_id === elegido);
    if (!alumno) return;
    setAgregados((previos) => [...previos, alumno]);
    setElegido("");
  }

  return (
    <form ref={formulario} onSubmit={enviar} onChange={revisar} className="admin-form asistencia-form" aria-label="Asistencia" noValidate>
      <input type="hidden" name="operacion" value={operacion} />
      <p className="asistencia-resumen" aria-live="polite">
        {`${marcadas} de ${total} con marca`}
        {marcadas < total ? ` · ${total - marcadas === 1 ? "1 pendiente" : `${total - marcadas} pendientes`}` : ""}
      </p>
      {total === 0 ? <p className="empty-note">El grupo no tenía alumnos cuando empezó la sesión. Añade invitados si vinieron.</p> : null}
      <ul className="asistencia-lista" aria-label="Alumnos de la sesión">
        {filas.map((f) => (
          <Fila key={`${f.alumno_id}:${f.version}`} fila={f} pendiente={pendiente} />
        ))}
        {nuevos.map((a) => (
          <Fila
            key={a.alumno_id}
            pendiente={pendiente}
            fila={{
              alumno_id: a.alumno_id,
              alumno: a.alumno,
              en_lista: false,
              asistencia_id: null,
              estado: null,
              invitado: true,
              nota_interna: null,
              version: 0,
              actualizado_en: null,
              autor: null,
            }}
          />
        ))}
      </ul>

      {disponibles.length > 0 ? (
        <div className="field-row asistencia-invitar">
          <div className="field field-grow">
            <label htmlFor="asistencia-invitado">Añadir invitado</label>
            <select
              id="asistencia-invitado"
              value={elegido}
              disabled={pendiente}
              onChange={(e) => setElegido(e.target.value)}
              aria-describedby="asistencia-invitado-ayuda"
            >
              <option value="">Elige un alumno de otro grupo</option>
              {disponibles.map((i) => (
                <option key={i.alumno_id} value={i.alumno_id}>
                  {`${i.alumno} (${i.categoria})`}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="secondary-action admin-button" onClick={agregar} disabled={pendiente || !elegido}>
            Añadir a la lista
          </button>
        </div>
      ) : null}
      <p id="asistencia-invitado-ayuda" className="field-help">
        Un invitado solo queda en la asistencia de esta sesión: no cambia su grupo ni su plan. La familia no ve las notas internas.
      </p>

      {corrige ? (
        <div className="field">
          <label htmlFor="asistencia-motivo">Motivo de la corrección</label>
          <input id="asistencia-motivo" name="motivo" maxLength={maximoMotivo} disabled={pendiente} required aria-describedby="asistencia-motivo-ayuda" />
          <p id="asistencia-motivo-ayuda" className="field-help">
            Vas a cambiar una marca ya guardada. El cambio queda registrado con tu nombre y la hora.
          </p>
        </div>
      ) : null}

      <div className="admin-form-actions">
        <button type="submit" className="primary-action admin-button" disabled={pendiente}>
          {pendiente ? "Guardando…" : "Guardar asistencia"}
        </button>
        {estado.error ? (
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
