import type { Metadata } from "next";
import Link from "next/link";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { leerCursorAviso, resumen, textoCursorAviso, tramoAvisosFamiliares } from "../../../modules/comunicacion/avisos/datos";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { CargarMas } from "../../../shared/cargar-mas";
import { construirRuta, valor } from "../../../shared/listados";
import { VolverAFila } from "../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Avisos | Leones FC" };

// La base devuelve solo los avisos publicados para la cuenta familiar de quien
// entra, mientras su membresía esté vigente. «Cargar más» lleva en la URL la
// clave del último aviso visto (D034).
export default async function AvisosFamiliaPage({ searchParams }: PageProps<"/familia/avisos">) {
  const { supabase } = await exigirSesionFamiliar("/familia/avisos");
  const cursor = leerCursorAviso(valor(await searchParams, "hasta"));
  const tramo = await tramoAvisosFamiliares(supabase, cursor);
  const ultimo = tramo.filas.at(-1);
  const siguiente =
    tramo.mas && ultimo ? `${construirRuta("/familia/avisos", { hasta: textoCursorAviso({ hora: ultimo.clave, id: ultimo.id }) })}#aviso-${ultimo.id}` : null;

  return (
    <main className="shell admin-page">
      <VolverAFila />
      <h1>Avisos</h1>
      {tramo.sin_leer > 0 ? (
        <p className="admin-lead">{tramo.sin_leer === 1 ? "Tienes 1 aviso sin leer." : `Tienes ${tramo.sin_leer} avisos sin leer.`}</p>
      ) : null}
      {tramo.total === 0 ? (
        <p className="empty-note">Todavía no hay avisos.</p>
      ) : (
        <ul className="document-list" aria-label="Avisos del club">
          {tramo.filas.map((a) => (
            <li key={a.id} id={`aviso-${a.id}`} className="admin-card document-card">
              <div className="document-heading">
                <h2>
                  <Link href={construirRuta(`/familia/avisos/${a.id}`, { hasta: cursor ? textoCursorAviso(cursor) : null })}>{a.titulo}</Link>
                </h2>
                {a.visto ? null : <span className="status-tag aviso-nuevo">Nuevo</span>}
              </div>
              <p className="muted">{resumen(a.cuerpo)}</p>
              <p className="document-file">
                <span>{formatearFecha(a.publicado_en)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      <CargarMas mostradas={tramo.filas.length} total={tramo.total} href={siguiente} tope={tramo.tope} que="avisos" textoTope="Se muestran los 300 avisos más recientes." />
    </main>
  );
}
