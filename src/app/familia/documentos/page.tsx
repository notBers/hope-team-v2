import type { Metadata } from "next";
import Link from "next/link";
import { FormularioAccion } from "../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { listarAlumnosVinculados } from "../../../modules/academia/alumnos";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { subirDocumento } from "../../../modules/documentos/acciones";
import { formatearTamano, tiposAceptados } from "../../../modules/documentos/archivo";
import { fichasDelAlumno, listarDocumentosFamilia, listarTiposDocumento, type Version } from "../../../modules/documentos/datos";
import { admiteSubida, etiquetaEstado } from "../../../modules/documentos/estado";
import { obtenerFotoVigente } from "../../../modules/fotos/datos";
import { TarjetaFoto } from "../../../modules/fotos/tarjeta-foto";

export const metadata: Metadata = { title: "Documentos | Leones FC" };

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

export default async function DocumentosFamiliaPage({ searchParams }: PageProps<"/familia/documentos">) {
  const { supabase } = await exigirSesionFamiliar("/familia/documentos");
  const { alumno: elegido } = await searchParams;
  const [alumnos, tipos] = await Promise.all([listarAlumnosVinculados(supabase), listarTiposDocumento(supabase)]);
  const alumno = alumnos.find((a) => a.id === elegido) ?? alumnos[0];
  const [foto, documentos] = alumno
    ? await Promise.all([obtenerFotoVigente(supabase, alumno.id), listarDocumentosFamilia(supabase, alumno.id)])
    : [null, []];

  return (
    <main className="shell admin-page">
      <h1>Documentos</h1>
      <p className="admin-lead">Sube los documentos de cada alumno en PDF, JPG o PNG, hasta 4 MB. Solo tu familia y la administración del club pueden verlos.</p>
      {!alumno ? (
        <p className="empty-note">Tu cuenta todavía no tiene alumnos vinculados. Si es un error, avisa a la administración del club.</p>
      ) : (
        <>
          {alumnos.length > 1 ? (
            <nav className="admin-tabs student-tabs" aria-label="Alumno">
              {alumnos.map((a) => (
                <Link key={a.id} href={`/familia/documentos?alumno=${a.id}`} aria-current={a.id === alumno.id ? "page" : undefined}>
                  {a.nombres} {a.apellidos}
                </Link>
              ))}
            </nav>
          ) : null}
          <h2 className="section-title">
            {alumno.nombres} {alumno.apellidos}
          </h2>
          <TarjetaFoto alumno={alumno} foto={foto} />
          <ul className="document-list" aria-label={`Documentos de ${alumno.nombres} ${alumno.apellidos}`}>
            {fichasDelAlumno(tipos, documentos, alumno.id).map(({ tipo, vigente, anteriores }) => (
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
                  <p className="admin-fact">Aprobado por la administración. Si necesitas cambiarlo, avisa al club.</p>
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
        </>
      )}
    </main>
  );
}
