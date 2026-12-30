import type { Metadata } from "next";
import Link from "next/link";
import { FormularioSolicitud } from "../../modules/cuenta/recuperacion/formularios";
import { mensajeEnlaceInvalido } from "../../modules/cuenta/recuperacion/validacion";
import { MarcoAcceso } from "../acceso/marco";

export const metadata: Metadata = { title: "Recuperar contraseña" };

// Sin correo propio configurado (CORREO_RECUPERACION=1), Supabase no entrega
// correos a las familias: el enlace lo crea la administración en Accesos.
export const dynamic = "force-dynamic";

export default async function RecuperarPage({ searchParams }: PageProps<"/recuperar">) {
  const { enlace } = await searchParams;
  const porCorreo = process.env.CORREO_RECUPERACION === "1";
  return (
    <MarcoAcceso titulo="Recuperar contraseña">
      {enlace === "invalido" ? (
        <p className="form-alert" role="alert">
          {mensajeEnlaceInvalido}
        </p>
      ) : null}
      {porCorreo ? (
        <>
          <p className="access-intro">Escribe tu correo y te enviamos un enlace para elegir otra.</p>
          <FormularioSolicitud />
        </>
      ) : (
        <ol className="access-pasos">
          <li>Escríbele a Tata o a Ursu y dile con qué correo entras.</li>
          <li>Te manda un enlace.</li>
          <li>Ábrelo y elige tu contraseña nueva.</li>
        </ol>
      )}
      <p className="access-links">
        <Link href="/acceso">Volver a entrar</Link>
      </p>
    </MarcoAcceso>
  );
}
