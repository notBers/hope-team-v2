import type { Categoria, Producto } from "../datos";

export function CamposProducto({ categorias, producto }: { categorias: Categoria[]; producto?: Producto }) {
  return (
    <>
      <div className="field">
        <label htmlFor="producto-nombre">Nombre</label>
        <input id="producto-nombre" name="nombre" maxLength={120} required autoComplete="off" defaultValue={producto?.nombre} />
      </div>
      <div className="field-pair">
        <div className="field">
          <label htmlFor="producto-marca">Marca (opcional)</label>
          <input id="producto-marca" name="marca" maxLength={60} autoComplete="off" defaultValue={producto?.marca ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="producto-categoria">Categoría</label>
          <select id="producto-categoria" name="categoria" defaultValue={producto?.categoria_id ?? ""}>
            <option value="">Sin categoría</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="producto-descripcion">Descripción (opcional)</label>
        <textarea id="producto-descripcion" name="descripcion" maxLength={600} rows={4} defaultValue={producto?.descripcion ?? ""} />
      </div>
    </>
  );
}
