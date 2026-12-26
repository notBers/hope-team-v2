import type { Metadata } from "next";
import Link from "next/link";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { leerResumen, listarReglas } from "../../../../../modules/whatsapp/datos";
import { textoProposito } from "../../../../../modules/whatsapp/tipos";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";

export const metadata: Metadata = { title: "Reglas de WhatsApp | Administración Leones FC" };

const textoEstado = { borrador: "Borrador", activa: "Activa", pausada: "En pausa", archivada: "Archivada" } as Record<string, string>;

export default async function ReglasPage({ searchParams }: PageProps<"/admin/whatsapp/reglas">) {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/reglas");
  const archivadas = (await searchParams).ver === "archivadas";
  const [resumen, reglas] = await Promise.all([leerResumen(supabase), listarReglas(supabase, archivadas)]);
  return (
    <main className="shell admin-page">
      <h1>Reglas de envío</h1>
      <p className="admin-lead">Una regla dice cuándo se envía un mensaje, a quién y con qué plantilla. Si la cambias, la versión anterior se guarda y puedes volver a ella.</p>
      <SeccionesWhatsApp actual="/admin/whatsapp/reglas" modo={resumen.config.modo} pausada={resumen.config.pausada} />
      <div className="wa-toolbar">
        <Link className="primary-action admin-button" href="/admin/whatsapp/reglas/nueva">
          Nueva regla
        </Link>
        <nav className="admin-tabs" aria-label="Reglas vigentes o archivadas">
          <Link href="/admin/whatsapp/reglas" aria-current={!archivadas ? "page" : undefined}>
            Vigentes
          </Link>
          <Link href="/admin/whatsapp/reglas?ver=archivadas" aria-current={archivadas ? "page" : undefined}>
            Archivadas
          </Link>
        </nav>
      </div>
      {reglas.length === 0 ? (
        <p className="empty-note">{archivadas ? "No hay reglas archivadas." : "Todavía no hay reglas. Crea la primera en borrador y simúlala antes de activarla."}</p>
      ) : (
        <table className="admin-table">
          <caption className="sr-only">Reglas</caption>
          <thead>
            <tr>
              <th scope="col">Regla</th>
              <th scope="col">Propósito</th>
              <th scope="col">Estado</th>
              <th scope="col">Versión</th>
              <th scope="col">Último cambio</th>
            </tr>
          </thead>
          <tbody>
            {reglas.map((r) => (
              <tr key={r.id}>
                <th scope="row">
                  <Link href={`/admin/whatsapp/reglas/${r.id}`}>{r.nombre}</Link>
                </th>
                <td data-etiqueta="Propósito">{textoProposito[r.proposito]}</td>
                <td data-etiqueta="Estado">
                  <span className={`status-tag wa-regla-${r.estado}`}>{textoEstado[r.estado]}</span>
                </td>
                <td data-etiqueta="Versión">{r.version_actual}</td>
                <td data-etiqueta="Último cambio">{formatearFecha(r.actualizado_en)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
