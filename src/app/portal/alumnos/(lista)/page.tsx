import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listarAlumnosVinculados, textoEstadoAlumno, tonoEstadoAlumno } from "../../../../modules/academia/alumnos";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Perfil" };

export default async function PerfilPage() {
  const { supabase } = await exigirSesionFamiliar("/portal/alumnos");
  const alumnos = await listarAlumnosVinculados(supabase);
  if (alumnos.length === 1) redirect(`/portal/alumnos/${alumnos[0].id}`);

  return (
    <main className="shell admin-page">
      <h1>Perfil</h1>
      {alumnos.length === 0 ? (
        <p className="empty-note">Tu cuenta todavía no tiene alumnos vinculados. Si es un error, avisa al equipo.</p>
      ) : (
        <ul className="filas" aria-label="Alumnos de tu cuenta">
          {alumnos.map((a) => (
            <li key={a.id} className="fila">
              <div className="fila-cuerpo">
                <Link className="enlace" href={`/portal/alumnos/${a.id}`}>
                  {a.nombres} {a.apellidos}
                </Link>
                <span className="muted">
                  {a.matricula} · {a.categoria}
                </span>
              </div>
              <span className="estado-tag" data-tono={tonoEstadoAlumno[a.estado]}>
                {textoEstadoAlumno[a.estado]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
