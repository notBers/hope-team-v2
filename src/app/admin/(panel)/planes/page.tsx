import type { Metadata } from "next";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { maximoTexto } from "../../../../modules/academia/admin/validacion";
import { exigirArea } from "../../../../modules/areas/areas";
import { Encabezado } from "../../../../modules/finanzas/encabezado";
import { guardarConfiguracion } from "../../../../modules/finanzas/emision/acciones";
import { configuracionEn, listarConfiguraciones, type ConfiguracionEmision } from "../../../../modules/finanzas/emision/datos";
import { periodoPorEmitir, proximosCargos, textoParciales } from "../../../../modules/finanzas/emision/textos";
import { reglasParciales } from "../../../../modules/finanzas/emision/validacion";
import { anularTarifa, archivarPlan, crearTarifa, guardarPlan, guardarRegla } from "../../../../modules/finanzas/planes/acciones";
import { listarPlanes, listarReglas, type Plan, type Regla } from "../../../../modules/finanzas/planes/datos";
import { maximoDescripcion, maximoMotivo, modosSolicitud, periodicidades, tiposPlan, type ModoSolicitud } from "../../../../modules/finanzas/planes/validacion";
import {
  estadoTarifa,
  formatearDia,
  hoyEnMexicoIso,
  tarifaEn,
  textoEstadoTarifa,
  textoPeriodicidad,
  textoTipoPlan,
} from "../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Planes y servicios" };

const textoModo: Record<ModoSolicitud, string> = {
  directo: "Se cobra de inmediato",
  aprobacion: "Requiere aprobación",
  voucher: "Abre un voucher de taller",
};

// Sin módulo de academia el área solo vende servicios.
type AreaPlan = { id: string; conAlumnos: boolean; conTaller: boolean };

function CamposPlan({ prefijo, area, plan }: { prefijo: string; area: AreaPlan; plan?: Plan }) {
  return (
    <>
      <input type="hidden" name="id" value={plan?.id ?? ""} />
      <input type="hidden" name="p_area" value={area.id} />
      <div className="field field-grow">
        <label htmlFor={`${prefijo}-nombre`}>Nombre</label>
        <input id={`${prefijo}-nombre`} name="nombre" defaultValue={plan?.nombre} maxLength={maximoTexto} required />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-tipo`}>Tipo</label>
        <select id={`${prefijo}-tipo`} name="tipo" defaultValue={plan?.tipo ?? (area.conAlumnos ? "mensualidad" : "servicio")}>
          {tiposPlan.filter((t) => area.conAlumnos || t === "servicio").map((t) => (
            <option key={t} value={t}>
              {textoTipoPlan[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-periodicidad`}>Periodicidad</label>
        <select id={`${prefijo}-periodicidad`} name="periodicidad" defaultValue={plan?.periodicidad ?? "mensual"}>
          {periodicidades.map((p) => (
            <option key={p} value={p}>
              {textoPeriodicidad[p]}
            </option>
          ))}
        </select>
      </div>
      <div className="field fin-ancho">
        <label htmlFor={`${prefijo}-descripcion`}>Descripción (opcional)</label>
        <textarea id={`${prefijo}-descripcion`} name="descripcion" rows={2} maxLength={maximoDescripcion} defaultValue={plan?.descripcion ?? ""} />
      </div>
      <div className="field">
        <label htmlFor={`${prefijo}-modo`}>Al solicitarlo</label>
        <select id={`${prefijo}-modo`} name="modo" defaultValue={plan?.modo_solicitud ?? "aprobacion"}>
          {modosSolicitud.filter((m) => area.conTaller || m !== "voucher" || plan?.modo_solicitud === "voucher").map((m) => (
            <option key={m} value={m}>
              {textoModo[m]}
            </option>
          ))}
        </select>
      </div>
      <label className="choice">
        <input type="checkbox" name="solicitable" value="si" defaultChecked={plan?.solicitable ?? false} />
        Se puede solicitar desde el portal
      </label>
    </>
  );
}

