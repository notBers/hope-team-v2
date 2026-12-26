import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { albumFamilia, fotosFamilia } from "../../../../modules/galeria/datos";
import { formatearDia } from "../../../../modules/galeria/fechas";
import { fotosPorPagina, leerCantidad, urlMiniatura } from "../../../../modules/galeria/reglas";
import { CargarMas } from "../../../../shared/cargar-mas";
import { VolverAFila } from "../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Álbum | Leones FC" };

export default async function AlbumFamiliaPage({ params, searchParams }: PageProps<"/familia/galeria/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirSesionFamiliar(`/familia/galeria/${id}`);
  const album = await albumFamilia(supabase, id);
  if (!album) notFound();
  const cantidad = leerCantidad((await searchParams).n, fotosPorPagina, 300);
  const fotos = await fotosFamilia(supabase, album.id, cantidad);
  const total = Number(fotos[0]?.total ?? 0);
  const ultima = fotos[fotos.length - 1];
  const siguiente = ultima && fotos.length < total ? `/familia/galeria/${album.id}?n=${cantidad + fotosPorPagina}#foto-${ultima.id}` : null;

  return (
    <main className="shell admin-page">
      <VolverAFila />
      <Link className="back-link" href={`/familia/galeria#album-${album.id}`}>
        Volver a la galería
      </Link>
      <h1>{album.titulo}</h1>
      <p className="admin-lead">
        {formatearDia(album.fecha_evento)} · {album.fotos === 1 ? "1 foto" : `${album.fotos} fotos`}
      </p>
      {album.descripcion ? <p className="galeria-descripcion">{album.descripcion}</p> : null}
      {fotos.length === 0 ? (
        <p className="empty-note">Este álbum no tiene fotos disponibles.</p>
      ) : (
        <ul className="galeria-cuadricula" aria-label={`Fotos de ${album.titulo}`}>
          {fotos.map((f, i) => (
            <li key={f.id} id={`foto-${f.id}`}>
              <Link href={`/familia/galeria/${album.id}/${f.id}`} className="galeria-miniatura">
                {/* eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso */}
                <img src={urlMiniatura(f.id)} alt={`Foto ${i + 1} de ${total}`} width={240} height={240} loading="lazy" draggable={false} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <CargarMas mostradas={fotos.length} total={total} href={siguiente} tope={false} que={total === 1 ? "foto" : "fotos"} />
    </main>
  );
}
