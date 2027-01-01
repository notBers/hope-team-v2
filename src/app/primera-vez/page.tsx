import type { Metadata } from "next";
import { correoListo } from "../../modules/correo/config";
import { FormularioSolicitud, PasosSinCorreo, VolverAEntrar } from "../../modules/correo/ui/solicitud";
import { MarcoAcceso } from "../acceso/marco";

export const metadata: Metadata = { title: "Primera vez" };
export const dynamic = "force-dynamic";

export default function PrimeraVezPage() {
  return (
    <MarcoAcceso titulo="Primera vez">
      {correoListo(process.env) ? (
        <>
          <p className="access-intro">Escribe el correo que le diste al equipo. Te enviamos un enlace para elegir tu contraseña.</p>
          <FormularioSolicitud etiqueta="Primera vez" />
        </>
      ) : (
        <PasosSinCorreo primeraVez />
      )}
      <VolverAEntrar />
    </MarcoAcceso>
  );
}
