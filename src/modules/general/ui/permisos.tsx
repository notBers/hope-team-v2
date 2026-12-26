import type { PermisoArea } from "../validacion";

// Un selector por área: sin acceso, consulta o gestión.
export function CamposPermisos({ prefijo, areas, actuales = [] }: { prefijo: string; areas: { id: string; nombre: string }[]; actuales?: PermisoArea[] }) {
  return (
    <div className="field-pair">
      {areas.map((a) => (
        <div className="field" key={a.id}>
          <label htmlFor={`${prefijo}-${a.id}`}>{a.nombre}</label>
          <select id={`${prefijo}-${a.id}`} name={`nivel-${a.id}`} defaultValue={actuales.find((p) => p.area_id === a.id)?.nivel ?? ""}>
            <option value="">Sin acceso</option>
            <option value="consulta">Consulta</option>
            <option value="gestion">Gestión</option>
          </select>
        </div>
      ))}
    </div>
  );
}
