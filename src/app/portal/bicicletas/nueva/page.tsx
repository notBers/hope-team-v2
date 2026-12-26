import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { listarCuentasPropias, listarRiders } from "../../../../modules/taller/datos";
import { FormularioBici } from "../../../../modules/taller/formulario-bici";

export const metadata: Metadata = { title: "Agregar bici" };

export default async function NuevaBiciPage() {
  const { supabase } = await exigirSesionFamiliar("/portal/bicicletas/nueva");
  const cuentas = await listarCuentasPropias(supabase);
  if (cuentas.length === 0) redirect("/portal/bicicletas");
  const riders = await listarRiders(supabase, cuentas.map((c) => c.id));

  return (
    <main className="shell admin-page tll-angosto">
      <Link className="back-link" href="/portal/bicicletas">
        Mis bicis
      </Link>
      <h1>Agregar bici</h1>
      <FormularioBici id={randomUUID()} cuentas={cuentas} riders={riders} />
    </main>
  );
}
