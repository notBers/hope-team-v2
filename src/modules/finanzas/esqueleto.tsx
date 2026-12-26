// Esqueleto de carga de las pantallas de dinero.
export function Esqueleto({ filas = 6 }: { filas?: number }) {
  return (
    <main className="shell admin-page" aria-busy="true">
      <p className="sr-only" role="status">
        Cargando…
      </p>
      <div className="cargando" aria-hidden="true">
        {Array.from({ length: filas + 1 }, (_, i) => (
          <div key={i} className="esqueleto" />
        ))}
      </div>
    </main>
  );
}
