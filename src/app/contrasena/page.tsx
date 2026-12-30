import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cambiarMiContrasena } from "../../modules/cuenta/enlace/acciones";
import { FormularioContrasena } from "../../modules/cuenta/enlace/formulario-contrasena";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import { MarcoAcceso } from "../acceso/marco";

export const metadata: Metadata = { title: "Cambiar contraseña" };

export default async function CambiarContrasenaPage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email) redirect("/acceso");
  return (
    <MarcoAcceso titulo="Cambiar contraseña">
      <p className="access-intro">
        Para la cuenta <strong>{data.user.email}</strong>.
      </p>
      <FormularioContrasena accion={cambiarMiContrasena} email={data.user.email} pedirActual />
      <p className="access-links">
        <Link href="/">Volver</Link>
      </p>
    </MarcoAcceso>
  );
}
