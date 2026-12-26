import type { Metadata } from "next";
import Link from "next/link";
import { listarCategorias } from "../../../../modules/academia/admin/datos";
import { Calendario } from "../../../../modules/actividad/calendario/agenda";
import { rutaAviso } from "../../../../modules/actividad/calendario/aviso";
import { listarSesiones, sesionProgramada } from "../../../../modules/actividad/calendario/datos";
import { textoTipo, tipos } from "../../../../modules/actividad/calendario/validacion";
import { filtrarSesiones, leerFiltrosCalendario, rangoVista, type Vista } from "../../../../modules/actividad/calendario/vista";
import { exigirArea } from "../../../../modules/areas/areas";
import { valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Calendario" };

const vistas: readonly Vista[] = ["semana", "mes", "agenda"];

export default async function CalendarioAdminPage({ searchParams }: PageProps<"/admin/calendario">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/calendario", "academia");
  const parametros = await searchParams;
  const filtros = leerFiltrosCalendario(parametros, vistas);
  const rango = rangoVista(filtros.vista, filtros.fecha);
  const programadas = Number(valor(parametros, "programadas"));
  const [sesiones, categorias, nueva] = await Promise.all([
    listarSesiones(supabase, rango.desde, rango.hasta),
    listarCategorias(supabase),
    sesionProgramada(supabase, valor(parametros, "actividad") ?? ""),
  ]);

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <h1>Calendario</h1>
        {puedeGestionar ? (
          <div className="encabezado-acciones">
            <Link className="primary-action admin-button" href="/admin/calendario/nueva">
              Programar actividad
            </Link>
          </div>
        ) : null}
      </div>
      {Number.isInteger(programadas) && programadas > 0 ? (
        <p className="form-ok" role="status">
          {programadas === 1 ? "Actividad programada." : `Se programaron ${programadas} fechas.`}
          {nueva && puedeGestionar ? (
            <>
              {" "}
              <Link className="enlace" href={rutaAviso("programada", nueva, nueva.serie_id !== null)}>
                Avisar a las cuentas
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      <form className="admin-filters" method="get" aria-label="Filtrar calendario">
        {filtros.vista !== vistas[0] ? <input type="hidden" name="vista" value={filtros.vista} /> : null}
        <input type="hidden" name="fecha" value={filtros.fecha} />
        <div className="field">
          <label htmlFor="filtro-tipo">Tipo</label>
          <select id="filtro-tipo" name="tipo" defaultValue={filtros.tipo ?? ""}>
            <option value="">Todos</option>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {textoTipo[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filtro-categoria">Categoría</label>
          <select id="filtro-categoria" name="categoria" defaultValue={filtros.categoria ?? ""}>
            <option value="">Todas</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="secondary-action admin-button">
          Filtrar
        </button>
      </form>
      <Calendario base="/admin/calendario" filtros={filtros} vistas={vistas} sesiones={filtrarSesiones(sesiones, filtros)} enlace={(id) => `/admin/calendario/sesiones/${id}`} />
    </main>
  );
}
