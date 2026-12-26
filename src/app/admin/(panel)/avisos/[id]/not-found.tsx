import Link from "next/link";

export default function AvisoNoEncontrado() {
  return (
    <main className="shell admin-page">
      <h1>Aviso no encontrado</h1>
      <p className="empty-note">Revisa el enlace o búscalo en la lista de avisos.</p>
      <Link className="secondary-action card-action" href="/admin/avisos">
        Volver a avisos
      </Link>
    </main>
  );
}
