import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { cancelarSesion, modificarSesion, restaurarSesion } from "../../../../../../modules/actividad/calendario/acciones";
import { etiquetaSesion } from "../../../../../../modules/actividad/calendario/agenda";
import { CamposHorario } from "../../../../../../modules/actividad/calendario/campos";
import { listarCanchas, listarEntrenadores, obtenerSesion, type CambioSesion, type Instantanea } from "../../../../../../modules/actividad/calendario/datos";
import { diaEnQuito, horaEnQuito, lunesDe, minutosEntre, nombreDia, nombresDias } from "../../../../../../modules/actividad/calendario/fechas";
import { formatearDia } from "../../../../../../modules/finanzas/planes/vigencia";
import { maximoMotivo } from "../../../../../../modules/actividad/calendario/validacion";
import { exigirAdministrador } from "../../../../../../modules/cuenta/sesion";
import { PanelSesion } from "../../../../../../modules/actividad/asistencia/panel-sesion";

export const metadata: Metadata = { title: "Sesión | Administración Leones FC" };

const acciones: Record<CambioSesion["accion"], string> = {
  programar: "Programada",
  modificar: "Cambiada",
  cancelar: "Cancelada",
  restaurar: "Restaurada",
};

const fechaHora = new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", dateStyle: "medium", timeStyle: "short" });

function describir(i: Instantanea, canchas: Map<string, string>, responsables: Map<string, string>) {
  return `${nombreDia(diaEnQuito(i.inicio))}, ${horaEnQuito(i.inicio)}–${horaEnQuito(i.fin)} · ${canchas.get(i.cancha_id) ?? "Cancha"} · ${
    responsables.get(i.entrenador_id) ?? "Responsable"
  }`;
}

