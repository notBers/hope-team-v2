import type { Metadata } from "next";
import Link from "next/link";
import { usarEnlaceContrasena } from "../../../modules/cuenta/enlace/acciones";
import { FormularioContrasena } from "../../../modules/cuenta/enlace/formulario-contrasena";
import { enlaceConFormato } from "../../../modules/cuenta/invitacion/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { correoListo } from "../../../modules/correo/config";
import { MarcoAcceso } from "../../acceso/marco";

export const metadata: Metadata = { title: "Contraseña nueva", referrer: "no-referrer", robots: { index: false } };

const motivos: Record<string, string> = {
  usado: "Este enlace ya se usó. Entra con tu contraseña nueva o pide otro enlace.",
  caducado: "Este enlace venció. Pide otro a la administración.",
  cancelado: "Hay un enlace más reciente. Usa el último que te enviaron.",
  no_existe: "No reconocemos este enlace. Revisa que esté completo o pide otro.",
};

export default async function ContrasenaConEnlacePage({ params }: PageProps<"/contrasena/[token]">) {
  const { token } = await params;
  let consulta: { estado: string; email: string | null } = { estado: "no_existe", email: null };
  if (enlaceConFormato(token)) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("consultar_enlace_contrasena", { p_token: token }).single<typeof consulta>();
    if (error) throw new Error(`No se pudo consultar el enlace: ${error.message}`);
    consulta = data;
  }
  return (
    <MarcoAcceso titulo="Contraseña nueva">
      {consulta.estado === "vigente" && consulta.email ? (
        <>
          <p className="access-intro">
            Para la cuenta <strong>{consulta.email}</strong>.
          </p>
          <FormularioContrasena accion={usarEnlaceContrasena.bind(null, token)} email={consulta.email} />
        </>
      ) : (
        <>
          <p className="form-alert" role="alert">
            {motivos[consulta.estado] ?? motivos.no_existe}
          </p>
          <p className="access-links">
            {correoListo(process.env) ? <Link href="/recuperar">Pedir otro enlace</Link> : null}
            <Link href="/acceso">Ir a la entrada</Link>
          </p>
        </>
      )}
    </MarcoAcceso>
  );
}
