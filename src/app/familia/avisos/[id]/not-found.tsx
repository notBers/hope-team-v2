import Link from "next/link";

export default function AvisoNoDisponible() {
  return (
    <main className="shell dashboard">
      <h1>Aviso no disponible</h1>
      <p className="empty-note">Este aviso no está dirigido a tu familia. Revisa el enlace o vuelve a tus avisos.</p>
      <Link className="secondary-action card-action" href="/familia/avisos">
        Volver a avisos
      </Link>
    </main>
  );
}
