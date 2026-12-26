import Link from "next/link";

export default function FotoNoDisponible() {
  return (
    <main className="shell admin-page">
      <h1>Foto no disponible</h1>
      <p className="admin-lead">Esta foto ya no está disponible o tu familia no tiene acceso a ella.</p>
      <Link className="secondary-action admin-button" href="/familia/galeria">
        Ir a la galería
      </Link>
    </main>
  );
}
