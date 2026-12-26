import type { Recurso } from "./datos";
import { maximoTitulo } from "./validacion";

// Campos del horario compartidos por la programación y los cambios. El prefijo
// mantiene únicos los identificadores cuando hay varios formularios en la página.

function SelectorRecurso({ id, nombre, etiqueta, opciones, valor, actual }: {
  id: string;
  nombre: string;
  etiqueta: string;
  opciones: Recurso[];
  valor?: string;
  actual?: string;
}) {
  const activas = opciones.filter((o) => o.archivado_en === null);
  const archivada = valor && !activas.some((o) => o.id === valor);
  return (
    <div className="field field-grow">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} name={nombre} required defaultValue={valor ?? ""}>
        <option value="" disabled>
          Elige una opción
        </option>
        {archivada ? <option value={valor}>{actual ?? "Actual"} (archivada)</option> : null}
        {activas.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nombre}
          </option>
        ))}
      </select>
    </div>
  );
}

export function CamposHorario({
  prefijo,
  canchas,
  entrenadores,
  valores,
}: {
  prefijo: string;
  canchas: Recurso[];
  entrenadores: Recurso[];
  valores?: { fecha: string; hora: string; duracion: number; canchaId: string; cancha: string; entrenadorId: string; entrenador: string; titulo: string | null };
}) {
  return (
    <>
      <div className="field-row">
        <div className="field field-grow">
          <label htmlFor={`${prefijo}-fecha`}>Fecha</label>
          <input id={`${prefijo}-fecha`} name="fecha" type="date" required defaultValue={valores?.fecha} />
        </div>
        <div className="field field-grow">
          <label htmlFor={`${prefijo}-hora`}>Hora de inicio</label>
          <input id={`${prefijo}-hora`} name="hora" type="time" required defaultValue={valores?.hora} />
        </div>
        <div className="field field-grow">
          <label htmlFor={`${prefijo}-duracion`}>Duración en minutos</label>
          <input id={`${prefijo}-duracion`} name="duracion" type="number" min={15} max={480} step={5} required defaultValue={valores?.duracion ?? 90} />
        </div>
      </div>
      <div className="field-row">
        <SelectorRecurso id={`${prefijo}-cancha`} nombre="cancha" etiqueta="Cancha" opciones={canchas} valor={valores?.canchaId} actual={valores?.cancha} />
        <SelectorRecurso
          id={`${prefijo}-entrenador`}
          nombre="entrenador"
          etiqueta="Responsable"
          opciones={entrenadores}
          valor={valores?.entrenadorId}
          actual={valores?.entrenador}
        />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-titulo`}>Título o rival</label>
        <input
          id={`${prefijo}-titulo`}
          name="titulo"
          maxLength={maximoTitulo}
          defaultValue={valores?.titulo ?? ""}
          aria-describedby={`${prefijo}-titulo-ayuda`}
        />
        <p id={`${prefijo}-titulo-ayuda`} className="field-help">Obligatorio en partidos, por ejemplo «Leones vs. Club Ficticio». Opcional en entrenamientos.</p>
      </div>
    </>
  );
}
