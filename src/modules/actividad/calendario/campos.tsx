import type { Entrenador, Ubicacion } from "./datos";
import { maximoDescripcion, maximoPunto, maximoTitulo, partirDuracion } from "./validacion";

// Campos compartidos por la programación y los cambios. El prefijo mantiene
// únicos los identificadores cuando hay varios formularios en la página.

export type ValoresHorario = {
  fecha: string;
  hora: string;
  duracion: number;
  categorias: string[];
  ubicacionId: string | null;
  entrenadorId: string | null;
  titulo: string | null;
  punto: string | null;
  descripcion: string | null;
};

function Selector({ id, nombre, etiqueta, vacio, opciones, valor }: {
  id: string;
  nombre: string;
  etiqueta: string;
  vacio: string;
  opciones: { id: string; nombre: string; archivado_en: string | null }[];
  valor?: string | null;
}) {
  const visibles = opciones.filter((o) => o.archivado_en === null || o.id === valor);
  return (
    <div className="field field-grow">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} name={nombre} defaultValue={valor ?? ""}>
        <option value="">{vacio}</option>
        {visibles.map((o) => (
          <option key={o.id} value={o.id}>
            {o.archivado_en ? `${o.nombre} (archivada)` : o.nombre}
          </option>
        ))}
      </select>
    </div>
  );
}

export function CamposHorario({ prefijo, categorias, ubicaciones, entrenadores, valores }: {
  prefijo: string;
  categorias: { id: string; nombre: string; archivado_en: string | null }[];
  ubicaciones: Ubicacion[];
  entrenadores: Entrenador[];
  valores?: ValoresHorario;
}) {
  const duracion = partirDuracion(valores?.duracion ?? 90);
  return (
    <>
      <div className="field">
        <label htmlFor={`${prefijo}-titulo`}>Nombre</label>
        <input id={`${prefijo}-titulo`} name="titulo" maxLength={maximoTitulo} defaultValue={valores?.titulo ?? ""} aria-describedby={`${prefijo}-titulo-ayuda`} />
        <p id={`${prefijo}-titulo-ayuda`} className="field-help">Opcional solo en entrenamientos.</p>
      </div>
      <div className="field-row">
        <div className="field field-grow">
          <label htmlFor={`${prefijo}-fecha`}>Fecha</label>
          <input id={`${prefijo}-fecha`} name="fecha" type="date" required defaultValue={valores?.fecha} />
        </div>
        <div className="field field-grow">
          <label htmlFor={`${prefijo}-hora`}>Hora de inicio</label>
          <input id={`${prefijo}-hora`} name="hora" type="time" required defaultValue={valores?.hora} />
        </div>
        <div className="field">
          <label htmlFor={`${prefijo}-duracion`}>Duración</label>
          <span className="duracion">
            <input id={`${prefijo}-duracion`} name="duracion" type="number" min={1} step={1} required defaultValue={duracion.cantidad} />
            <select name="unidad" aria-label="Unidad de la duración" defaultValue={duracion.unidad}>
              <option value="minutos">minutos</option>
              <option value="horas">horas</option>
              <option value="dias">días</option>
            </select>
          </span>
        </div>
      </div>
      <fieldset>
        <legend>Categorías</legend>
        <div className="choice-row">
          {categorias
            .filter((c) => c.archivado_en === null || valores?.categorias.includes(c.id))
            .map((c) => (
              <label key={c.id} className="choice">
                <input type="checkbox" name="categorias" value={c.id} defaultChecked={valores?.categorias.includes(c.id)} /> {c.nombre}
              </label>
            ))}
        </div>
        <p className="field-help">Sin marcar ninguna, es para todo el equipo.</p>
      </fieldset>
      <div className="field-row">
        <Selector id={`${prefijo}-ubicacion`} nombre="ubicacion" etiqueta="Ubicación" vacio="Por definir" opciones={ubicaciones} valor={valores?.ubicacionId} />
        <Selector id={`${prefijo}-entrenador`} nombre="entrenador" etiqueta="Entrenador" vacio="Sin asignar" opciones={entrenadores} valor={valores?.entrenadorId} />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-punto`}>Punto de encuentro (opcional)</label>
        <input id={`${prefijo}-punto`} name="punto" maxLength={maximoPunto} defaultValue={valores?.punto ?? ""} />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-descripcion`}>Indicaciones (opcional)</label>
        <textarea id={`${prefijo}-descripcion`} name="descripcion" rows={3} maxLength={maximoDescripcion} defaultValue={valores?.descripcion ?? ""} />
      </div>
    </>
  );
}
