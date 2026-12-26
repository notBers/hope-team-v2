import type { Familia, Grupo } from "../academia/admin/datos";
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
  grupoId: string | null;
  familiasElegidas: string[];
  grupos: Grupo[];
  familias: Familia[];
};

// Quién puede ver el álbum. Las familias resultantes se revisan en la vista previa.
export function FormularioAudiencia({ albumId, version, audiencia, grupoId, familiasElegidas, grupos, familias }: PropsAudiencia) {
  const elegidas = new Set(familiasElegidas);
  return (
    <FormularioAccion accion={guardarAudiencia.bind(null, albumId)} boton="Guardar audiencia" enviando="Guardando…" etiqueta="Audiencia">
      <input type="hidden" name="version" value={version} />
      <fieldset className="field galeria-audiencia">
        <legend>Quién puede ver el álbum</legend>
        <label className="choice">
          <input type="radio" name="audiencia" value="academia" defaultChecked={audiencia === "academia"} />
          Toda la academia (familias con algún alumno matriculado)
        </label>
        <label className="choice">
          <input type="radio" name="audiencia" value="grupo" defaultChecked={audiencia === "grupo"} />
          Un grupo
        </label>
        <div className="field galeria-subcampo">
          <label htmlFor={`audiencia-grupo-${albumId}`}>Grupo</label>
          <select id={`audiencia-grupo-${albumId}`} name="grupo" defaultValue={grupoId ?? ""}>
            <option value="">Elige un grupo</option>
            {grupos
              .filter((g) => g.archivado_en === null)
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nombre}
                </option>
              ))}
          </select>
        </div>
        <label className="choice">
          <input type="radio" name="audiencia" value="familias" defaultChecked={audiencia === "familias"} />
          Familias concretas
        </label>
        <fieldset className="galeria-subcampo galeria-familias">
          <legend className="sr-only">Familias</legend>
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
