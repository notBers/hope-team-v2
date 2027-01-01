import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { siguienteValido } from "../../modules/cuenta/acceso/credenciales";
import { correoListo } from "../../modules/correo/config";
import { FormularioAcceso } from "../../modules/cuenta/acceso/formulario-acceso";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import { MarcoAcceso } from "./marco";

export const metadata: Metadata = { title: "Entrar" };

export default async function AccesoPage({ searchParams }: PageProps<"/acceso">) {
  const { siguiente } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) redirect("/");
  return (
    <MarcoAcceso titulo="Entra a tu cuenta">
      <FormularioAcceso siguiente={siguienteValido(siguiente)} />
      <p className="access-links">
        {correoListo(process.env) ? <Link href="/primera-vez">Primera vez</Link> : null}
        <Link href="/recuperar">Olvidé mi contraseña</Link>
      </p>
    </MarcoAcceso>
  );
}
