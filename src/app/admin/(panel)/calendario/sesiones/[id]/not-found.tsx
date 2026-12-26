import Link from "next/link";

export default function SesionNoEncontrada() {
  return (
    <main className="shell admin-page">
      <h1>Sesión no encontrada</h1>
      <p className="empty-note">Revisa el enlace o búscala en el calendario.</p>
      <Link className="secondary-action card-action" href="/admin/calendario">
        Volver al calendario
      </Link>
    </main>
  );
}
