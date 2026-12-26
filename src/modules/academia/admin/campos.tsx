import type { Categoria, Familia, Grupo } from "./datos";
import { maximoTexto } from "./validacion";

// Campos compartidos por el alta y la corrección. Los identificadores de los
// campos llevan prefijo para que varias fichas puedan convivir en una página.

export function CamposAlumno({
  categorias,
  valores,
}: {
  categorias: Categoria[];
  valores?: { nombres: string; apellidos: string; categoriaId: string; categoria: string };
}) {
  const categoriaActualArchivada = valores && !categorias.some((c) => c.id === valores.categoriaId);
  return (
    <>
      <div className="field">
        <label htmlFor="alumno-nombres">Nombres</label>
        <input id="alumno-nombres" name="nombres" required maxLength={maximoTexto} defaultValue={valores?.nombres} autoComplete="off" />
      </div>
      <div className="field">
        <label htmlFor="alumno-apellidos">Apellidos</label>
        <input id="alumno-apellidos" name="apellidos" required maxLength={maximoTexto} defaultValue={valores?.apellidos} autoComplete="off" />
      </div>
      <div className="field">
        <label htmlFor="alumno-categoria">Categoría</label>
        <select id="alumno-categoria" name="categoria" required defaultValue={valores?.categoriaId ?? ""}>
          <option value="" disabled>
            Elige una categoría
          </option>
          {categoriaActualArchivada ? <option value={valores.categoriaId}>{valores.categoria} (archivada)</option> : null}
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

export function SelectorFamilia({ familias, opcional = false, id = "alumno-familia" }: { familias: Familia[]; opcional?: boolean; id?: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>Familia</label>
      <select id={id} name="familia" defaultValue="" required={!opcional}>
        <option value="" disabled={!opcional}>
          {opcional ? "Sin familia por ahora" : "Elige una familia"}
        </option>
        {familias.map((f) => (
          <option key={f.id} value={f.id}>
            {f.nombre}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SelectorGrupo({
  bloques,
  etiqueta,
  opcional = false,
  id = "alumno-grupo",
}: {
  bloques: { categoria: Categoria; grupos: Grupo[] }[];
  etiqueta: string;
  opcional?: boolean;
  id?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} name="grupo" defaultValue="" required={!opcional}>
        <option value="" disabled={!opcional}>
          {opcional ? "Sin grupo por ahora" : "Elige un grupo"}
        </option>
        {bloques.map(({ categoria, grupos }) => (
          <optgroup key={categoria.id} label={categoria.nombre}>
            {grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nombre}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
