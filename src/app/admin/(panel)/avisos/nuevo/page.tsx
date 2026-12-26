import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listarCategorias, listarFamilias } from "../../../../../modules/academia/admin/datos";
import { limpiarTexto } from "../../../../../modules/academia/admin/validacion";
import { FormularioAviso } from "../../../../../modules/comunicacion/avisos/formulario-aviso";
import { leerAudiencia, limpiarCuerpo, maximoCuerpo, maximoTitulo } from "../../../../../modules/comunicacion/avisos/validacion";
import { exigirArea } from "../../../../../modules/areas/areas";

export const metadata: Metadata = { title: "Nuevo aviso" };

const texto = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

// Admite texto precargado (por ejemplo, desde el calendario). Nada se guarda
// hasta que la persona envía el formulario.
export default async function NuevoAvisoPage({ searchParams }: PageProps<"/admin/avisos/nuevo">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/avisos/nuevo", "academia");
  if (!puedeGestionar) notFound();
  const previo = await searchParams;
  const [categorias, familias] = await Promise.all([listarCategorias(supabase), listarFamilias(supabase)]);
  const audiencia = leerAudiencia(texto(previo.audiencia));

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href="/admin/avisos">
        Volver a avisos
      </Link>
      <h1>Nuevo aviso</h1>
      <p className="admin-lead">Se guarda como borrador. Antes de publicar verás la vista previa y a quién llega.</p>
      <FormularioAviso
        id={randomUUID()}
        version={0}
        titulo={limpiarTexto(texto(previo.titulo)).slice(0, maximoTitulo)}
        cuerpo={limpiarCuerpo(texto(previo.texto)).slice(0, maximoCuerpo)}
        audiencia={"datos" in audiencia ? audiencia.datos.audiencia : undefined}
        audienciaId={"datos" in audiencia ? audiencia.datos.audienciaId : null}
        categorias={categorias}
        familias={familias}
      />
    </main>
  );
}
