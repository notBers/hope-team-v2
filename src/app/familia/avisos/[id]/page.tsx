import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { avisoFamiliar, leerCursorAviso, textoCursorAviso } from "../../../../modules/comunicacion/avisos/datos";
import { construirRuta, valor } from "../../../../shared/listados";
import { TextoAviso } from "../../../../modules/comunicacion/avisos/formulario-aviso";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Aviso | Leones FC" };

// Un aviso ajeno y uno inexistente dan el mismo 404. Abrirlo lo marca como
// visto para la cuenta familiar.
export default async function AvisoFamiliaPage({ params, searchParams }: PageProps<"/familia/avisos/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirSesionFamiliar(`/familia/avisos/${id}`);
  const aviso = await avisoFamiliar(supabase, id);
  if (!aviso) notFound();
  // Volver a la bandeja con lo que ya estaba cargado y con este aviso a la vista.
  const cursor = leerCursorAviso(valor(await searchParams, "hasta"));
  const volver = `${construirRuta("/familia/avisos", { hasta: cursor ? textoCursorAviso(cursor) : null })}#aviso-${aviso.id}`;
  if (!aviso.visto) {
    const { error } = await supabase.rpc("familia_marcar_aviso_visto", { p_aviso: aviso.id });
    if (error) throw new Error(`No se pudo registrar la lectura: ${error.message}`);
  }

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={volver}>
        Volver a avisos
      </Link>
      <article className="admin-card aviso-detalle">
        <h1>{aviso.titulo}</h1>
        <p className="muted">{formatearFecha(aviso.publicado_en)}</p>
        <TextoAviso cuerpo={aviso.cuerpo} />
      </article>
    </main>
  );
}
