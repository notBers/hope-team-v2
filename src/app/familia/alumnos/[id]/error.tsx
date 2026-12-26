"use client";

import Link from "next/link";

// retry vuelve a pedir la ficha al servidor y la muestra si la consulta responde.
export default function ErrorAlumno({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="shell dashboard">
      <h1>No se pudo cargar la ficha</h1>
      <p className="form-alert" role="alert">
        Hubo un problema al consultar los datos. Vuelve a intentarlo en unos segundos.
      </p>
      <div className="card-actions">
        <button type="button" className="secondary-action card-action" onClick={() => retry()}>
          Reintentar
        </button>
        <Link className="secondary-action card-action" href="/familia/inicio">
          Volver al inicio
        </Link>
      </div>
    </main>
  );
}
