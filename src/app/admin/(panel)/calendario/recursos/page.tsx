import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { maximoTexto } from "../../../../../modules/academia/admin/validacion";
import { archivarCancha, archivarEntrenador, crearCancha, crearEntrenador } from "../../../../../modules/actividad/calendario/acciones";
import { listarCanchas, listarEntrenadores, type Recurso } from "../../../../../modules/actividad/calendario/datos";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Canchas y responsables | Administración Leones FC" };

function Lista({ titulo, recursos, archivar, detalle }: {
  titulo: string;
  recursos: Recurso[];
  archivar: typeof archivarCancha;
  detalle?: (r: Recurso) => string | null;
}) {
  if (recursos.length === 0) return <p className="empty-note">Todavía no hay registros.</p>;
  return (
    <ul className="admin-rows" aria-label={titulo}>
      {recursos.map((r) => {
        const archivado = r.archivado_en !== null;
        const nota = detalle?.(r);
        return (
          <li key={r.id} className={archivado ? "is-archived" : undefined}>
            <div className="field-grow">
              <strong>{r.nombre}</strong>
              {archivado ? <span className="status-tag">Archivado</span> : null}
              {nota ? <p className="muted">{nota}</p> : null}
            </div>
            <FormularioAccion
              accion={archivar.bind(null, r.id, !archivado)}
              boton={archivado ? "Restaurar" : "Archivar"}
              enviando="Guardando…"
              variante="secundario"
              etiqueta={`${archivado ? "Restaurar" : "Archivar"} ${r.nombre}`}
              className="admin-row-action"
            />
          </li>
        );
      })}
    </ul>
  );
}

export default async function RecursosCalendarioPage() {
  const { supabase } = await exigirAdministrador("/admin/calendario/recursos");
  const [canchas, entrenadores] = await Promise.all([listarCanchas(supabase), listarEntrenadores(supabase)]);
  const conAcceso = new Set(entrenadores.filter((e) => e.con_acceso).map((e) => e.id));

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/calendario">
        Volver al calendario
      </Link>
      <h1>Canchas y responsables</h1>
      <p className="admin-lead">Si archivas una cancha o un responsable, ya no podrás elegirlo en actividades nuevas; las sesiones que ya lo usan no cambian.</p>
      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="canchas-titulo">
          <h2 id="canchas-titulo">Canchas en Puembo</h2>
          <Lista titulo="Canchas" recursos={canchas} archivar={archivarCancha} />
          <h3>Nueva cancha</h3>
          <FormularioAccion accion={crearCancha} boton="Crear cancha" enviando="Creando…" etiqueta="Nueva cancha" className="admin-inline">
            <input type="hidden" name="id" value={randomUUID()} />
            <div className="field field-grow">
              <label htmlFor="cancha-nombre">Nombre</label>
              <input id="cancha-nombre" name="nombre" maxLength={maximoTexto} required />
            </div>
          </FormularioAccion>
        </section>
        <section className="admin-card" aria-labelledby="responsables-titulo">
          <h2 id="responsables-titulo">Responsables</h2>
          <Lista
            titulo="Responsables"
            recursos={entrenadores}
            archivar={archivarEntrenador}
            detalle={(r) => (conAcceso.has(r.id) ? "Con acceso a su calendario" : "Sin cuenta de acceso")}
          />
          <h3>Nuevo responsable</h3>
          <FormularioAccion accion={crearEntrenador} boton="Crear responsable" enviando="Creando…" etiqueta="Nuevo responsable" className="admin-inline">
            <input type="hidden" name="id" value={randomUUID()} />
            <div className="field field-grow">
              <label htmlFor="responsable-nombre">Nombre</label>
              <input id="responsable-nombre" name="nombre" maxLength={maximoTexto} required />
            </div>
          </FormularioAccion>
          <p className="field-help">Para que un responsable pueda entrar a ver su calendario, pide al equipo técnico que le cree el acceso.</p>
        </section>
      </div>
    </main>
  );
}
