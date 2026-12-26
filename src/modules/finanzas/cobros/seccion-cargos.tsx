import { randomUUID } from "node:crypto";
import { FormularioAccion } from "../../academia/admin/formulario-accion";
import type { Plan, PlanAlumno } from "../planes/datos";
import { maximoMotivo } from "../planes/validacion";
import { formatearDia } from "../planes/vigencia";
import { anularCargo, aplicarSaldo, emitirCargo } from "./acciones";
import { CargarMas } from "../../../shared/cargar-mas";
import { VolverAFila } from "../../../shared/volver-a-fila";
import type { Cargo, OperacionSaldo, Tramo } from "./datos";
import { describirPeriodo, mesDe, saldoCargo, venceSugerido } from "./saldos";
import { TablaCargos } from "./tabla-cargos";

type Props = {
  alumnoId: string;
  hoy: string;
  editable: boolean;
  planes: Plan[];
  asignaciones: PlanAlumno[];
  abiertos: Cargo[];
  historial: Tramo<Cargo>;
  masHistorial: string | null;
  operacionesSaldo: Map<string, OperacionSaldo>;
};

// Emisión explícita de cargos en la ficha del alumno. Sin importe, la base lo
// calcula con la tarifa y el beneficio del período; si el cálculo depende de
// una regla no confirmada, pide el importe y el motivo.
export function SeccionCargos({ alumnoId, hoy, editable, planes, asignaciones, abiertos, historial, masHistorial, operacionesSaldo }: Props) {
  const nombrePlan = new Map(planes.map((p) => [p.id, p.nombre]));
  const cobrables = asignaciones.filter((a) => a.anulado_en === null);
  const mes = mesDe(hoy);
  const acciones = (cargo: Cargo) => {
    const operacion = operacionesSaldo.get(cargo.id);
    const pendiente = saldoCargo(cargo, cargo.aplicado) > 0;
    const revision =
      pendiente && operacion?.estado === "revision" ? (
        <span className="cargo-detalle cargo-revision">Saldo a favor sin aplicar: {operacion.motivo}</span>
      ) : null;
    const reintento =
      editable && pendiente ? (
        <FormularioAccion
          accion={aplicarSaldo.bind(null, cargo.id, alumnoId)}
          boton="Aplicar saldo a favor"
          enviando="Aplicando…"
          variante="secundario"
          etiqueta={`Aplicar saldo a favor al cargo de ${describirPeriodo(cargo.periodo_desde, cargo.periodo_hasta)}`}
          className="admin-inline"
        >
          <input type="hidden" name="clave" value={randomUUID()} />
        </FormularioAccion>
      ) : null;
    const anular =
      editable && cargo.anulado_en === null && cargo.aplicado === 0 ? (
        <details className="admin-details">
          <summary>Anular</summary>
          <FormularioAccion
            accion={anularCargo.bind(null, cargo.id, alumnoId)}
            boton="Anular cargo"
            enviando="Anulando…"
            variante="secundario"
            etiqueta={`Anular cargo de ${describirPeriodo(cargo.periodo_desde, cargo.periodo_hasta)}`}
            className="admin-inline"
          >
            <div className="field field-grow">
              <label htmlFor={`anular-${cargo.id}`}>Motivo de la anulación</label>
              <input id={`anular-${cargo.id}`} name="motivo" maxLength={maximoMotivo} required />
            </div>
          </FormularioAccion>
        </details>
      ) : null;
    return (
      <>
        {revision}
        {reintento}
        {anular}
      </>
    );
  };

  return (
    <section className="admin-card admin-card-wide" aria-labelledby="cargos-titulo">
      <h2 id="cargos-titulo">Cargos</h2>
      <p className="admin-fact">
        Un cargo conserva el importe con que se emitió aunque después cambie la tarifa. Si la familia tiene saldo a favor, se descuenta al emitirlo.
      </p>
      {editable && cobrables.length > 0 ? (
        <FormularioAccion accion={emitirCargo.bind(null, alumnoId)} boton="Emitir cargo" enviando="Emitiendo…" etiqueta="Emitir cargo" limpiarAlGuardar>
          <input type="hidden" name="clave" value={randomUUID()} />
          <div className="field">
            <label htmlFor="cargo-asignacion">Plan</label>
            <select id="cargo-asignacion" name="asignacion" required defaultValue={cobrables.length === 1 ? cobrables[0].id : ""}>
              <option value="" disabled>
                Elige un plan del alumno
              </option>
              {cobrables.map((a) => (
                <option key={a.id} value={a.id}>
                  {nombrePlan.get(a.plan_id) ?? "Plan"} ({a.vigente_hasta ? `${formatearDia(a.vigente_desde)} – ${formatearDia(a.vigente_hasta)}` : `desde ${formatearDia(a.vigente_desde)}`})
                </option>
              ))}
            </select>
          </div>
          <div className="field-pair">
            <div className="field">
              <label htmlFor="cargo-desde">Período desde</label>
              <input id="cargo-desde" name="desde" type="date" required defaultValue={mes.desde} />
            </div>
            <div className="field">
              <label htmlFor="cargo-hasta">Período hasta</label>
              <input id="cargo-hasta" name="hasta" type="date" required defaultValue={mes.hasta} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="cargo-vence">Vence el</label>
            <input id="cargo-vence" name="vence" type="date" required defaultValue={venceSugerido(mes.desde)} />
          </div>
          <div className="field-pair">
            <div className="field">
              <label htmlFor="cargo-importe">Importe en USD (opcional)</label>
              <input id="cargo-importe" name="importe" inputMode="decimal" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="cargo-motivo">Motivo del importe</label>
              <input id="cargo-motivo" name="motivo" maxLength={maximoMotivo} autoComplete="off" />
            </div>
          </div>
          <p className="field-help">
            Déjalo vacío para usar la tarifa y los beneficios del alumno.
          </p>
        </FormularioAccion>
      ) : editable ? (
        <p className="empty-note">Asigna un plan al alumno para poder emitir cargos.</p>
      ) : null}
      <h3 className="historial-subtitulo">Por cobrar</h3>
      {abiertos.length === 0 ? (
        <p className="empty-note">No hay cargos por cobrar.</p>
      ) : (
        <TablaCargos cargos={abiertos} hoy={hoy} etiqueta="Cargos por cobrar" acciones={acciones} />
      )}
      <h3 className="historial-subtitulo">Pagados y anulados</h3>
      {historial.total === 0 ? (
        <p className="empty-note">Todavía no hay cargos pagados ni anulados.</p>
      ) : (
        <TablaCargos cargos={historial.filas} hoy={hoy} etiqueta="Cargos pagados y anulados" acciones={acciones} />
      )}
      <CargarMas mostradas={historial.filas.length} total={historial.total} tope={historial.tope} que="cargos" href={masHistorial} />
      <VolverAFila />
    </section>
  );
}
