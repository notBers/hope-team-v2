import Link from "next/link";
import { sumarDias } from "../../finanzas/planes/vigencia";
import type { Choque } from "./conflictos";
import type { SesionAgenda } from "./datos";
import { diaEnQuito, diasDeSemana, horaEnQuito, nombreDia, rangoSemana } from "./fechas";

// Agenda semanal compartida por administración, familias y responsables. Cada
// día lista sus sesiones en hora de México. Solo la administración enlaza al detalle.

export function NavegacionSemana({ lunes, ruta, extra }: { lunes: string; ruta: string; extra?: Record<string, string> }) {
  const enlace = (semana: string) => {
    const parametros = new URLSearchParams({ ...extra, semana });
    return `${ruta}?${parametros.toString()}`;
  };
  return (
    <nav className="week-nav" aria-label="Semanas">
      <Link className="secondary-action admin-button" href={enlace(sumarDias(lunes, -7))}>
        Semana anterior
      </Link>
      <h2 className="week-range">{`Semana del ${rangoSemana(lunes)}`}</h2>
      <Link className="secondary-action admin-button" href={enlace(sumarDias(lunes, 7))}>
        Semana siguiente
      </Link>
    </nav>
  );
}

export function etiquetaSesion(s: Pick<SesionAgenda, "tipo" | "titulo" | "grupo">) {
  if (s.tipo === "partido") return `Partido · ${s.titulo}`;
  return s.titulo ? `Entrenamiento · ${s.titulo}` : `Entrenamiento ${s.grupo}`;
}

export function Agenda({
  lunes,
  sesiones,
  enlace,
  choques,
  vacio,
}: {
  lunes: string;
  sesiones: SesionAgenda[];
  enlace?: (id: string) => string;
  choques?: Map<string, Choque>;
  vacio: string;
}) {
  if (sesiones.length === 0) return <p className="empty-note">{vacio}</p>;
  const nombres = new Map(sesiones.map((s) => [s.id, etiquetaSesion(s)]));
  return (
    <ol className="agenda" aria-label="Agenda de la semana">
      {diasDeSemana(lunes).map((dia) => {
        const delDia = sesiones.filter((s) => diaEnQuito(s.inicio) === dia);
        if (delDia.length === 0) return null;
        return (
          <li key={dia} className="agenda-day">
            <h3>{nombreDia(dia)}</h3>
            <ul aria-label={nombreDia(dia)}>
              {delDia.map((s) => {
                const titulo = etiquetaSesion(s);
                const choque = choques?.get(s.id);
                const cancelada = s.estado === "cancelada";
                return (
                  <li key={s.id} className={`agenda-item is-${s.tipo}${cancelada ? " is-cancelled" : ""}`}>
                    <p className="agenda-time">
                      {horaEnQuito(s.inicio)}–{horaEnQuito(s.fin)}
                    </p>
                    <div className="agenda-body">
                      <h4>
                        {enlace ? <Link href={enlace(s.id)}>{titulo}</Link> : titulo}
                        {cancelada ? <span className="status-tag is-cancelada">Cancelada</span> : null}
                        {!cancelada && s.cambiada ? <span className="status-tag is-cambiada">Con cambios</span> : null}
                      </h4>
                      <p className="agenda-meta">
                        {s.tipo === "partido" || s.titulo ? `${s.grupo} · ` : ""}
                        {s.cancha} · Responsable: {s.entrenador}
                      </p>
                      {s.alumnos?.length ? <p className="agenda-meta">Para: {s.alumnos.join(", ")}</p> : null}
                      {cancelada ? <p className="agenda-note">Motivo: {s.motivo_cancelacion}</p> : null}
                      {choque?.cancha.length ? (
                        <p className="agenda-warning">Misma cancha a la vez que {choque.cancha.map((id) => nombres.get(id)).join(", ")}.</p>
                      ) : null}
                      {choque?.responsable.length ? (
                        <p className="agenda-warning">Mismo responsable a la vez que {choque.responsable.map((id) => nombres.get(id)).join(", ")}.</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}