function textoConfiguracion(c: ConfiguracionEmision, periodicidad: string): string {
  if (!c.activa) return `En pausa desde el ${formatearDia(c.vigente_desde)}.`;
  const anticipo = c.dias_anticipacion === 0 ? "el primer día del período" : `${c.dias_anticipacion} ${c.dias_anticipacion === 1 ? "día" : "días"} antes del período`;
  const vence = c.dias_vencimiento === 0 ? "vence el primer día" : `vence ${c.dias_vencimiento} ${c.dias_vencimiento === 1 ? "día" : "días"} después del inicio`;
  return `Desde el período del ${formatearDia(c.inicio)} (${periodicidad === "semanal" ? "semanal" : "mensual"}): se emite ${anticipo} y ${vence}. Parciales: ${textoParciales[c.parciales].toLowerCase()}.`;
}

// Configuración de la emisión automática: versiones que rigen hacia adelante.
function EmisionPlan({ plan, configuraciones, hoy, editable }: { plan: Plan; configuraciones: ConfiguracionEmision[]; hoy: string; editable: boolean }) {
  if (plan.periodicidad !== "mensual" && plan.periodicidad !== "semanal") return null;
  const propias = configuraciones.filter((c) => c.plan_id === plan.id);
  const vigente = configuracionEn(propias, plan.id, hoy);
  const programadas = propias.filter((c) => c.vigente_desde > hoy).reverse();
  const anteriores = propias.filter((c) => c.vigente_desde <= hoy && c.id !== vigente?.id);
  const base = programadas.at(-1) ?? vigente;
  const anticipacion = base?.dias_anticipacion ?? (plan.periodicidad === "semanal" ? 0 : 5);
  const inicio = base?.inicio ?? periodoPorEmitir(plan.periodicidad, hoy, anticipacion + (plan.periodicidad === "semanal" ? 7 : 31)).desde;
  const id = plan.id;
  const proximos = vigente?.activa && plan.archivado_en === null ? proximosCargos(plan.periodicidad, hoy, vigente) : [];
  return (
    <>
      <h3>Cobro automático</h3>
      <p className="admin-fact">{vigente ? textoConfiguracion(vigente, plan.periodicidad) : "Sin configurar: los cargos se crean a mano."}</p>
      {proximos.length > 0 ? (
        <ul className="admin-history" aria-label={`Próximos cargos de ${plan.nombre}`}>
          {proximos.map((p) => (
            <li key={p.desde}>
              <strong>Se emite el {formatearDia(p.emite)}</strong>
              <span>
                Período del {formatearDia(p.desde)} al {formatearDia(p.hasta)} · vence {formatearDia(p.vence)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {programadas.length > 0 || anteriores.length > 0 ? (
        <ol className="admin-history plan-emision" aria-label={`Versiones de la emisión de ${plan.nombre}`}>
          {programadas.map((c) => (
            <li key={c.id}>
              <div>
                Desde el {formatearDia(c.vigente_desde)} <span className="estado-tag">Programada</span>
              </div>
              <span className="muted">{textoConfiguracion(c, plan.periodicidad)}</span>
            </li>
          ))}
          {anteriores.map((c) => (
            <li key={c.id} className="tarifa-anterior">
              <div>
                Desde el {formatearDia(c.vigente_desde)} <span className="estado-tag">Anterior</span>
              </div>
              <span className="muted">{textoConfiguracion(c, plan.periodicidad)}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {editable && plan.archivado_en === null ? (
        <details className="admin-details">
          <summary>{vigente || programadas.length > 0 ? "Cambiar el cobro automático" : "Configurar el cobro automático"}</summary>
          <FormularioAccion
            accion={guardarConfiguracion.bind(null, id, plan.periodicidad)}
            boton="Guardar configuración"
            enviando="Guardando…"
            etiqueta={`Cobro automático de ${plan.nombre}`}
            className="plan-emision-form"
          >
            <p className="field-help">Lo que guardes se usa para los períodos que empiecen desde la fecha que elijas. Los cargos que ya emitiste no cambian.</p>
            <div className="field-pair">
              <div className="field">
                <label htmlFor={`emision-${id}-vigente`}>Rige desde</label>
                <input id={`emision-${id}-vigente`} name="vigente_desde" type="date" min={hoy} defaultValue={hoy} required />
              </div>
              <div className="field">
                <label htmlFor={`emision-${id}-activa`}>Cobro</label>
                <select id={`emision-${id}-activa`} name="activa" defaultValue={base?.activa === false ? "no" : "si"}>
                  <option value="si">Automática</option>
                  <option value="no">En pausa</option>
                </select>
              </div>
            </div>
            <div className="field-pair">
              <div className="field">
                <label htmlFor={`emision-${id}-inicio`}>Primer período automático</label>
                <input id={`emision-${id}-inicio`} name="inicio" type="date" defaultValue={inicio} required aria-describedby={`emision-${id}-inicio-ayuda`} />
                <span id={`emision-${id}-inicio-ayuda`} className="field-help">
                  {plan.periodicidad === "semanal" ? "Un lunes." : "El día 1 de un mes."}
                </span>
              </div>
              <div className="field">
                <label htmlFor={`emision-${id}-parciales`}>Períodos parciales</label>
                <select id={`emision-${id}-parciales`} name="parciales" defaultValue={base?.parciales ?? "revision"}>
                  {reglasParciales.map((r) => (
                    <option key={r} value={r}>
                      {textoParciales[r]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field-pair">
              <div className="field">
                <label htmlFor={`emision-${id}-anticipacion`}>Días de anticipación</label>
                <input
                  id={`emision-${id}-anticipacion`}
                  name="anticipacion"
                  inputMode="numeric"
                  defaultValue={anticipacion}
                  required
                  aria-describedby={`emision-${id}-anticipacion-ayuda`}
                />
                <span id={`emision-${id}-anticipacion-ayuda`} className="field-help">
                  {plan.periodicidad === "semanal" ? "De 0 a 6 días antes del lunes." : "De 0 a 31 días antes del día 1."}
                </span>
              </div>
              <div className="field">
                <label htmlFor={`emision-${id}-vencimiento`}>Días hasta el vencimiento</label>
                <input
                  id={`emision-${id}-vencimiento`}
                  name="vencimiento"
                  inputMode="numeric"
                  defaultValue={base?.dias_vencimiento ?? (plan.periodicidad === "semanal" ? 2 : 4)}
                  required
                  aria-describedby={`emision-${id}-vencimiento-ayuda`}
                />
                <span id={`emision-${id}-vencimiento-ayuda`} className="field-help">
                  Desde el inicio del período, de 0 a 60.
                </span>
              </div>
            </div>
          </FormularioAccion>
        </details>
      ) : null}
    </>
  );
}

function TarjetaPlan({
  plan,
  hoy,
  configuraciones,
  area,
  editable,
}: {
  plan: Plan;
  hoy: string;
  configuraciones: ConfiguracionEmision[];
  area: AreaPlan;
  editable: boolean;
}) {
  const archivado = plan.archivado_en !== null;
  const vigente = tarifaEn(plan.tarifas, hoy);
  const id = plan.id;
  return (
    <section className={`admin-card plan-card${archivado ? " is-archived" : ""}`} aria-labelledby={`plan-${id}`}>
      <h2 id={`plan-${id}`}>
        {plan.nombre}
        {archivado ? <span className="status-tag">Archivado</span> : null}
      </h2>
      <p className="admin-fact">
        {textoTipoPlan[plan.tipo]} · {textoPeriodicidad[plan.periodicidad]} ·{" "}
        {vigente ? (
          <>
            Tarifa vigente <strong>{formatMxn(vigente.importe_centavos)}</strong>
          </>
        ) : (
          "Sin tarifa vigente"
        )}
      </p>
      {plan.descripcion ? <p>{plan.descripcion}</p> : null}
      <p className="field-help">
        {plan.solicitable ? `Se solicita desde el portal · ${textoModo[plan.modo_solicitud]}` : "No se solicita desde el portal"}
      </p>

      <h3>Tarifas</h3>
      {plan.tarifas.length === 0 ? <p className="empty-note">Todavía no tiene tarifas.</p> : null}
      <ol className="admin-history plan-tarifas" aria-label={`Tarifas de ${plan.nombre}`}>
        {plan.tarifas.map((t) => {
          const estado = estadoTarifa(t, plan.tarifas, hoy);
          return (
            <li key={t.id} className={`tarifa-${estado}`}>
              <div>
                <strong>{formatMxn(t.importe_centavos)}</strong> desde {formatearDia(t.vigente_desde)}
                <span className="estado-tag">{textoEstadoTarifa[estado]}</span>
                {t.motivo_anulacion ? <span className="muted"> Motivo: {t.motivo_anulacion}</span> : null}
              </div>
              {editable && estado === "programada" && !archivado ? (
                <FormularioAccion
                  accion={anularTarifa.bind(null, t.id)}
                  boton="Anular"
                  enviando="Anulando…"
                  variante="secundario"
                  etiqueta={`Anular tarifa de ${formatMxn(t.importe_centavos)} desde ${formatearDia(t.vigente_desde)}`}
                  className="admin-inline"
                >
                  <div className="field field-grow">
                    <label htmlFor={`anular-${t.id}`}>Motivo de la anulación</label>
                    <input id={`anular-${t.id}`} name="motivo" maxLength={maximoMotivo} required />
                  </div>
                </FormularioAccion>
              ) : null}
            </li>
          );
        })}
      </ol>

      <EmisionPlan plan={plan} configuraciones={configuraciones} hoy={hoy} editable={editable} />

      {editable && !archivado ? (
        <>
          <h3>Programar tarifa</h3>
          <FormularioAccion
            accion={crearTarifa.bind(null, id)}
            boton="Programar tarifa"
            enviando="Guardando…"
            etiqueta={`Nueva tarifa de ${plan.nombre}`}
            className="admin-inline"
            limpiarAlGuardar
          >
            <div className="field field-medium">
              <label htmlFor={`tarifa-${id}-importe`}>Importe</label>
              <input id={`tarifa-${id}-importe`} name="importe" inputMode="decimal" placeholder="650.00" required />
            </div>
            <div className="field field-medium">
              <label htmlFor={`tarifa-${id}-desde`}>Desde</label>
              <input id={`tarifa-${id}-desde`} name="desde" type="date" min={hoy} required />
            </div>
          </FormularioAccion>
          <details className="admin-details">
            <summary>Editar plan</summary>
            <FormularioAccion accion={guardarPlan} boton="Guardar plan" enviando="Guardando…" variante="secundario" etiqueta={`Editar ${plan.nombre}`} className="admin-inline">
              <CamposPlan prefijo={`plan-${id}`} area={area} plan={plan} />
            </FormularioAccion>
          </details>
        </>
      ) : null}
      {editable ? (
      <FormularioAccion
        accion={archivarPlan.bind(null, id, !archivado)}
        boton={archivado ? "Restaurar plan" : "Archivar plan"}
        enviando="Guardando…"
        variante="secundario"
        etiqueta={`${archivado ? "Restaurar" : "Archivar"} ${plan.nombre}`}
        className="plan-archivo"
      />
      ) : null}
    </section>
  );
}

const textoRegla: Record<Regla["clave"], { titulo: string; ayuda: string }> = {
  descuento_segundo_hermano: { titulo: "Descuento del segundo hermano", ayuda: "Escribe un porcentaje de 0 a 100, o déjalo vacío mientras no se decida." },
  descuento_tercer_hermano: { titulo: "Descuento del tercer hermano", ayuda: "Escribe un porcentaje de 0 a 100, o déjalo vacío mientras no se decida." },
  acumulacion_beneficios: { titulo: "Acumulación de beneficios", ayuda: "Indica si una beca y un descuento de hermanos se pueden sumar." },
};

function FormularioRegla({ regla }: { regla: Regla }) {
  const texto = textoRegla[regla.clave];
  const campo = `regla-${regla.clave}`;
  return (
    <li>
      <FormularioAccion accion={guardarRegla.bind(null, regla.clave)} boton="Anotar" enviando="Guardando…" variante="secundario" etiqueta={texto.titulo} className="admin-inline">
        <div className="field field-grow">
          <label htmlFor={campo}>{texto.titulo}</label>
          {regla.clave === "acumulacion_beneficios" ? (
            <select id={campo} name="valor" defaultValue={regla.opcion ?? ""}>
              <option value="">Sin definir</option>
              <option value="no_acumula">No se acumulan</option>
              <option value="acumula">Se acumulan</option>
            </select>
          ) : (
            <input id={campo} name="valor" inputMode="numeric" defaultValue={regla.porcentaje ?? ""} placeholder="Sin definir" aria-describedby={`${campo}-ayuda`} />
          )}
          <span id={`${campo}-ayuda`} className="field-help">
            {texto.ayuda}
          </span>
        </div>
      </FormularioAccion>
    </li>
  );
}

export default async function PlanesPage() {
  const { supabase, area, puedeGestionar } = await exigirArea("/admin/planes");
  const datosArea: AreaPlan = { id: area.id, conAlumnos: area.modulos.includes("academia"), conTaller: area.modulos.includes("taller") };
  const [todos, reglas, configuraciones] = await Promise.all([
    listarPlanes(supabase, area.id),
    listarReglas(supabase),
    listarConfiguraciones(supabase),
  ]);
  const planes = datosArea.conAlumnos ? todos : todos.filter((p) => p.tipo === "servicio");
  const hoy = hoyEnMexicoIso();
  const orden: Regla["clave"][] = ["descuento_segundo_hermano", "descuento_tercer_hermano", "acumulacion_beneficios"];

  return (
    <main className="shell admin-page">
      <Encabezado titulo={datosArea.conAlumnos ? "Planes y servicios" : "Servicios"} area={area} />

      {planes.length === 0 ? (
        <div className="vacio">
          <h2>{datosArea.conAlumnos ? "Todavía no hay planes" : "Todavía no hay servicios"}</h2>
          <p>Crea uno, ponle tarifa y decide si se puede solicitar desde el portal.</p>
        </div>
      ) : (
        <div className="admin-sections">
          {planes.map((plan) => (
            <TarjetaPlan key={plan.id} plan={plan} hoy={hoy} configuraciones={configuraciones} area={datosArea} editable={puedeGestionar} />
          ))}
        </div>
      )}

      {puedeGestionar ? (
        <section className="admin-block" aria-labelledby="nuevo-plan-titulo">
          <h2 id="nuevo-plan-titulo">{datosArea.conAlumnos ? "Nuevo plan o servicio" : "Nuevo servicio"}</h2>
          <FormularioAccion accion={guardarPlan} boton="Crear" enviando="Creando…" etiqueta="Nuevo plan o servicio" className="admin-inline" limpiarAlGuardar>
            <CamposPlan prefijo="plan-nuevo" area={datosArea} />
          </FormularioAccion>
        </section>
      ) : null}

      {datosArea.conAlumnos && puedeGestionar ? (
        <section className="admin-block" aria-labelledby="reglas-titulo">
          <h2 id="reglas-titulo">Reglas por confirmar</h2>
          <p className="admin-fact">Puedes anotar los valores, pero no se aplican solos: un descuento de hermanos se registra como beneficio en la ficha del alumno.</p>
          <ul className="admin-rows" aria-label="Reglas pendientes">
            {orden.map((clave) => {
              const regla = reglas.find((r) => r.clave === clave);
              return regla ? <FormularioRegla key={clave} regla={regla} /> : null;
            })}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
