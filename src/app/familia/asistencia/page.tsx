import type { Metadata } from "next";
import { etiquetaSesion } from "../../../modules/actividad/calendario/agenda";
import { diaEnQuito, horaEnQuito, nombreDia } from "../../../modules/actividad/calendario/fechas";
import { asistenciaFamiliar, type AsistenciaFamiliar } from "../../../modules/actividad/asistencia/datos";
import { estados, etiquetasEstado } from "../../../modules/actividad/asistencia/validacion";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { diaOpcional } from "../../../modules/finanzas/historial";
import { formatearDia, hoyEnQuito, sumarDias } from "../../../modules/finanzas/planes/vigencia";
import { valor } from "../../../shared/listados";

export const metadata: Metadata = { title: "Asistencia | Leones FC" };

// Por defecto, las últimas ocho semanas; la familia puede elegir otro período
// de hasta 92 días (D034). La base devuelve solo las marcas de los alumnos con
// vínculo vigente, sin notas internas ni historial de correcciones.
const dias = 56;
const maximo = 92;

function periodo(hoy: string, desdeTexto: string | undefined, hastaTexto: string | undefined) {
  let hasta = diaOpcional(hastaTexto) ?? hoy;
  let desde = diaOpcional(desdeTexto) ?? sumarDias(hasta, -dias);
  if (hasta < desde) [desde, hasta] = [hasta, desde];
  const recortado = desde < sumarDias(hasta, -maximo);
  if (recortado) desde = sumarDias(hasta, -maximo);
  return { desde, hasta, recortado, elegido: diaOpcional(desdeTexto) !== null || diaOpcional(hastaTexto) !== null };
}

export default async function AsistenciaFamiliaPage({ searchParams }: PageProps<"/familia/asistencia">) {
  const { supabase } = await exigirSesionFamiliar("/familia/asistencia");
  const hoy = hoyEnQuito();
  const parametros = await searchParams;
  const { desde, hasta, recortado, elegido } = periodo(hoy, valor(parametros, "desde"), valor(parametros, "hasta"));
  const filas = await asistenciaFamiliar(supabase, desde, hasta);
  const porAlumno = new Map<string, AsistenciaFamiliar[]>();
  for (const f of filas) porAlumno.set(f.alumno_id, [...(porAlumno.get(f.alumno_id) ?? []), f]);

  return (
    <main className="shell admin-page">
      <h1>Asistencia</h1>
      <p className="admin-lead">
        {`Del ${formatearDia(desde)} al ${formatearDia(hasta)}, según lo registró el responsable. Si ves un error, avisa a la administración.`}
      </p>
      <form className="admin-filters list-search" action="/familia/asistencia" aria-label="Período de asistencia">
        <div className="field">
          <label htmlFor="asistencia-desde">Desde</label>
          <input id="asistencia-desde" name="desde" type="date" defaultValue={desde} max={hoy} />
        </div>
        <div className="field">
          <label htmlFor="asistencia-hasta">Hasta</label>
          <input id="asistencia-hasta" name="hasta" type="date" defaultValue={hasta} />
        </div>
        <div className="list-search-actions">
          <button type="submit" className="secondary-action admin-button">
            Ver período
          </button>
          {elegido ? (
            <a className="list-reset" href="/familia/asistencia">
              Últimas ocho semanas
            </a>
          ) : null}
        </div>
      </form>
      {recortado ? <p className="admin-fact">Se muestran como máximo 92 días: el período empieza el {formatearDia(desde)}.</p> : null}
      {porAlumno.size === 0 ? (
        <p className="empty-note">{elegido ? "No hay asistencia registrada en ese período." : "Todavía no hay asistencia registrada."}</p>
      ) : null}
      <div className="asistencia-familia">
        {[...porAlumno.values()].map((marcas) => {
          const nombre = marcas[0].alumno;
          const cuenta = estados.map((e) => [e, marcas.filter((m) => m.estado === e).length] as const).filter(([, n]) => n > 0);
          return (
            <section key={marcas[0].alumno_id} className="admin-card" aria-labelledby={`alumno-${marcas[0].alumno_id}`}>
              <h2 id={`alumno-${marcas[0].alumno_id}`}>{nombre}</h2>
              <p className="admin-fact">{cuenta.map(([e, n]) => `${etiquetasEstado[e]}: ${n}`).join(" · ")}</p>
              <ul className="asistencia-registro" aria-label={`Asistencia de ${nombre}`}>
                {marcas.map((m) => (
                  <li key={m.sesion_id}>
                    <div>
                      <p className="asistencia-fecha">
                        {nombreDia(diaEnQuito(m.inicio))}, {horaEnQuito(m.inicio)}
                      </p>
                      <p className="muted">
                        {etiquetaSesion(m)}
                        {m.tipo === "partido" || m.titulo ? ` · ${m.grupo}` : ""}
                      </p>
                    </div>
                    <p>
                      <span className={`status-tag asistencia-${m.estado}`}>{etiquetasEstado[m.estado]}</span>
                      {m.invitado ? <span className="status-tag is-invitado">Invitado</span> : null}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </main>
  );
}
