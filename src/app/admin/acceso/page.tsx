import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { iniciarSesionAdministracion } from "../../../modules/cuenta/acceso/acciones";
import { destinoAdministracionSeguro } from "../../../modules/cuenta/acceso/credenciales";
import { FormularioAcceso } from "../../../modules/cuenta/acceso/formulario-acceso";
import { ClubHeader } from "../../../shared/club-header";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

export const metadata: Metadata = { title: "Acceso administración | Leones FC" };

export default async function AccesoAdministracionPage({ searchParams }: PageProps<"/admin/acceso">) {
  const { siguiente } = await searchParams;
  const destino = destinoAdministracionSeguro(siguiente);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    const { data: esAdministrador } = await supabase.rpc("es_administrador");
    if (esAdministrador === true) redirect(destino);
  }

  return (
    <>
      <ClubHeader />
      <main className="shell access-page">
        <h1>Acceso administración</h1>
        <p className="access-intro">Ingresa con la cuenta de personal que te asignó el club.</p>
        <FormularioAcceso siguiente={destino} accionAcceso={iniciarSesionAdministracion} />
        <p className="access-links">
          <Link href="/recuperar">¿Olvidaste tu contraseña?</Link>
        </p>
      </main>
    </>
  );
}
