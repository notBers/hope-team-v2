import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormularioNuevaContrasena } from "../../../modules/cuenta/recuperacion/formularios";
import { sesionDeRecuperacion } from "../../../modules/cuenta/recuperacion/sesion";
import { MarcoAcceso } from "../../acceso/marco";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

export const metadata: Metadata = { title: "Contraseña nueva" };

export default async function NuevaContrasenaPage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || !(await sesionDeRecuperacion(supabase))) redirect("/recuperar?enlace=invalido");
  return (
    <MarcoAcceso titulo="Elige una contraseña nueva">
        <p className="access-intro">Es para la cuenta {data.user.email}. Al guardarla se cerrará la sesión en tus otros dispositivos.</p>
        <FormularioNuevaContrasena />
    </MarcoAcceso>
  );
}
