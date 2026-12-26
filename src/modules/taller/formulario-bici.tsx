import { FormularioAccion } from "../academia/admin/formulario-accion";
import { guardarBicicleta } from "./acciones";
import { CamposBici } from "./campos";
import type { BicicletaPropia, Cuenta, Rider } from "./datos";

export function FormularioBici({ id, bici, cuentas, riders }: { id: string; bici?: BicicletaPropia; cuentas: Cuenta[]; riders: Rider[] }) {
  return (
    <FormularioAccion accion={guardarBicicleta.bind(null, id)} boton={bici ? "Guardar cambios" : "Agregar bici"} enviando="Guardando…" etiqueta="Datos de la bici">
      {bici ? (
        <input type="hidden" name="familia" value={bici.familia_id} />
      ) : cuentas.length === 1 ? (
        <input type="hidden" name="familia" value={cuentas[0].id} />
      ) : (
        <div className="field">
          <label htmlFor="familia">Cuenta</label>
          <select id="familia" name="familia" defaultValue={cuentas[0]?.id}>
            {cuentas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
      )}
      {bici ? null : <input type="hidden" name="alta" value="si" />}
      {riders.length > 0 ? (
        <div className="field">
          <label htmlFor="alumno">Quién la usa</label>
          <select id="alumno" name="alumno" defaultValue={bici?.alumno_id ?? ""}>
            <option value="">Sin especificar</option>
            {riders.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nombre}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <CamposBici bici={bici} />
    </FormularioAccion>
  );
}
