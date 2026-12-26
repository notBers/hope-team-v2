import { FormularioAccion } from "../academia/admin/formulario-accion";
import { formatearFecha } from "../academia/admin/vigencia";
import { subirDocumento } from "./acciones";
import { formatearTamano, tiposAceptados } from "./archivo";
import type { FichaDocumento, Version } from "./datos";
import { admiteSubida, etiquetaEstado } from "./estado";

function DatosVersion({ version }: { version: Version }) {
  return (
    <>
      <a href={`/archivos/${version.id}`} target="_blank" rel="noopener">
        {version.nombre_original}
      </a>
      <span>
        Versión {version.numero} · {formatearTamano(version.tamano_bytes)} · {formatearFecha(version.subido_en)}
      </span>
    </>
  );
}

// Documentos que la cuenta entrega por alumno: estado, subida e historial.
export function ListaDocumentos({ alumno, fichas }: { alumno: { id: string; nombres: string; apellidos: string }; fichas: FichaDocumento[] }) {
  if (fichas.length === 0) return <p className="empty-note">Por ahora el equipo no pide documentos.</p>;
  return (
    <ul className="document-list" aria-label={`Documentos de ${alumno.nombres} ${alumno.apellidos}`}>
      {fichas.map(({ tipo, vigente, anteriores }) => (
        <li key={tipo.id} className="admin-card document-card">
          <div className="document-heading">
            <h3>{tipo.nombre}</h3>
            <span className={`status-tag is-${vigente?.estado ?? "falta"}`}>{vigente ? etiquetaEstado[vigente.estado] : "Por subir"}</span>
          </div>
          {vigente?.estado === "observada" ? (
            <p className="document-observation" role="note">
              <strong>Corrección pedida:</strong> {vigente.observacion}
            </p>
          ) : null}
          {vigente ? (
            <p className="document-file">
              <DatosVersion version={vigente} />
            </p>
          ) : null}
          {admiteSubida(vigente?.estado ?? null) ? (
            <FormularioAccion
              accion={subirDocumento.bind(null, alumno.id, tipo.id)}
              boton={vigente ? "Sustituir documento" : "Subir documento"}
              enviando="Subiendo…"
              etiqueta={`${tipo.nombre} de ${alumno.nombres}`}
              variante={vigente?.estado === "pendiente" ? "secundario" : "principal"}
              limpiarAlGuardar
            >
              <div className="field">
                <label htmlFor={`archivo-${tipo.id}`}>{vigente ? "Archivo nuevo" : "Archivo"}</label>
                <input id={`archivo-${tipo.id}`} name="archivo" type="file" accept={tiposAceptados} required />
              </div>
            </FormularioAccion>
          ) : (
            <p className="muted">Aprobado. Si necesitas cambiarlo, avisa al equipo.</p>
          )}
          {anteriores.length > 0 ? (
            <details className="document-history">
              <summary>Versiones anteriores ({anteriores.length})</summary>
              <ol className="admin-history" aria-label={`Versiones anteriores de ${tipo.nombre}`}>
                {anteriores.map((v) => (
                  <li key={v.id}>
                    <DatosVersion version={v} />
                    {v.observacion ? <span>Corrección pedida: {v.observacion}</span> : null}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
