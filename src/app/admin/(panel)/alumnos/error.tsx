"use client";

export default function ErrorListado({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="shell admin-page">
      <h1>No se pudo cargar la página</h1>
      <p className="form-alert" role="alert">
        Hubo un problema al consultar los datos. Vuelve a intentarlo en unos segundos.
      </p>
      <button type="button" className="secondary-action admin-button" onClick={reset}>
        Reintentar
      </button>
    </main>
  );
}
