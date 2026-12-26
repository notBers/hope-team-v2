import Link from "next/link";

export default function SesionNoEncontrada() {
  return (
    <main className="shell admin-page">
      <h1>Sesión no encontrada</h1>
      <p className="empty-note">Solo puedes abrir las sesiones de las que eres responsable.</p>
      <Link className="secondary-action card-action" href="/entrenador/calendario">
        Volver a mi calendario
      </Link>
    </main>
  );
}
