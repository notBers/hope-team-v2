import type { Metadata } from "next";
import { correoListo } from "../../modules/correo/config";
import { FormularioSolicitud, PasosSinCorreo, VolverAEntrar } from "../../modules/correo/ui/solicitud";
import { mensajeEnlaceInvalido } from "../../modules/cuenta/recuperacion/validacion";
import { MarcoAcceso } from "../acceso/marco";

export const metadata: Metadata = { title: "Recuperar contraseña" };
export const dynamic = "force-dynamic";

// Con el correo activado la persona pide su enlace; sin él, lo crea la administración en Accesos.
export default async function RecuperarPage({ searchParams }: PageProps<"/recuperar">) {
  const { enlace } = await searchParams;
  return (
    <MarcoAcceso titulo="Recuperar contraseña">
      {enlace === "invalido" ? (
        <p className="form-alert" role="alert">
          {mensajeEnlaceInvalido}
        </p>
      ) : null}
      {correoListo(process.env) ? (
        <>
          <p className="access-intro">Escribe tu correo y te enviamos un enlace para elegir otra.</p>
          <FormularioSolicitud etiqueta="Recuperar contraseña" />
        </>
      ) : (
        <PasosSinCorreo />
      )}
      <VolverAEntrar />
    </MarcoAcceso>
  );
}
