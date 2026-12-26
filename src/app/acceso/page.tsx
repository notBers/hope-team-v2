import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { destinoSeguro } from "../../modules/cuenta/acceso/credenciales";
import { FormularioAcceso } from "../../modules/cuenta/acceso/formulario-acceso";
import { ClubHeader } from "../../shared/club-header";
import { createSupabaseServerClient } from "../../shared/supabase/server";

export const metadata: Metadata = { title: "Acceso familias | Leones FC" };

export default async function AccesoPage({ searchParams }: PageProps<"/acceso">) {
  const { siguiente } = await searchParams;
  const destino = destinoSeguro(siguiente);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) redirect(destino);

  return (
    <>
      <ClubHeader />
      <main className="shell access-page">
        <h1>Acceso familias</h1>
        <p className="access-intro">Ingresa con el correo y la contraseña que te entregó la administración del club.</p>
        <FormularioAcceso siguiente={destino} />
        <p className="access-links">
          <Link href="/recuperar">¿Olvidaste tu contraseña?</Link>
        </p>
      </main>
    </>
  );
}
