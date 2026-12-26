import Link from "next/link";

export default function AlumnoNoDisponible() {
  return (
    <main className="shell dashboard">
      <h1>Alumno no disponible</h1>
      <p className="empty-note">Este alumno no está vinculado a tu cuenta. Revisa el enlace o vuelve a tus alumnos.</p>
      <Link className="secondary-action card-action" href="/familia/inicio">
        Volver al inicio
      </Link>
    </main>
  );
}
