import Link from "next/link";
import type { SesionAgenda } from "./datos";
import { etiquetaSesion } from "./aviso";
import { textoTipo } from "./validacion";
import { diaCorto, diaEnMexico, diasDeSemana, hoyEnMexico, lunesDe, nombreDia, rangoHoras, semanasDelMes, sumarDias } from "./fechas";
import { diasAgenda, moverFecha, rutaCalendario, sesionesDelDia, textoVista, tituloVista, type FiltrosCalendario, type Vista } from "./vista";

// Vistas de calendario compartidas por administración, cuentas y entrenadores.

export function NavegacionCalendario({ base, filtros, vistas }: { base: string; filtros: FiltrosCalendario; vistas: readonly Vista[] }) {
  const inicial = vistas[0];
  const ruta = (cambios: Partial<FiltrosCalendario>) => rutaCalendario(base, { ...filtros, ...cambios }, inicial);
  return (
    <div className="cal-nav">
      {vistas.length > 1 ? (
        <nav className="admin-tabs" aria-label="Vista del calendario">
          {vistas.map((v) => (
            <Link key={v} href={ruta({ vista: v })} aria-current={v === filtros.vista ? "page" : undefined}>
              {textoVista[v]}
            </Link>
          ))}
        </nav>
      ) : null}
      <nav className="cal-periodo" aria-label="Cambiar de fecha">
        <Link className="secondary-action admin-button boton-chico" href={ruta({ fecha: moverFecha(filtros.vista, filtros.fecha, -1) })} rel="prev">
          Anterior
        </Link>
        <h2>{tituloVista(filtros.vista, filtros.fecha)}</h2>
        <Link className="secondary-action admin-button boton-chico" href={ruta({ fecha: moverFecha(filtros.vista, filtros.fecha, 1) })} rel="next">
          Siguiente
        </Link>
        <Link className="list-reset" href={ruta({ fecha: hoyEnMexico() })}>
          Hoy
        </Link>
      </nav>
    </div>
  );
}

export function EstadoSesion({ sesion }: { sesion: Pick<SesionAgenda, "estado" | "cambiada"> }) {
  if (sesion.estado === "cancelada") return <span className="estado-tag" data-tono="peligro">Cancelada</span>;
  return sesion.cambiada ? <span className="estado-tag" data-tono="alerta">Con cambios</span> : null;
}

