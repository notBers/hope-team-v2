export default function CargandoTienda() {
  return (
    <main className="shell admin-page tnd" aria-busy="true">
      <span className="sr-only">Cargando la tienda</span>
      <div className="esqueleto tnd-esqueleto-titulo" />
      <div className="tnd-cuadricula" aria-hidden="true">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} className="esqueleto tnd-esqueleto-foto" />
        ))}
      </div>
    </main>
  );
}
