import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listarCategorias } from "../../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { cancelarSesion, modificarSesion, restaurarSesion } from "../../../../../../modules/actividad/calendario/acciones";
import { EstadoSesion, LugarSesion } from "../../../../../../modules/actividad/calendario/agenda";
import { etiquetaSesion, rutaAviso } from "../../../../../../modules/actividad/calendario/aviso";
import { CamposHorario } from "../../../../../../modules/actividad/calendario/campos";
import { PanelCronograma } from "../../../../../../modules/actividad/calendario/cronograma";
import {
  historialSesion,
  listarEntrenadores,
  listarUbicaciones,
  obtenerCronograma,
  obtenerSesion,
  type CambioSesion,
} from "../../../../../../modules/actividad/calendario/datos";
import { diaEnMexico, horaEnMexico, minutosEntre, nombreDia, rangoHoras } from "../../../../../../modules/actividad/calendario/fechas";
import { maximoMotivo } from "../../../../../../modules/actividad/calendario/validacion";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../../../modules/areas/areas";

export const metadata: Metadata = { title: "Actividad" };

const acciones: Record<CambioSesion["accion"], string> = { programar: "Programada", modificar: "Cambiada", cancelar: "Cancelada", restaurar: "Restaurada" };

function Alcance() {
  return (
    <fieldset>
      <legend>Aplicar a</legend>
      <label className="choice">
        <input type="radio" name="alcance" value="una" defaultChecked /> Solo esta fecha
      </label>
      <label className="choice">
        <input type="radio" name="alcance" value="futuras" /> Esta y las siguientes
      </label>
    </fieldset>
  );
}

export default async function SesionAdminPage({ params, searchParams }: PageProps<"/admin/calendario/sesiones/[id]">) {
  const { id } = await params;
  const { hecho, serie } = await searchParams;
  const { supabase, puedeGestionar } = await exigirArea(`/admin/calendario/sesiones/${id}`, "academia");
  const sesion = await obtenerSesion(supabase, id);
  if (!sesion) notFound();
  const [categorias, ubicaciones, entrenadores, historial, cronograma] = await Promise.all([
    listarCategorias(supabase),
    listarUbicaciones(supabase),
    listarEntrenadores(supabase),
    historialSesion(supabase, id),
    obtenerCronograma(supabase, id),
  ]);

  const dia = diaEnMexico(sesion.inicio);
  // eslint-disable-next-line react-hooks/purity -- página de servidor: se evalúa una vez por petición
  const empezada = new Date(sesion.inicio).getTime() <= Date.now();
  const cancelada = sesion.estado === "cancelada";
  const enSerie = sesion.serie_id !== null;
  const editable = puedeGestionar && !empezada;
  const novedad = hecho === "cambio" ? "cambio" : hecho === "cancelada" && cancelada ? "cancelada" : null;

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href={`/admin/calendario?fecha=${dia}`}>
        Volver al calendario
      </Link>
      <h1>{etiquetaSesion(sesion)}</h1>
      <p className="admin-lead">
        {nombreDia(dia)}, {rangoHoras(sesion.inicio, sesion.fin)} · {sesion.categorias.join(", ") || "Todo el equipo"}
        {sesion.entrenador ? ` · ${sesion.entrenador}` : ""}
      </p>
      <EstadoSesion sesion={sesion} />
      <LugarSesion sesion={sesion} />
      {sesion.descripcion ? <p className="texto-libre">{sesion.descripcion}</p> : null}
      {cancelada ? <p className="aviso-alerta">Motivo de la cancelación: {sesion.motivo_cancelacion}</p> : null}
      {novedad ? (
        <p className="form-ok" role="status">
          {novedad === "cambio" ? "Cambio guardado." : "Actividad cancelada."}{" "}
          <Link className="enlace" href={rutaAviso(novedad, sesion, serie === "1")}>
            Avisar a las cuentas
          </Link>
        </p>
      ) : null}
      {empezada ? <p className="field-help">Ya empezó: se conserva como ocurrió.</p> : null}

      {editable && !cancelada ? (
        <section className="seccion" aria-labelledby="cambiar-titulo">
          <details>
            <summary id="cambiar-titulo">Cambiar</summary>
            <FormularioAccion
              key={sesion.version}
              accion={modificarSesion.bind(null, sesion.id, sesion.tipo)}
              boton="Guardar cambio"
              enviando="Guardando…"
              etiqueta="Cambiar actividad"
            >
              <input type="hidden" name="version" value={sesion.version} />
              {enSerie ? <Alcance /> : null}
              <CamposHorario
                prefijo="cambio"
                categorias={categorias}
                ubicaciones={ubicaciones}
                entrenadores={entrenadores}
                valores={{
                  fecha: dia,
                  hora: horaEnMexico(sesion.inicio),
                  duracion: minutosEntre(sesion.inicio, sesion.fin),
                  categorias: sesion.categoria_ids,
                  ubicacionId: sesion.ubicacion_id,
                  entrenadorId: sesion.entrenador_id,
                  titulo: sesion.titulo,
                  punto: sesion.punto_encuentro,
                  descripcion: sesion.descripcion,
                }}
              />
              <div className="field">
                <label htmlFor="cambio-motivo">Motivo (interno, opcional)</label>
                <input id="cambio-motivo" name="motivo" maxLength={maximoMotivo} />
              </div>
            </FormularioAccion>
          </details>
        </section>
      ) : null}

      {editable ? (
        <section className="seccion">
          <details>
            <summary>{cancelada ? "Restaurar" : "Cancelar actividad"}</summary>
            {cancelada ? (
              <FormularioAccion accion={restaurarSesion.bind(null, sesion.id, sesion.version)} boton="Restaurar actividad" enviando="Restaurando…" etiqueta="Restaurar actividad">
                <div className="field">
                  <label htmlFor="restaurar-motivo">Motivo (interno, opcional)</label>
                  <input id="restaurar-motivo" name="motivo" maxLength={maximoMotivo} />
                </div>
              </FormularioAccion>
            ) : (
              <FormularioAccion accion={cancelarSesion.bind(null, sesion.id)} boton="Cancelar actividad" enviando="Cancelando…" variante="secundario" etiqueta="Cancelar actividad">
                <input type="hidden" name="version" value={sesion.version} />
                {enSerie ? <Alcance /> : null}
                <div className="field">
                  <label htmlFor="cancelar-motivo">Motivo (lo ven las cuentas)</label>
                  <input id="cancelar-motivo" name="motivo" maxLength={maximoMotivo} required />
                </div>
              </FormularioAccion>
            )}
          </details>
        </section>
      ) : null}

      <PanelCronograma key={cronograma?.version ?? 0} sesionId={sesion.id} cronograma={cronograma} editable={puedeGestionar && !cancelada} />

      <section className="seccion" aria-labelledby="historial-titulo">
        <h2 id="historial-titulo">Historial</h2>
        <ol className="admin-history">
          {historial.map((h) => (
            <li key={h.id}>
              <strong>
                {acciones[h.accion]}
                {h.alcance === "futuras" ? " con las siguientes" : ""}
                {h.motivo ? `. ${h.motivo}` : ""}
              </strong>
              <span>{formatearFecha(h.creado_en)}</span>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
