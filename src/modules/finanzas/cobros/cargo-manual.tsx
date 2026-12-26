import { randomUUID } from "node:crypto";
import { FormularioAccion } from "../../academia/admin/formulario-accion";
import { maximoMotivo } from "../planes/validacion";
import { crearCargoManual } from "./acciones";

// Cargo que no sale de un plan, un pedido ni un voucher.
export function FormularioCargoManual({ areaId, hoy, cuentas, cuentaFija }: { areaId: string; hoy: string; cuentas?: { id: string; nombre: string }[]; cuentaFija?: string }) {
  return (
    <details className="admin-details fin-nuevo-cargo">
      <summary className="secondary-action admin-button">Nuevo cargo</summary>
      <FormularioAccion accion={crearCargoManual} boton="Crear cargo" enviando="Creando…" etiqueta="Nuevo cargo" limpiarAlGuardar>
        <input type="hidden" name="clave" value={randomUUID()} />
        <input type="hidden" name="p_area" value={areaId} />
        {cuentaFija ? (
          <input type="hidden" name="familia" value={cuentaFija} />
        ) : (
          <div className="field">
            <label htmlFor="cargo-manual-cuenta">Cuenta</label>
            <select id="cargo-manual-cuenta" name="familia" required defaultValue="">
              <option value="" disabled>
                Elige una cuenta
              </option>
              {(cuentas ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="cargo-manual-concepto">Concepto</label>
          <input id="cargo-manual-concepto" name="concepto" maxLength={120} required autoComplete="off" />
        </div>
        <div className="field-pair">
          <div className="field">
            <label htmlFor="cargo-manual-importe">Importe</label>
            <input id="cargo-manual-importe" name="importe" inputMode="decimal" required autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="cargo-manual-vence">Vence</label>
            <input id="cargo-manual-vence" name="vence" type="date" defaultValue={hoy} required />
          </div>
        </div>
        <div className="field">
          <label htmlFor="cargo-manual-motivo">Motivo</label>
          <input id="cargo-manual-motivo" name="motivo" maxLength={maximoMotivo} required autoComplete="off" />
        </div>
      </FormularioAccion>
    </details>
  );
}
