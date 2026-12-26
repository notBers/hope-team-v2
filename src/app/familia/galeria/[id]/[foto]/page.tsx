import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirSesionFamiliar } from "../../../../../modules/cuenta/sesion";
import { albumFamilia, fotoFamilia } from "../../../../../modules/galeria/datos";
import { urlFotoGrande } from "../../../../../modules/galeria/reglas";
import { TeclasFoto } from "../../../../../modules/galeria/teclas-foto";

export const metadata: Metadata = { title: "Foto | Leones FC" };

export default async function FotoFamiliaPage({ params }: PageProps<"/familia/galeria/[id]/[foto]">) {
  const { id, foto: fotoId } = await params;
  const { supabase } = await exigirSesionFamiliar(`/familia/galeria/${id}/${fotoId}`);
  const [album, foto] = await Promise.all([albumFamilia(supabase, id), fotoFamilia(supabase, fotoId)]);
  if (!album || !foto || foto.album_id !== album.id) notFound();
  const base = `/familia/galeria/${album.id}`;
  const anterior = foto.anterior ? `${base}/${foto.anterior}` : null;
  const siguiente = foto.siguiente ? `${base}/${foto.siguiente}` : null;
  // Al volver, el álbum muestra hasta esta foto y lleva el foco a ella.
  const volver = `${base}?n=${Math.ceil(foto.posicion / 24) * 24}#foto-${foto.id}`;

  return (
    <main className="shell admin-page galeria-visor">
      <TeclasFoto anterior={anterior} siguiente={siguiente} />
      <Link className="back-link" href={volver}>
        Volver a {album.titulo}
      </Link>
      <h1 className="sr-only">
        {album.titulo}: foto {foto.posicion} de {foto.total}
      </h1>
      <figure className="galeria-visor-figura">
        {/* eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso */}
        <img src={urlFotoGrande(foto.id)} alt={`Foto ${foto.posicion} de ${foto.total} de ${album.titulo}`} width={foto.ancho} height={foto.alto} draggable={false} />
        <figcaption>
          Foto {foto.posicion} de {foto.total}
        </figcaption>
      </figure>
      <nav className="galeria-visor-nav" aria-label="Recorrer el álbum">
        {anterior ? (
          <Link className="secondary-action admin-button" href={anterior} rel="prev">
            Anterior
          </Link>
        ) : (
          <span />
        )}
        {siguiente ? (
          <Link className="primary-action admin-button" href={siguiente} rel="next">
            Siguiente
          </Link>
        ) : null}
      </nav>
    </main>
  );
}
