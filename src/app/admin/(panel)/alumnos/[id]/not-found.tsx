import Link from "next/link";

export default function AlumnoAdminNoEncontrado() {
  return (
    <main className="shell admin-page">
      <h1>Alumno no encontrado</h1>
      <p className="empty-note">Revisa el enlace o búscalo en la lista de alumnos.</p>
      <Link className="secondary-action card-action" href="/admin/alumnos">
        Volver a alumnos
      </Link>
    </main>
  );
}
