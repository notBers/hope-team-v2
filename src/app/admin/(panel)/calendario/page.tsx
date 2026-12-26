import type { Metadata } from "next";
import Link from "next/link";
import { esUuid } from "../../../../modules/academia/admin/validacion";
import { Agenda, NavegacionSemana } from "../../../../modules/actividad/calendario/agenda";
import { buscarChoques } from "../../../../modules/actividad/calendario/conflictos";
import { listarEntrenadores, listarSemana } from "../../../../modules/actividad/calendario/datos";
import { semanaPedida } from "../../../../modules/actividad/calendario/fechas";
import { listarGrupos } from "../../../../modules/academia/admin/datos";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Calendario | Administración Leones FC" };

export default async function CalendarioAdminPage({ searchParams }: PageProps<"/admin/calendario">) {
  const { supabase } = await exigirAdministrador("/admin/calendario");
  const parametros = await searchParams;
  const lunes = semanaPedida(parametros.semana);
  const grupo = esUuid(parametros.grupo) ? parametros.grupo : "";
  const responsable = esUuid(parametros.responsable) ? parametros.responsable : "";
  const programadas = Number(parametros.programadas);

  const [semana, grupos, entrenadores] = await Promise.all([listarSemana(supabase, lunes), listarGrupos(supabase), listarEntrenadores(supabase)]);
  // Los choques se buscan en toda la semana, aunque haya un filtro activo.
  const choques = buscarChoques(semana);
  const sesiones = semana.filter((s) => (!grupo || s.grupo_id === grupo) && (!responsable || s.entrenador_id === responsable));
  const filtros: Record<string, string> = {};
  if (grupo) filtros.grupo = grupo;
  if (responsable) filtros.responsable = responsable;

  return (
    <main className="shell admin-page">
      <div className="admin-heading">
        <div>
          <h1>Calendario</h1>
          <p className="admin-lead">Todas las horas son de Quito.</p>
        </div>
        <div className="heading-actions">
          <Link className="secondary-action admin-button" href="/admin/calendario/recursos">
            Canchas y responsables
          </Link>
          <Link className="primary-action admin-button" href="/admin/calendario/nueva">
            Programar actividad
          </Link>
        </div>
      </div>
      {Number.isInteger(programadas) && programadas > 0 ? (
        <p className="admin-notice" role="status">
          {programadas === 1 ? "Se programó 1 sesión." : `Se programaron ${programadas} sesiones.`}
        </p>
      ) : null}
      <form className="admin-filters" method="get" aria-label="Filtrar calendario">
        <input type="hidden" name="semana" value={lunes} />
        <div className="field">
          <label htmlFor="filtro-grupo">Grupo</label>
          <select id="filtro-grupo" name="grupo" defaultValue={grupo}>
            <option value="">Todos</option>
            {grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nombre}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filtro-responsable">Responsable</label>
          <select id="filtro-responsable" name="responsable" defaultValue={responsable}>
            <option value="">Todos</option>
            {entrenadores.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="secondary-action admin-button">
          Filtrar
        </button>
      </form>
      <NavegacionSemana lunes={lunes} ruta="/admin/calendario" extra={filtros} />
      <Agenda
        lunes={lunes}
        sesiones={sesiones}
        choques={choques}
        enlace={(id) => `/admin/calendario/sesiones/${id}`}
        vacio="No hay actividades programadas esta semana."
      />
    </main>
  );
}
