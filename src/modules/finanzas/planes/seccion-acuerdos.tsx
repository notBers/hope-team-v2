import type { EstadoFormulario } from "../../academia/admin/acciones";
import { FormularioAccion } from "../../academia/admin/formulario-accion";
import { formatMxn } from "../../../shared/format-mxn";
import { anularBeneficio, anularPlan, asignarPlan, finalizarBeneficio, finalizarPlan, registrarBeneficio } from "./acciones";
import type { Beneficio, Plan, PlanAlumno } from "./datos";
import { maximoMotivo, modalidades, tiposBeneficio } from "./validacion";
import {
  describirValor,
  estadoPeriodo,
  formatearDia,
  importeReferencia,
  tarifaEn,
  textoEstadoPeriodo,
  textoModalidad,
  textoPeriodicidad,
  textoTipoBeneficio,
  type Referencia,
} from "./vigencia";

type Props = {
  alumnoId: string;
  hoy: string;
  editable: boolean;
  matriculado: boolean;
  planes: Plan[];
  asignaciones: PlanAlumno[];
  beneficios: Beneficio[];
};

function textoReferencia(r: Referencia): string {
  switch (r.tipo) {
    case "sin_tarifa":
      return "El plan no tiene tarifa vigente.";
    case "tarifa":
      return `Tarifa ${formatMxn(r.centavos)}.`;
    case "con_beneficio":
      return `Tarifa ${formatMxn(r.tarifa)}; con el beneficio, ${formatMxn(r.centavos)}.`;
    case "acumulacion_pendiente":
      return `Tarifa ${formatMxn(r.tarifa)} y ${r.beneficios} beneficios vigentes. La acumulación no está confirmada: revisa el importe a mano.`;
  }
}

function periodo(desde: string, hasta: string | null) {
  return hasta ? `${formatearDia(desde)} – ${formatearDia(hasta)}` : `Desde ${formatearDia(desde)}`;
}

// Fin y anulación de un plan o beneficio. Finalizar acorta la vigencia; anular
// corrige un registro erróneo y lo conserva con su motivo.
function Correcciones({
  nombre,
  prefijo,
  finalizar,
  anular,
}: {
  nombre: string;
  prefijo: string;
  finalizar: (previo: EstadoFormulario, form: FormData) => Promise<EstadoFormulario>;
  anular: (previo: EstadoFormulario, form: FormData) => Promise<EstadoFormulario>;
}) {
  return (
    <details className="admin-details">
      <summary>Finalizar o anular</summary>
      <FormularioAccion accion={finalizar} boton="Guardar fin" enviando="Guardando…" variante="secundario" etiqueta={`Finalizar ${nombre}`} className="admin-inline">
        <div className="field field-medium">
          <label htmlFor={`${prefijo}-hasta`}>Último día</label>
          <input id={`${prefijo}-hasta`} name="hasta" type="date" required />
        </div>
      </FormularioAccion>
      <FormularioAccion accion={anular} boton="Anular" enviando="Anulando…" variante="secundario" etiqueta={`Anular ${nombre}`} className="admin-inline">
        <div className="field field-grow">
          <label htmlFor={`${prefijo}-motivo`}>Motivo de la anulación</label>
          <input id={`${prefijo}-motivo`} name="motivo" maxLength={maximoMotivo} required />
        </div>
      </FormularioAccion>
    </details>
  );
}

