import { cambiarArea } from "./acciones";
import type { Area } from "./tipos";

// Cambiar de área cambia todas las cifras: por eso es explícito y siempre visible.
export function SelectorArea({ areas, activa }: { areas: Area[]; activa: Area | null }) {
  if (!activa) return null;
  if (areas.length === 1)
    return (
      <p className="area-fija" data-area={activa.clave}>
        <span className="area-marca" />
        {activa.nombre}
      </p>
    );
  return (
    <form action={cambiarArea} className="area-selector" aria-label="Área financiera">
      {areas.map((a) => (
        <button key={a.id} name="area" value={a.id} data-area={a.clave} aria-pressed={a.id === activa.id}>
          <span className="area-marca" />
          {a.nombre}
        </button>
      ))}
    </form>
  );
}

export function EtiquetaArea({ area }: { area: { clave: string; nombre: string } }) {
  return (
    <span className="area-etiqueta" data-area={area.clave}>
      <span className="area-marca" />
      {area.nombre}
    </span>
  );
}
