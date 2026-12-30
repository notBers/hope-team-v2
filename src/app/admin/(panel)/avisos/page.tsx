import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { leerFiltrosAvisos, listarAvisos, resumen, rutaAvisos, type Aviso } from "../../../../modules/comunicacion/avisos/datos";
import { textoEstadoAviso, type EstadoAviso } from "../../../../modules/comunicacion/avisos/validacion";
import { whatsappActivo } from "../../../../modules/whatsapp/activo";
import { exigirArea } from "../../../../modules/areas/areas";
import { Paginacion, ResumenResultados } from "../../../../shared/listado";
import { esConsultaCanonica, totalPaginas } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Avisos" };

const bandejas: { estado: EstadoAviso; texto: string; vacio: string }[] = [
  { estado: "borrador", texto: "Borradores", vacio: "No hay borradores." },
  { estado: "publicado", texto: "Publicados", vacio: "Todavía no hay avisos publicados." },
  { estado: "archivado", texto: "Archivados", vacio: "No hay borradores archivados." },
];

function fecha(a: Aviso) {
  if (a.estado === "publicado" && a.publicado_en) return `Publicado ${formatearFecha(a.publicado_en)}`;
  return `Editado ${formatearFecha(a.actualizado_en ?? a.creado_en)}`;
}

export default async function AvisosAdminPage({ searchParams }: PageProps<"/admin/avisos">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/avisos", "academia");
  const parametros = await searchParams;
  const filtros = leerFiltrosAvisos(parametros);
  if (!esConsultaCanonica(parametros, rutaAvisos(filtros))) redirect(rutaAvisos(filtros));
  const bandeja = bandejas.find((b) => b.estado === filtros.estado) ?? bandejas[0];
  const { filas: avisos, total } = await listarAvisos(supabase, filtros);
  if (avisos.length === 0 && total > 0) redirect(rutaAvisos({ ...filtros, pagina: totalPaginas(total) }));

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <h1>Avisos</h1>
        <div className="encabezado-acciones">
          {puedeGestionar ? (
            <Link className="primary-action admin-button" href="/admin/avisos/nuevo">
              Nuevo aviso
            </Link>
          ) : null}
          {whatsappActivo() ? (
            <Link className="secondary-action admin-button" href="/admin/avisos/envios">
              Cola de envíos
            </Link>
          ) : null}
        </div>
      </div>
      <nav className="admin-tabs" aria-label="Estado de los avisos">
        {bandejas.map((b) => (
          <Link key={b.estado} href={rutaAvisos({ estado: b.estado, pagina: 1 })} aria-current={b.estado === bandeja.estado ? "page" : undefined}>
            {b.texto}
          </Link>
        ))}
      </nav>
      <ResumenResultados total={total} pagina={filtros.pagina} unidad={["aviso", "avisos"]} />
      {avisos.length === 0 ? (
        <p className="empty-note">{bandeja.vacio}</p>
      ) : (
        <ul className="document-list" aria-label={bandeja.texto}>
          {avisos.map((a) => (
            <li key={a.id} className="admin-card document-card">
              <div className="document-heading">
                <h2>
                  <Link href={`/admin/avisos/${a.id}`}>{a.titulo}</Link>
                </h2>
                <span className={`status-tag aviso-${a.estado}`}>{textoEstadoAviso[a.estado]}</span>
              </div>
              <p className="muted">{resumen(a.cuerpo)}</p>
              <p className="document-file">
                <span>
                  {a.audiencia_nombre ?? "Audiencia por revisar"} · {fecha(a)}
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
      <Paginacion pagina={filtros.pagina} total={total} enlace={(pagina) => rutaAvisos({ ...filtros, pagina })} etiqueta="Páginas de avisos" />
    </main>
  );
}
