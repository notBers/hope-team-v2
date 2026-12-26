import { ClubHeader } from "../shared/club-header";

export default function PaginaNoDisponible() {
  return (
    <>
      <ClubHeader />
      <main className="shell dashboard">
        <h1>Página no disponible</h1>
        <p className="empty-note">Revisa el enlace. Si crees que deberías tener acceso, avisa a la administración del club.</p>
      </main>
    </>
  );
}
