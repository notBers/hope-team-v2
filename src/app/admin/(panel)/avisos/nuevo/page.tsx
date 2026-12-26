import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { listarCategorias, listarFamilias, listarGrupos } from "../../../../../modules/academia/admin/datos";
import { FormularioAviso } from "../../../../../modules/comunicacion/avisos/formulario-aviso";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Nuevo aviso | Administración Leones FC" };

export default async function NuevoAvisoPage() {
  const { supabase } = await exigirAdministrador("/admin/avisos/nuevo");
  const [categorias, grupos, familias] = await Promise.all([listarCategorias(supabase), listarGrupos(supabase), listarFamilias(supabase)]);

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/avisos">
        Volver a avisos
      </Link>
      <h1>Nuevo aviso</h1>
      <p className="admin-lead">Primero se guarda como borrador. Antes de publicarlo verás la vista previa y a qué familias llegará.</p>
      <section className="admin-card admin-block" aria-label="Datos del aviso">
        <FormularioAviso id={randomUUID()} version={0} categorias={categorias} grupos={grupos} familias={familias} />
      </section>
    </main>
  );
}
