import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { iniciarSesionEntrenador } from "../../../modules/cuenta/acceso/acciones";
import { destinoEntrenadorSeguro } from "../../../modules/cuenta/acceso/credenciales";
import { FormularioAcceso } from "../../../modules/cuenta/acceso/formulario-acceso";
import { ClubHeader } from "../../../shared/club-header";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

export const metadata: Metadata = { title: "Acceso responsables | Leones FC" };

export default async function AccesoEntrenadorPage({ searchParams }: PageProps<"/entrenador/acceso">) {
  const { siguiente } = await searchParams;
  const destino = destinoEntrenadorSeguro(siguiente);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    const { data: esEntrenador } = await supabase.rpc("es_entrenador");
    if (esEntrenador === true) redirect(destino);
  }

  return (
    <>
      <ClubHeader />
      <main className="shell access-page">
        <h1>Acceso responsables</h1>
        <p className="access-intro">Ingresa con la cuenta que te asignó el club para ver tus entrenamientos y partidos.</p>
        <FormularioAcceso siguiente={destino} accionAcceso={iniciarSesionEntrenador} />
        <p className="access-links">
          <Link href="/recuperar">¿Olvidaste tu contraseña?</Link>
        </p>
      </main>
    </>
  );
}