export function LugarSesion({ sesion }: { sesion: SesionAgenda }) {
  return (
    <>
      {sesion.ubicacion ? (
        <p className="cal-meta">
          {sesion.ubicacion}
          {sesion.enlace ? (
            <>
              {" · "}
              <a href={sesion.enlace} target="_blank" rel="noopener noreferrer" className="enlace">
                Ver mapa
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {sesion.punto_encuentro ? <p className="cal-meta">Punto de encuentro: {sesion.punto_encuentro}</p> : null}
    </>
  );
}

function Fila({ s, enlace, variosAlumnos }: { s: SesionAgenda; enlace?: (id: string) => string; variosAlumnos: boolean }) {
  const titulo = s.titulo ?? textoTipo[s.tipo];
  const cancelada = s.estado === "cancelada";
  return (
    <li className={`cal-fila${cancelada ? " es-cancelada" : ""}`} data-tipo={s.tipo}>
      <p className="cal-hora">{rangoHoras(s.inicio, s.fin)}</p>
      <div>
        <h4>{enlace ? <Link href={enlace(s.id)}>{titulo}</Link> : titulo}</h4>
        <EstadoSesion sesion={s} />
        <p className="cal-meta">
          {s.titulo ? <strong className="cal-tipo">{textoTipo[s.tipo]}</strong> : null}
          {s.categorias.length ? s.categorias.join(", ") : "Todo el equipo"}
          {s.entrenador ? ` · ${s.entrenador}` : ""}
        </p>
        <LugarSesion sesion={s} />
        {s.descripcion ? <p className="cal-meta">{s.descripcion}</p> : null}
        {s.alumnos && s.alumnos.length > 0 && variosAlumnos ? <p className="cal-meta">Para: {s.alumnos.join(", ")}</p> : null}
        {cancelada && s.motivo_cancelacion ? <p className="cal-meta">Motivo: {s.motivo_cancelacion}</p> : null}
      </div>
    </li>
  );
}

// Lista por día. En la vista semanal se muestran los siete días; en la agenda, solo los que tienen algo.
export function ListaDias({ dias, sesiones, enlace, mostrarVacios = false, vacio }: {
  dias: string[];
  sesiones: SesionAgenda[];
  enlace?: (id: string) => string;
  mostrarVacios?: boolean;
  vacio: string;
}) {
  // Una actividad de varios días aparece una vez, en el primer día visible.
  const vistas = new Set<string>();
  const bloques = dias.map((dia) => {
    const delDia = sesionesDelDia(sesiones, dia, diaEnMexico).filter((s) => !vistas.has(s.id));
    for (const s of delDia) vistas.add(s.id);
    return { dia, delDia };
  });
  const variosAlumnos = new Set(sesiones.flatMap((s) => s.alumnos ?? [])).size > 1;
  if (vistas.size === 0) return <p className="empty-note">{vacio}</p>;
  return (
    <ol className="cal-dias">
      {bloques
        .filter((b) => mostrarVacios || b.delDia.length > 0)
        .map(({ dia, delDia }) => (
          <li key={dia} className={dia === hoyEnMexico() ? "es-hoy" : undefined}>
            <h3 aria-label={nombreDia(dia)}>
              <b aria-hidden="true">{Number(dia.slice(8))}</b>
              <span aria-hidden="true">{nombreDia(dia).split(",")[0]}</span>
              <small aria-hidden="true">{nombreDia(dia).split(" de ")[1]}</small>
            </h3>
            {delDia.length === 0 ? (
              <p className="cal-libre">Sin actividades</p>
            ) : (
              <ul aria-label={nombreDia(dia)}>
                {delDia.map((s) => (
                  <Fila key={s.id} s={s} enlace={enlace} variosAlumnos={variosAlumnos} />
                ))}
              </ul>
            )}
          </li>
        ))}
    </ol>
  );
}

// Cuadrícula del mes. En teléfono cada día muestra marcas y abre su agenda.
export function VistaMes({ fecha, sesiones, hrefDia, enlace }: {
  fecha: string;
  sesiones: SesionAgenda[];
  hrefDia: (dia: string) => string;
  enlace?: (id: string) => string;
}) {
  const hoy = hoyEnMexico();
  return (
    <div className="cal-mes">
      <div className="cal-mes-cabecera" aria-hidden="true">
        {["lun", "mar", "mié", "jue", "vie", "sáb", "dom"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      {semanasDelMes(fecha).map((semana) => (
        <ul key={semana[0]} className="cal-semana">
          {semana.map((dia) => {
            const delDia = sesionesDelDia(sesiones, dia, diaEnMexico);
            return (
              <li key={dia} className={`${dia.slice(0, 7) === fecha.slice(0, 7) ? "" : "es-otro"}${dia === hoy ? " es-hoy" : ""}`}>
                <Link className="cal-numero" href={hrefDia(dia)} aria-label={`${nombreDia(dia)}: ${delDia.length} actividades`}>
                  {Number(dia.slice(8))}
                  <span className="cal-marcas" aria-hidden="true">
                    {delDia.slice(0, 3).map((s) => (
                      <i key={s.id} data-cancelada={s.estado === "cancelada" ? "" : undefined} />
                    ))}
                  </span>
                </Link>
                <ul className="cal-titulos">
                  {delDia.map((s) => {
                    const texto = `${diaEnMexico(s.inicio) === dia ? `${rangoHoras(s.inicio, s.fin).slice(0, 5)} ` : ""}${etiquetaSesion(s)}`;
                    return (
                      <li key={s.id} className={s.estado === "cancelada" ? "es-cancelada" : undefined}>
                        {enlace ? <Link href={enlace(s.id)}>{texto}</Link> : texto}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
}

export function Calendario({ base, filtros, vistas, sesiones, enlace }: {
  base: string;
  filtros: FiltrosCalendario;
  vistas: readonly Vista[];
  sesiones: SesionAgenda[];
  enlace?: (id: string) => string;
}) {
  const { vista, fecha } = filtros;
  return (
    <>
      <NavegacionCalendario base={base} filtros={filtros} vistas={vistas} />
      {vista === "mes" ? (
        <VistaMes
          fecha={fecha}
          sesiones={sesiones}
          enlace={enlace}
          hrefDia={(dia) => rutaCalendario(base, { ...filtros, vista: vistas.includes("agenda") ? "agenda" : "semana", fecha: dia }, vistas[0])}
        />
      ) : (
        <ListaDias
          dias={vista === "semana" ? diasDeSemana(lunesDe(fecha)) : Array.from({ length: diasAgenda }, (_, i) => sumarDias(fecha, i))}
          sesiones={sesiones}
          enlace={enlace}
          mostrarVacios={vista === "semana"}
          vacio={vista === "semana" ? "No hay actividades esta semana." : `No hay actividades a partir del ${diaCorto(fecha)}.`}
        />
      )}
    </>
  );
}
