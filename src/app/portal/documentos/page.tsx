import type { Metadata } from "next";
import Link from "next/link";
import { listarAlumnosVinculados } from "../../../modules/academia/alumnos";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { fichasDelAlumno, listarDocumentosFamilia, listarTiposDocumento } from "../../../modules/documentos/datos";
import { ListaDocumentos } from "../../../modules/documentos/lista-cuenta";
import { obtenerFotoVigente } from "../../../modules/fotos/datos";
import { TarjetaFoto } from "../../../modules/fotos/tarjeta-foto";

export const metadata: Metadata = { title: "Documentos" };

export default async function DocumentosCuentaPage({ searchParams }: PageProps<"/portal/documentos">) {
  const { supabase } = await exigirSesionFamiliar("/portal/documentos");
  const { alumno: elegido } = await searchParams;
  const [alumnos, tipos] = await Promise.all([listarAlumnosVinculados(supabase), listarTiposDocumento(supabase)]);
  const alumno = alumnos.find((a) => a.id === elegido) ?? alumnos[0];
  const [foto, documentos] = alumno
    ? await Promise.all([obtenerFotoVigente(supabase, alumno.id), listarDocumentosFamilia(supabase, alumno.id)])
    : [null, []];

  return (
    <main className="shell admin-page">
      <h1>Documentos</h1>
      <p className="admin-lead">PDF, JPG o PNG, hasta 4 MB. Solo tu cuenta y el equipo pueden verlos.</p>
      {!alumno ? (
        <p className="empty-note">Tu cuenta todavía no tiene alumnos vinculados. Si es un error, avisa al equipo.</p>
      ) : (
        <>
          {alumnos.length > 1 ? (
            <nav className="admin-tabs student-tabs" aria-label="Alumno">
              {alumnos.map((a) => (
                <Link key={a.id} href={`/portal/documentos?alumno=${a.id}`} aria-current={a.id === alumno.id ? "page" : undefined}>
                  {a.nombres} {a.apellidos}
                </Link>
              ))}
            </nav>
          ) : null}
          <h2 className="section-title">
            {alumno.nombres} {alumno.apellidos}
          </h2>
          <TarjetaFoto alumno={alumno} foto={foto} />
          <ListaDocumentos alumno={alumno} fichas={fichasDelAlumno(tipos, documentos, alumno.id)} />
        </>
      )}
    </main>
  );
}
