import type { Metadata } from "next";
import Link from "next/link";
import { listarAlumnosVinculados, obtenerNombreFamilia } from "../../../modules/academia/alumnos";
import { avisosFamiliares } from "../../../modules/comunicacion/avisos/datos";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { fichasDelAlumno, listarDocumentosFamilia, listarTiposDocumento } from "../../../modules/documentos/datos";
import { describirResumen, resumirDocumentos } from "../../../modules/documentos/estado";

export const metadata: Metadata = { title: "Inicio familiar | Leones FC" };

export default async function InicioFamiliarPage() {
  const { supabase } = await exigirSesionFamiliar("/familia/inicio");
  const [familia, alumnos, tipos, documentos, avisos] = await Promise.all([
    obtenerNombreFamilia(supabase),
    listarAlumnosVinculados(supabase),
    listarTiposDocumento(supabase),
    listarDocumentosFamilia(supabase),
    avisosFamiliares(supabase),
  ]);
  const nuevos = avisos.filter((a) => !a.visto).length;

  return (
    <main className="shell dashboard">
      <section className="welcome" aria-labelledby="welcome-title">
        <h1 id="welcome-title">Hola, {familia ?? "familia"}.</h1>
        <p>Alumnos vinculados a tu cuenta.</p>
      </section>
      {nuevos > 0 ? (
        <p className="admin-notice aviso-pendiente">
          <Link href="/familia/avisos">{nuevos === 1 ? "Tienes 1 aviso nuevo del club." : `Tienes ${nuevos} avisos nuevos del club.`}</Link>
        </p>
      ) : null}
      {alumnos.length === 0 ? (
        <p className="empty-note">Tu cuenta todavía no tiene alumnos vinculados. Si es un error, avisa a la administración del club.</p>
      ) : (
        <ul className="summary-grid" aria-label="Alumnos">
          {alumnos.map((alumno) => {
            const resumen = resumirDocumentos(fichasDelAlumno(tipos, documentos, alumno.id).map((f) => f.vigente?.estado ?? null));
            return (
              <li key={alumno.id} className="summary-card">
                <h2>
                  {alumno.nombres} {alumno.apellidos}
                </h2>
                <p className="summary-support">{alumno.categoria}</p>
                <p className="summary-support">{describirResumen(resumen)}</p>
                <div className="card-actions">
                  <Link className="secondary-action card-action" href={`/familia/alumnos/${alumno.id}`}>
                    Ver alumno
                  </Link>
                  <Link className="secondary-action card-action" href={`/familia/documentos?alumno=${alumno.id}`}>
                    Documentos
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
