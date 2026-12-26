import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { listarAlbumesAdmin } from "../../../../modules/galeria/datos";
import { formatearDia } from "../../../../modules/galeria/fechas";
import { FormularioAlbum } from "../../../../modules/galeria/formularios";
import { leerCantidad, leerFiltroAlbum, textoEstadoAlbum, urlMiniatura, type FiltroAlbum } from "../../../../modules/galeria/reglas";
import { CargarMas } from "../../../../shared/cargar-mas";
import { VolverAFila } from "../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Galería | Administración Leones FC" };

const porPagina = 24;

const pestanas: { filtro: FiltroAlbum; texto: string; vacio: string }[] = [
  { filtro: "activos", texto: "Todos", vacio: "Todavía no hay álbumes." },
  { filtro: "borrador", texto: "Borradores", vacio: "No hay borradores." },
  { filtro: "publicado", texto: "Publicados", vacio: "No hay álbumes publicados." },
  { filtro: "retirado", texto: "Retirados", vacio: "No hay álbumes retirados." },
  { filtro: "archivados", texto: "Archivados", vacio: "No hay álbumes archivados." },
];

function ruta(filtro: FiltroAlbum, n?: number) {
  const p = new URLSearchParams();
  if (filtro !== "activos") p.set("estado", filtro);
  if (n) p.set("n", String(n));
  const q = p.toString();
  return q ? `/admin/galeria?${q}` : "/admin/galeria";
}

export default async function GaleriaAdminPage({ searchParams }: PageProps<"/admin/galeria">) {
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const parametros = await searchParams;
  const filtro = leerFiltroAlbum(parametros.estado);
  const cantidad = leerCantidad(parametros.n, porPagina, 480);
  const pestana = pestanas.find((p) => p.filtro === filtro) ?? pestanas[0];
  const albumes = await listarAlbumesAdmin(supabase, filtro, cantidad);
  const total = Number(albumes[0]?.total ?? 0);
  const ultimo = albumes[albumes.length - 1];
  const siguiente = ultimo && albumes.length < total && cantidad < 480 ? `${ruta(filtro, cantidad + porPagina)}#album-${ultimo.id}` : null;

  return (
    <main className="shell admin-page">
      <VolverAFila />
      <div className="admin-heading">
        <div>
          <h1>Galería</h1>
          <p className="admin-lead">
            Prepara cada álbum con sus fotos, elige qué familias lo verán y publícalo después de revisar la vista previa. Las familias ven las fotos en el portal, pero no pueden descargarlas.
          </p>
        </div>
      </div>

      <details className="admin-card galeria-nuevo">
        <summary>Nuevo álbum</summary>
        <FormularioAlbum id={randomUUID()} version={0} />
      </details>

      <nav className="admin-tabs" aria-label="Estado de los álbumes">
        {pestanas.map((p) => (
          <Link key={p.filtro} href={ruta(p.filtro)} aria-current={p.filtro === filtro ? "page" : undefined}>
            {p.texto}
          </Link>
        ))}
      </nav>
      {albumes.length === 0 ? (
        <p className="empty-note">{pestana.vacio}</p>
      ) : (
        <ul className="galeria-albumes" aria-label={`Álbumes: ${pestana.texto.toLowerCase()}`}>
          {albumes.map((a) => (
            <li key={a.id} id={`album-${a.id}`} className={`admin-card galeria-album${a.archivado_en ? " is-archived" : ""}`}>
              {a.portada_id ? (
                // eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso
                <img className="galeria-portada" src={urlMiniatura(a.portada_id)} alt="" width={96} height={96} loading="lazy" />
              ) : (
                <span className="galeria-portada galeria-sin-portada" aria-hidden="true" />
              )}
              <div className="galeria-album-texto">
                <h2>
                  <Link href={`/admin/galeria/${a.id}`}>{a.titulo}</Link>
                </h2>
                <p className="admin-fact">
                  {formatearDia(a.fecha_evento)} · {a.fotos === 1 ? "1 foto" : `${a.fotos} fotos`}
                  {a.estado === "publicado" && a.audiencia_nombre ? ` · ${a.audiencia_nombre}` : ""}
                </p>
                <p className="galeria-etiquetas">
                  <span className={`status-tag album-${a.archivado_en ? "archivado" : a.estado}`}>{a.archivado_en ? "Archivado" : textoEstadoAlbum[a.estado]}</span>
                  {a.cambios_sin_publicar ? <span className="status-tag album-cambios">Cambios sin publicar</span> : null}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <CargarMas mostradas={albumes.length} total={total} href={siguiente} tope={false} que={total === 1 ? "álbum" : "álbumes"} />
    </main>
  );
}
