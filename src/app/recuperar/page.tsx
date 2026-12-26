import type { Metadata } from "next";
import Link from "next/link";
import { FormularioSolicitud } from "../../modules/cuenta/recuperacion/formularios";
import { mensajeEnlaceInvalido } from "../../modules/cuenta/recuperacion/validacion";
import { ClubHeader } from "../../shared/club-header";

export const metadata: Metadata = { title: "Recuperar contraseña | Leones FC" };

// Sirve a familias, administración y responsables: tras elegir la contraseña,
// cada cuenta entra en su espacio.
export default async function RecuperarPage({ searchParams }: PageProps<"/recuperar">) {
  const { enlace } = await searchParams;
  return (
    <>
      <ClubHeader />
      <main className="shell access-page">
        <h1>Recuperar contraseña</h1>
        {enlace === "invalido" ? (
          <p className="form-alert" role="alert">
            {mensajeEnlaceInvalido}
          </p>
        ) : null}
        <p className="access-intro">Escribe el correo con el que entras al club y te enviaremos un enlace para elegir una contraseña nueva.</p>
        <FormularioSolicitud />
        <p className="access-links">
          <Link href="/acceso">Volver al acceso de familias</Link>
        </p>
      </main>
    </>
  );
}
