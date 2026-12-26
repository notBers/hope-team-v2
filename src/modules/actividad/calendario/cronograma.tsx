import { FormularioAccion } from "../../academia/admin/formulario-accion";
import { guardarCronograma } from "./acciones";
import type { Cronograma } from "./datos";

// Plan de la sesión: lo ven y lo escriben la administración y su entrenador.
export function PanelCronograma({ sesionId, cronograma, editable }: { sesionId: string; cronograma: Cronograma | null; editable: boolean }) {
  return (
    <section className="seccion" aria-labelledby="cronograma-titulo">
      <h2 id="cronograma-titulo">Plan de la sesión</h2>
      {editable ? (
        <FormularioAccion accion={guardarCronograma.bind(null, sesionId)} boton="Guardar plan" enviando="Guardando…" etiqueta="Plan de la sesión">
          <input type="hidden" name="version" value={cronograma?.version ?? 0} />
          <div className="field">
            <label htmlFor="cronograma-contenido">Calentamiento, bloques y notas</label>
            <textarea id="cronograma-contenido" name="contenido" rows={10} maxLength={2000} required defaultValue={cronograma?.contenido ?? ""} />
          </div>
        </FormularioAccion>
      ) : cronograma ? (
        <p className="texto-libre">{cronograma.contenido}</p>
      ) : (
        <p className="empty-note">No se escribió un plan para esta sesión.</p>
      )}
    </section>
  );
}
