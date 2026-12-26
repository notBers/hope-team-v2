import type { Metadata } from "next";
import Link from "next/link";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { FormularioInvitacion } from "../../../modules/cuenta/invitacion/formulario-invitacion";
import { enlaceConFormato } from "../../../modules/cuenta/invitacion/validacion";
import { ClubHeader } from "../../../shared/club-header";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

// El enlace es secreto: no se envía como referencia a otros sitios.
export const metadata: Metadata = { title: "Invitación | Leones FC", referrer: "no-referrer", robots: { index: false } };

type Consulta = { estado: "vigente" | "usada" | "caducada" | "cancelada" | "no_existe"; familia: string | null; email: string | null; caduca_en: string | null };

const motivos: Record<Exclude<Consulta["estado"], "vigente">, string> = {
  usada: "Esta invitación ya se usó. Si ya creaste tu contraseña, entra desde el acceso de familias.",
  caducada: "Esta invitación caducó. Pide a la administración del club que te envíe otra.",
  cancelada: "Esta invitación fue cancelada. Pide a la administración del club que te envíe otra.",
  no_existe: "No encontramos esta invitación. Revisa el enlace o pide a la administración del club que te envíe otra.",
};

export default async function InvitacionPage({ params }: PageProps<"/invitacion/[token]">) {
  const { token } = await params;
  let consulta: Consulta = { estado: "no_existe", familia: null, email: null, caduca_en: null };
  if (enlaceConFormato(token)) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("consultar_invitacion", { p_token: token }).single<Consulta>();
    if (error) throw new Error(`No se pudo consultar la invitación: ${error.message}`);
    consulta = data;
  }

  return (
    <>
      <ClubHeader />
      <main className="shell access-page">
        <h1>Invitación</h1>
        {consulta.estado === "vigente" && consulta.email ? (
          <>
            <p className="access-intro">
              La administración del club te invitó como representante de <strong>{consulta.familia}</strong>. Elige una contraseña para entrar con{" "}
              <strong>{consulta.email}</strong>. El enlace sirve una sola vez y caduca el {formatearFecha(consulta.caduca_en!)}.
            </p>
            <FormularioInvitacion token={token} email={consulta.email} />
          </>
        ) : (
          <>
            <p className="form-alert" role="alert">
              {motivos[consulta.estado === "vigente" ? "no_existe" : consulta.estado]}
            </p>
            <p className="access-intro">
              <Link className="back-link" href="/acceso">
                Ir al acceso de familias
              </Link>
            </p>
          </>
        )}
      </main>
    </>
  );
}
