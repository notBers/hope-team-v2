import type { Categoria, Familia } from "../academia/admin/datos";
import { FormularioAccion } from "../academia/admin/formulario-accion";
import { guardarAlbum, guardarAudiencia } from "./acciones";
import { maximoDescripcion, maximoTitulo, type Audiencia } from "./validacion";

type DatosAlbum = { id: string; version: number; titulo?: string; fecha?: string; descripcion?: string | null };

// Alta y corrección de los datos del álbum.
export function FormularioAlbum({ id, version, titulo, fecha, descripcion }: DatosAlbum) {
  const nuevo = version === 0;
  const prefijo = `album-${nuevo ? "nuevo" : "editar"}`;
  return (
    <FormularioAccion accion={guardarAlbum} boton={nuevo ? "Crear álbum" : "Guardar datos"} enviando="Guardando…" etiqueta={nuevo ? "Nuevo álbum" : "Datos del álbum"}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      <div className="field">
        <label htmlFor={`${prefijo}-titulo`}>Título</label>
        <input id={`${prefijo}-titulo`} name="titulo" required maxLength={maximoTitulo} defaultValue={titulo} autoComplete="off" />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-fecha`}>Fecha del evento</label>
        <input id={`${prefijo}-fecha`} name="fecha" type="date" required defaultValue={fecha} />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-descripcion`}>Descripción (opcional)</label>
        <textarea id={`${prefijo}-descripcion`} name="descripcion" rows={3} maxLength={maximoDescripcion} defaultValue={descripcion ?? ""} />
      </div>
    </FormularioAccion>
  );
}

type PropsAudiencia = {
  albumId: string;
  version: number;
  audiencia: Audiencia | null;
  categoriaId: string | null;
  familiasElegidas: string[];
  categorias: Categoria[];
  familias: Familia[];
};

// Quién puede ver el álbum. Las cuentas resultantes se revisan en la vista previa.
export function FormularioAudiencia({ albumId, version, audiencia, categoriaId, familiasElegidas, categorias, familias }: PropsAudiencia) {
  const elegidas = new Set(familiasElegidas);
  return (
    <FormularioAccion accion={guardarAudiencia.bind(null, albumId)} boton="Guardar audiencia" enviando="Guardando…" etiqueta="Audiencia">
      <input type="hidden" name="version" value={version} />
      <fieldset className="field galeria-audiencia">
        <legend>Quién puede ver el álbum</legend>
        <label className="choice">
          <input type="radio" name="audiencia" value="academia" defaultChecked={audiencia === "academia"} />
          Todo el equipo (cuentas con algún alumno inscrito)
        </label>
        <label className="choice">
          <input type="radio" name="audiencia" value="categoria" defaultChecked={audiencia === "categoria"} />
          Una categoría
        </label>
        <div className="field galeria-subcampo">
          <label htmlFor={`audiencia-categoria-${albumId}`}>Categoría</label>
          <select id={`audiencia-categoria-${albumId}`} name="categoria" defaultValue={categoriaId ?? ""}>
            <option value="">Elige una categoría</option>
            {categorias
              .filter((c) => c.archivado_en === null)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
          </select>
        </div>
        <label className="choice">
          <input type="radio" name="audiencia" value="familias" defaultChecked={audiencia === "familias"} />
          Cuentas concretas
        </label>
        <fieldset className="galeria-subcampo galeria-familias">
          <legend className="sr-only">Cuentas</legend>
          {familias
            .filter((f) => f.archivado_en === null)
            .map((f) => (
              <label key={f.id} className="choice">
                <input type="checkbox" name="familias" value={f.id} defaultChecked={elegidas.has(f.id)} />
                {f.nombre}
              </label>
            ))}
        </fieldset>
      </fieldset>
    </FormularioAccion>
  );
}
