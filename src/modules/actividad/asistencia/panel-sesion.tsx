import type { SupabaseClient } from "@supabase/supabase-js";
import { FormularioAccion } from "../../academia/admin/formulario-accion";
import type { SesionAgenda } from "../calendario/datos";
import { guardarAsistencia, guardarCronograma } from "./acciones";
import { yaEmpezo, cronogramaDeSesion, historialDeSesion, invitablesDeSesion, listaDeSesion, type CambioAsistencia } from "./datos";
import { FormularioAsistencia } from "./formulario-asistencia";
import { etiquetasEstado, maximoPlan } from "./validacion";

// Plan, asistencia e historial de una sesión, para su responsable y para la
// administración. Las funciones de la base rechazan a cualquier otra cuenta.

const fechaHora = new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", dateStyle: "medium", timeStyle: "short" });

function describir(h: CambioAsistencia) {
  if (h.tipo === "cronograma") return h.accion === "registrar" ? "Plan de la sesión escrito" : "Plan de la sesión corregido";
  const nuevo = typeof h.nuevo === "object" ? h.nuevo : {};
  const anterior = h.anterior && typeof h.anterior === "object" ? h.anterior : null;
  const ahora = nuevo.estado ? etiquetasEstado[nuevo.estado] : "";
  if (!anterior) return `${h.alumno}: ${ahora}`;
  const antes = anterior.estado ? etiquetasEstado[anterior.estado] : "";
  return antes === ahora ? `${h.alumno}: nota interna corregida` : `${h.alumno}: ${antes} → ${ahora}`;
}

export async function PanelSesion({ supabase, sesion }: { supabase: SupabaseClient; sesion: SesionAgenda }) {
  const empezada = yaEmpezo(sesion.inicio);
  const cancelada = sesion.estado === "cancelada";
  const [filas, invitables, historial, plan] = await Promise.all([
    listaDeSesion(supabase, sesion.id),
    empezada && !cancelada ? invitablesDeSesion(supabase, sesion.id) : Promise.resolve([]),
    historialDeSesion(supabase, sesion.id),
    cronogramaDeSesion(supabase, sesion.id),
  ]);

  return (
    <>
      <section className="admin-card admin-card-wide" aria-labelledby="asistencia-titulo">
        <h2 id="asistencia-titulo">Asistencia</h2>
        {cancelada ? (
          <p className="admin-notice">La sesión está cancelada: no lleva asistencia.</p>
        ) : !empezada ? (
          <p className="admin-notice">La asistencia se registra cuando empiece la sesión.</p>
        ) : (
          <FormularioAsistencia
            accion={guardarAsistencia.bind(null, sesion.id)}
            operacion={crypto.randomUUID()}
            filas={filas}
            invitables={invitables}
          />
        )}
      </section>

      <section className="admin-card" aria-labelledby="plan-titulo">
        <h2 id="plan-titulo">Plan de la sesión</h2>
        {cancelada ? (
          plan ? <p className="plan-texto">{plan.contenido}</p> : <p className="muted">Sin plan.</p>
        ) : (
          <FormularioAccion accion={guardarCronograma.bind(null, sesion.id)} boton="Guardar plan" enviando="Guardando…" etiqueta="Plan de la sesión">
            <input type="hidden" name="version" value={plan?.version ?? 0} />
            <div className="field">
              <label htmlFor="plan-contenido">Objetivos y ejercicios</label>
              <textarea id="plan-contenido" name="contenido" rows={6} maxLength={maximoPlan} defaultValue={plan?.contenido ?? ""} required />
            </div>
          </FormularioAccion>
        )}
      </section>

      <section className="admin-card" aria-labelledby="historial-asistencia-titulo">
        <h2 id="historial-asistencia-titulo">Historial de asistencia y plan</h2>
        {historial.length === 0 ? (
          <p className="muted">Sin registros todavía.</p>
        ) : (
          <ol className="admin-history" aria-label="Historial de asistencia">
            {historial.map((h) => (
              <li key={`${h.tipo}-${h.id}`}>
                <div>
                  <strong>{describir(h)}</strong>
                  {h.motivo ? <p className="muted">Motivo: {h.motivo}</p> : null}
                  <p className="muted">Por {h.autor}</p>
                </div>
                <span>{fechaHora.format(new Date(h.creado_en))}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