export function SeccionAcuerdos({ alumnoId, hoy, editable, matriculado, planes, asignaciones, beneficios }: Props) {
  const planPorId = new Map(planes.map((p) => [p.id, p]));
  const nombrePlan = (id: string) => planPorId.get(id)?.nombre ?? "Plan";
  const activos = planes.filter((p) => p.archivado_en === null);
  const vigentesHoy = asignaciones.filter((a) => estadoPeriodo(a, hoy) === "vigente");
  const conBeneficioPosible = [...new Set(asignaciones.filter((a) => a.anulado_en === null).map((a) => a.plan_id))];

  return (
    <section className="admin-card admin-card-wide" aria-labelledby="acuerdos-titulo">
      <h2 id="acuerdos-titulo">Plan y beneficios</h2>

      {vigentesHoy.length > 0 ? (
        <ul className="admin-links" aria-label="Importe de referencia de hoy">
          {vigentesHoy.map((a) => {
            const plan = planPorId.get(a.plan_id);
            const tarifa = plan ? tarifaEn(plan.tarifas, hoy) : null;
            const aplicables = beneficios.filter((b) => b.asignacion_id === a.id && estadoPeriodo(b, hoy) === "vigente");
            return (
              <li key={a.id}>
                <div>
                  <strong>{nombrePlan(a.plan_id)}</strong>
                  <span className="muted">
                    {plan ? `${textoPeriodicidad[plan.periodicidad]}. ` : ""}
                    {textoReferencia(importeReferencia(tarifa?.importe_centavos ?? null, aplicables))}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="admin-sections acuerdos-columnas">
        <div>
          <h3>Planes</h3>
          {asignaciones.length === 0 ? <p className="empty-note">Sin plan asignado.</p> : null}
          <ol className="admin-history acuerdos-lista" aria-label="Planes del alumno">
            {asignaciones.map((a) => {
              const estado = estadoPeriodo(a, hoy);
              return (
                <li key={a.id}>
                  <div>
                    <strong>{nombrePlan(a.plan_id)}</strong> <span className="estado-tag">{textoEstadoPeriodo[estado]}</span>
                    <span className="acuerdo-detalle">{periodo(a.vigente_desde, a.vigente_hasta)}</span>
                    {a.motivo_anulacion ? <span className="acuerdo-detalle">Motivo de la anulación: {a.motivo_anulacion}</span> : null}
                  </div>
                  {editable && estado !== "anulado" ? (
                    <Correcciones
                      nombre={`plan ${nombrePlan(a.plan_id)}`}
                      prefijo={`plan-${a.id}`}
                      finalizar={finalizarPlan.bind(null, alumnoId, a.id)}
                      anular={anularPlan.bind(null, alumnoId, a.id)}
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>
          {editable && matriculado && activos.length > 0 ? (
            <>
              <h3>Asignar plan</h3>
              <FormularioAccion accion={asignarPlan.bind(null, alumnoId)} boton="Asignar plan" enviando="Guardando…" etiqueta="Asignar plan" limpiarAlGuardar>
                <div className="field">
                  <label htmlFor="asignar-plan">Plan</label>
                  <select id="asignar-plan" name="plan" defaultValue="" required>
                    <option value="" disabled>
                      Elige un plan
                    </option>
                    {activos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-pair">
                  <div className="field">
                    <label htmlFor="asignar-desde">Desde</label>
                    <input id="asignar-desde" name="desde" type="date" defaultValue={hoy} required />
                  </div>
                  <div className="field">
                    <label htmlFor="asignar-hasta">Hasta (opcional)</label>
                    <input id="asignar-hasta" name="hasta" type="date" />
                  </div>
                </div>
              </FormularioAccion>
            </>
          ) : null}
          {editable && !matriculado ? <p className="empty-note">Asigna un grupo para matricularlo antes de registrar su plan.</p> : null}
        </div>

        <div>
          <h3>Beneficios y excepciones</h3>
          {beneficios.length === 0 ? <p className="empty-note">Sin beneficios registrados.</p> : null}
          <ol className="admin-history acuerdos-lista" aria-label="Beneficios del alumno">
            {beneficios.map((b) => {
              const estado = estadoPeriodo(b, hoy);
              return (
                <li key={b.id}>
                  <div>
                    <strong>
                      {textoTipoBeneficio[b.tipo]}: {describirValor(b)}
                    </strong>{" "}
                    <span className="estado-tag">{textoEstadoPeriodo[estado]}</span>
                    <span className="acuerdo-detalle">
                      {nombrePlan(b.plan_id)} · {periodo(b.vigente_desde, b.vigente_hasta)}
                    </span>
                    <span className="acuerdo-detalle">Motivo: {b.motivo}</span>
                    {b.motivo_anulacion ? <span className="acuerdo-detalle">Motivo de la anulación: {b.motivo_anulacion}</span> : null}
                  </div>
                  {editable && estado !== "anulado" ? (
                    <Correcciones
                      nombre={`${textoTipoBeneficio[b.tipo].toLowerCase()} ${describirValor(b)}`}
                      prefijo={`beneficio-${b.id}`}
                      finalizar={finalizarBeneficio.bind(null, alumnoId, b.id)}
                      anular={anularBeneficio.bind(null, alumnoId, b.id)}
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>
          {editable && conBeneficioPosible.length > 0 ? (
            <>
              <h3>Registrar beneficio</h3>
              <FormularioAccion accion={registrarBeneficio.bind(null, alumnoId)} boton="Registrar beneficio" enviando="Guardando…" etiqueta="Registrar beneficio" limpiarAlGuardar>
                <div className="field-pair">
                  <div className="field">
                    <label htmlFor="beneficio-tipo">Tipo</label>
                    <select id="beneficio-tipo" name="tipo" defaultValue="beca">
                      {tiposBeneficio.map((t) => (
                        <option key={t} value={t}>
                          {textoTipoBeneficio[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="beneficio-plan">Plan</label>
                    <select id="beneficio-plan" name="plan" defaultValue={conBeneficioPosible[0]}>
                      {conBeneficioPosible.map((id) => (
                        <option key={id} value={id}>
                          {nombrePlan(id)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field-pair">
                  <div className="field">
                    <label htmlFor="beneficio-modalidad">Cómo se aplica</label>
                    <select id="beneficio-modalidad" name="modalidad" defaultValue="porcentaje">
                      {modalidades.map((m) => (
                        <option key={m} value={m}>
                          {textoModalidad[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="beneficio-valor">Porcentaje o importe en pesos</label>
                    <input id="beneficio-valor" name="valor" inputMode="decimal" required />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="beneficio-motivo">Motivo</label>
                  <input id="beneficio-motivo" name="motivo" maxLength={maximoMotivo} required />
                </div>
                <div className="field-pair">
                  <div className="field">
                    <label htmlFor="beneficio-desde">Desde</label>
                    <input id="beneficio-desde" name="desde" type="date" defaultValue={hoy} required />
                  </div>
                  <div className="field">
                    <label htmlFor="beneficio-hasta">Hasta (opcional)</label>
                    <input id="beneficio-hasta" name="hasta" type="date" />
                  </div>
                </div>
              </FormularioAccion>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
