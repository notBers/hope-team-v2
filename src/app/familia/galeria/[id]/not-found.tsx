import Link from "next/link";

export default function AlbumNoDisponible() {
  return (
    <main className="shell admin-page">
      <h1>Álbum no disponible</h1>
      <p className="admin-lead">Este álbum no existe o tu familia ya no tiene acceso a él.</p>
      <Link className="secondary-action admin-button" href="/familia/galeria">
        Ir a la galería
      </Link>
    </main>
  );
}
