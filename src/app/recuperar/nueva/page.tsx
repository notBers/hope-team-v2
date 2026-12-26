import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormularioNuevaContrasena } from "../../../modules/cuenta/recuperacion/formularios";
import { sesionDeRecuperacion } from "../../../modules/cuenta/recuperacion/sesion";
import { ClubHeader } from "../../../shared/club-header";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

export const metadata: Metadata = { title: "Contraseña nueva | Leones FC" };

export default async function NuevaContrasenaPage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || !(await sesionDeRecuperacion(supabase))) redirect("/recuperar?enlace=invalido");
  return (
    <>
      <ClubHeader />
      <main className="shell access-page">
        <h1>Elige una contraseña nueva</h1>
        <p className="access-intro">Es para la cuenta {data.user.email}. Al guardarla se cerrará la sesión en tus otros dispositivos.</p>
        <FormularioNuevaContrasena />
      </main>
    </>
  );
}
