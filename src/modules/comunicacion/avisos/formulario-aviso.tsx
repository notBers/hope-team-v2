import type { Categoria, Familia, Grupo } from "../../academia/admin/datos";
import { FormularioAccion } from "../../academia/admin/formulario-accion";
import { guardarAviso } from "./acciones";
import { maximoCuerpo, maximoTitulo, valorAudiencia, type Audiencia } from "./validacion";

type Props = {
  id: string;
  version: number;
  titulo?: string;
  cuerpo?: string;
  audiencia?: Audiencia;
  audienciaId?: string | null;
  categorias: Categoria[];
  grupos: Grupo[];
  familias: Familia[];
};

// Alta y corrección de un borrador. La audiencia es un solo selector: toda la
// academia, una categoría, un grupo o una familia. Los destinatarios se
// calculan con los vínculos vigentes y se muestran en la vista previa.
export function FormularioAviso({ id, version, titulo, cuerpo, audiencia, audienciaId, categorias, grupos, familias }: Props) {
  const nuevo = version === 0;
  const prefijo = `aviso-${nuevo ? "nuevo" : "editar"}`;
  return (
    <FormularioAccion
      accion={guardarAviso}
      boton={nuevo ? "Guardar borrador" : "Guardar cambios"}
      enviando="Guardando…"
      etiqueta={nuevo ? "Nuevo aviso" : "Editar borrador"}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      <div className="field">
        <label htmlFor={`${prefijo}-audiencia`}>Para</label>
        <select id={`${prefijo}-audiencia`} name="audiencia" required defaultValue={audiencia ? valorAudiencia(audiencia, audienciaId ?? null) : ""}>
          <option value="" disabled>
            Elige a quién va dirigido
          </option>
          <option value="academia">Toda la academia</option>
          <optgroup label="Categorías">
            {categorias
              .filter((c) => c.archivado_en === null)
              .map((c) => (
                <option key={c.id} value={valorAudiencia("categoria", c.id)}>
                  {c.nombre}
                </option>
              ))}
          </optgroup>
          <optgroup label="Grupos">
            {grupos
              .filter((g) => g.archivado_en === null)
              .map((g) => (
                <option key={g.id} value={valorAudiencia("grupo", g.id)}>
                  {g.nombre}
                </option>
              ))}
          </optgroup>
          <optgroup label="Una familia">
            {familias
              .filter((f) => f.archivado_en === null)
              .map((f) => (
                <option key={f.id} value={valorAudiencia("familia", f.id)}>
                  {f.nombre}
                </option>
              ))}
          </optgroup>
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-titulo`}>Título</label>
        <input id={`${prefijo}-titulo`} name="titulo" required maxLength={maximoTitulo} defaultValue={titulo} autoComplete="off" />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-cuerpo`}>Texto</label>
        <textarea
          id={`${prefijo}-cuerpo`}
          name="cuerpo"
          required
          maxLength={maximoCuerpo}
          rows={8}
          defaultValue={cuerpo}
          aria-describedby={`${prefijo}-cuerpo-ayuda`}
        />
        <p id={`${prefijo}-cuerpo-ayuda`} className="field-help">Escribe solo lo que pueden leer todas las familias destinatarias. No incluyas notas internas de asistencia ni planes de sesión.</p>
      </div>
    </FormularioAccion>
  );
}

// Texto del aviso con sus párrafos, igual que lo ve la familia.
export function TextoAviso({ cuerpo }: { cuerpo: string }) {
  return (
    <div className="aviso-texto">
      {cuerpo.split(/\n\s*\n/).map((parrafo, i) => (
        <p key={i}>{parrafo}</p>
      ))}
    </div>
  );
}
