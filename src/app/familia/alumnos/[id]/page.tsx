import type { SupabaseClient } from "@supabase/supabase-js";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { type Alumno, listarAlumnosVinculados, obtenerAlumnoVinculado, obtenerResumenAlumno } from "../../../../modules/academia/alumnos";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { fichasDelAlumno, listarDocumentosFamilia, listarTiposDocumento } from "../../../../modules/documentos/datos";
import { describirResumenBreve, etiquetaEstado, resumirDocumentos } from "../../../../modules/documentos/estado";
import { obtenerFotoVigente } from "../../../../modules/fotos/datos";
import { FotoAlumno } from "../../../../modules/fotos/foto-alumno";

export const metadata: Metadata = { title: "Alumno | Leones FC" };

export default async function AlumnoPage({ params }: PageProps<"/familia/alumnos/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirSesionFamiliar(`/familia/alumnos/${id}`);
  // Un alumno ajeno y uno inexistente responden igual: no se revela si existe.
  const alumno = await obtenerAlumnoVinculado(supabase, id);
  if (!alumno) notFound();

  const nombre = `${alumno.nombres} ${alumno.apellidos}`;
  const foto = await obtenerFotoVigente(supabase, alumno.id);

  return (
    <main className="shell dashboard">
      <Link className="back-link" href="/familia/inicio">
        Volver al inicio
      </Link>
      <section className="welcome ficha-encabezado" aria-labelledby="student-title">
        <FotoAlumno foto={foto} nombres={alumno.nombres} apellidos={alumno.apellidos} tamano="grande" />
        <div>
          <h1 id="student-title">{nombre}</h1>
          <p>{alumno.categoria}</p>
        </div>
      </section>

      <Suspense
        fallback={
          <p className="loading-note ficha-cargando" role="status">
            Cargando la ficha del alumno…
          </p>
        }
      >
        <DetalleAlumno supabase={supabase} alumno={alumno} />
      </Suspense>
    </main>
  );
}

// Grupo, planes y documentos se consultan después de confirmar el vínculo:
// un alumno ajeno responde 404 antes de que empiece la carga.
async function DetalleAlumno({ supabase, alumno }: { supabase: SupabaseClient; alumno: Alumno }) {
  const [resumen, alumnos, tipos, documentos] = await Promise.all([
    obtenerResumenAlumno(supabase, alumno.id),
    listarAlumnosVinculados(supabase),
    listarTiposDocumento(supabase),
    listarDocumentosFamilia(supabase, alumno.id),
  ]);
  // El vínculo pudo revocarse entre las dos lecturas: se responde como ajeno.
  if (!resumen) notFound();

  const nombre = `${alumno.nombres} ${alumno.apellidos}`;
  const fichas = fichasDelAlumno(tipos, documentos, alumno.id);
  const estados = fichas.map((f) => f.vigente?.estado ?? null);

  return (
    <>
      {alumnos.length > 1 ? (
        <nav className="admin-tabs student-tabs ficha-alumnos" aria-label="Cambiar de alumno">
          {alumnos.map((a) => (
            <Link key={a.id} href={`/familia/alumnos/${a.id}`} aria-current={a.id === alumno.id ? "page" : undefined}>
              {a.nombres} {a.apellidos}
            </Link>
          ))}
        </nav>
      ) : null}
      <dl className="receipt-data ficha-datos" aria-label={`Datos de ${nombre}`}>
        <div>
          <dt>Grupo</dt>
          <dd>{resumen.grupo ?? "Sin grupo asignado"}</dd>
        </div>
        <div>
          <dt>{resumen.planes.length > 1 ? "Planes" : "Plan"}</dt>
          <dd>{resumen.planes.length > 0 ? resumen.planes.join(" · ") : "Sin plan asignado"}</dd>
        </div>
      </dl>

      <section className="admin-card ficha-seccion" aria-labelledby="ficha-documentos">
        <h2 id="ficha-documentos">Documentos</h2>
        <p className="summary-support">{describirResumenBreve(resumirDocumentos(estados))}</p>
        {fichas.length > 0 ? (
          <ul className="ficha-estados" aria-label={`Estado de los documentos de ${alumno.nombres}`}>
            {fichas.map(({ tipo, vigente }) => (
              <li key={tipo.id}>
                <span>{tipo.nombre}</span>
                <span className={`estado-tag estado-${vigente?.estado ?? "falta"}`}>{vigente ? etiquetaEstado[vigente.estado] : "Por subir"}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <nav className="admin-card ficha-seccion" aria-labelledby="ficha-tramites">
        <h2 id="ficha-tramites">Trámites</h2>
        <div className="card-actions">
          <Link className="secondary-action card-action" href={`/familia/documentos?alumno=${alumno.id}`}>
            Documentos
          </Link>
          <Link className="secondary-action card-action" href={`/familia/pagos#alumno-${alumno.id}`}>
            Pagos
          </Link>
          <Link className="secondary-action card-action" href="/familia/calendario">
            Calendario
          </Link>
          <Link className="secondary-action card-action" href={`/familia/asistencia#alumno-${alumno.id}`}>
            Asistencia
          </Link>
        </div>
      </nav>
    </>
  );
}