export default async function SesionAdminPage({ params }: PageProps<"/admin/calendario/sesiones/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirAdministrador(`/admin/calendario/sesiones/${id}`);
  const [sesion, canchas, entrenadores] = await Promise.all([obtenerSesion(supabase, id), listarCanchas(supabase), listarEntrenadores(supabase)]);
  if (!sesion) notFound();

  const nombresCanchas = new Map(canchas.map((c) => [c.id, c.nombre]));
  const nombresResponsables = new Map(entrenadores.map((e) => [e.id, e.nombre]));
  const dia = diaEnQuito(sesion.inicio);
  const empezada = sesion.empezada;
  const cancelada = sesion.estado === "cancelada";
  const enSerie = sesion.serie_id !== null;
  const titulo = etiquetaSesion(sesion);

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={`/admin/calendario?semana=${lunesDe(dia)}`}>
        Volver a la semana
      </Link>
      <h1>
        {titulo}
        {cancelada ? <span className="status-tag is-cancelada">Cancelada</span> : null}
      </h1>
      <p className="admin-lead">
        {nombreDia(dia)}, {horaEnQuito(sesion.inicio)}–{horaEnQuito(sesion.fin)} · {sesion.grupo} ({sesion.categoria}) · {sesion.cancha} · Responsable:{" "}
        {sesion.entrenador}
      </p>
      {sesion.serie ? (
        <p className="admin-fact">
          Serie semanal: {sesion.serie.dias.map((d) => nombresDias[d - 1]).join(" y ")} del {formatearDia(sesion.serie.desde)} al {formatearDia(sesion.serie.hasta)}.
          {sesion.excepcion ? " Esta fecha se cambió por separado y no sigue los cambios de la serie." : ""}
        </p>
      ) : null}
      {cancelada ? <p className="admin-notice">Motivo de la cancelación: {sesion.motivo_cancelacion}</p> : null}
      {empezada ? <p className="admin-notice">Esta sesión ya empezó, así que no se puede reprogramar.</p> : null}

      <div className="admin-sections">
        {!empezada && !cancelada ? (
          <section className="admin-card" aria-labelledby="cambiar-titulo">
            <h2 id="cambiar-titulo">Cambiar</h2>
            <FormularioAccion accion={modificarSesion.bind(null, sesion.id, sesion.tipo)} boton="Guardar cambio" enviando="Guardando…" etiqueta="Cambiar sesión">
              <input type="hidden" name="version" value={sesion.version} />
              {enSerie ? (
                <fieldset aria-describedby="alcance-ayuda">
                  <legend>Aplicar a</legend>
                  <label className="choice">
                    <input type="radio" name="alcance" value="una" defaultChecked /> Solo esta fecha
                  </label>
                  <label className="choice">
                    <input type="radio" name="alcance" value="futuras" /> Esta y las siguientes de la serie
                  </label>
                  <p id="alcance-ayuda" className="field-help">
                    El cambio se aplica a las sesiones siguientes de la serie. No toca las fechas pasadas, las canceladas ni las que ya cambiaste por separado.
                  </p>
                </fieldset>
              ) : (
                <input type="hidden" name="alcance" value="una" />
              )}
              <CamposHorario
                prefijo="cambio"
                canchas={canchas}
                entrenadores={entrenadores}
                valores={{
                  fecha: dia,
                  hora: horaEnQuito(sesion.inicio),
                  duracion: minutosEntre(sesion.inicio, sesion.fin),
                  canchaId: sesion.cancha_id,
                  cancha: sesion.cancha,
                  entrenadorId: sesion.entrenador_id,
                  entrenador: sesion.entrenador,
                  titulo: sesion.titulo,
                }}
              />
              <div className="field">
                <label htmlFor="cambio-motivo">Motivo (interno, opcional)</label>
                <input id="cambio-motivo" name="motivo" maxLength={maximoMotivo} />
              </div>
            </FormularioAccion>
          </section>
        ) : null}

        {!empezada ? (
          <section className="admin-card" aria-labelledby="estado-titulo">
            <h2 id="estado-titulo">{cancelada ? "Restaurar" : "Cancelar"}</h2>
            {cancelada ? (
              <FormularioAccion accion={restaurarSesion.bind(null, sesion.id, sesion.version)} boton="Restaurar sesión" enviando="Restaurando…" etiqueta="Restaurar sesión">
                <div className="field">
                  <label htmlFor="restaurar-motivo">Motivo (interno, opcional)</label>
                  <input id="restaurar-motivo" name="motivo" maxLength={maximoMotivo} />
                </div>
              </FormularioAccion>
            ) : (
              <FormularioAccion accion={cancelarSesion.bind(null, sesion.id)} boton="Cancelar sesión" enviando="Cancelando…" variante="secundario" etiqueta="Cancelar sesión">
                <input type="hidden" name="version" value={sesion.version} />
                {enSerie ? (
                  <fieldset>
                    <legend>Aplicar a</legend>
                    <label className="choice">
                      <input type="radio" name="alcance" value="una" defaultChecked /> Solo esta fecha
                    </label>
                    <label className="choice">
                      <input type="radio" name="alcance" value="futuras" /> Esta y las siguientes de la serie
                    </label>
                  </fieldset>
                ) : (
                  <input type="hidden" name="alcance" value="una" />
                )}
                <div className="field">
                  <label htmlFor="cancelar-motivo">Motivo (lo ven las familias)</label>
                  <input id="cancelar-motivo" name="motivo" maxLength={maximoMotivo} required />
                </div>
              </FormularioAccion>
            )}
          </section>
        ) : null}

        <PanelSesion supabase={supabase} sesion={sesion} />

        <section className="admin-card admin-card-wide" aria-labelledby="historial-titulo">
          <h2 id="historial-titulo">Historial de la agenda</h2>
          <ol className="admin-history" aria-label="Historial de la sesión">
            {sesion.historial.map((h) => (
              <li key={h.id}>
                <div>
                  <strong>
                    {acciones[h.accion]}
                    {h.alcance === "futuras" ? " con las siguientes de la serie" : h.alcance === "una" && h.accion === "modificar" ? " solo esta fecha" : ""}
                  </strong>
                  {h.anterior && h.accion === "modificar" ? (
                    <p className="muted">Antes: {describir(h.anterior, nombresCanchas, nombresResponsables)}</p>
                  ) : null}
                  <p className="muted">
                    {h.accion === "modificar" ? "Ahora: " : ""}
                    {h.accion === "modificar" || h.accion === "programar" ? describir(h.nuevo, nombresCanchas, nombresResponsables) : null}
                  </p>
                  {h.motivo ? <p className="muted">Motivo: {h.motivo}</p> : null}
                </div>
                <span>{fechaHora.format(new Date(h.creado_en))}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
