// Pantalla de carga de listas y fichas: título y filas.
export function Esqueleto() {
  return (
    <main className="shell admin-page">
      <div className="cargando" role="status" aria-label="Cargando">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="esqueleto" />
        ))}
      </div>
    </main>
  );
}
