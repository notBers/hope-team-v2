import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { obtenerAreas } from "../../../../../modules/areas/areas";
import { exigirGeneral } from "../../../../../modules/cuenta/sesion";
import { leerCambios, leerPersonal } from "../../../../../modules/general/datos";
import { accionClara, entidadClara, resumenDetalle, textoEntidad } from "../../../../../modules/general/textos";
import { leerFiltrosAuditoria } from "../../../../../modules/general/validacion";
import { Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { construirRuta, TAMANO_PAGINA, totalPaginas } from "../../../../../shared/listados";

export const metadata: Metadata = { title: "Auditoría" };

export default async function AuditoriaPage({ searchParams }: PageProps<"/admin/general/auditoria">) {
  const { supabase } = await exigirGeneral("/admin/general/auditoria");
  const filtros = leerFiltrosAuditoria(await searchParams);
  const [areas, cambios, personal] = await Promise.all([obtenerAreas(supabase), leerCambios(supabase, filtros, TAMANO_PAGINA), leerPersonal(supabase)]);
  const ruta = (pagina: number) =>
    construirRuta("/admin/general/auditoria", { entidad: filtros.entidad, area: filtros.area, desde: filtros.desde, hasta: filtros.hasta, pagina });
  if (filtros.pagina > 1 && cambios.filas.length === 0) redirect(ruta(Math.min(totalPaginas(cambios.total), filtros.pagina - 1)));
  const actores = new Map(personal.administradores.map((a) => [a.user_id, a.nombre]));
  const nombreArea = new Map(areas.map((a) => [a.id, a.nombre]));
  const filtrando = !!(filtros.entidad || filtros.area || filtros.desde || filtros.hasta);

  return (
    <main className="shell admin-page">
      <h1>Auditoría</h1>
      <p className="admin-lead">Ves los cambios generales y los de las áreas que puedes consultar.</p>
      <Form className="admin-filters list-search" action="/admin/general/auditoria" key={ruta(1)} aria-label="Filtrar cambios">
        <div className="field">
          <label htmlFor="a-entidad">Sobre</label>
          <select id="a-entidad" name="entidad" defaultValue={filtros.entidad ?? ""}>
            <option value="">Todo</option>
            {Object.entries(textoEntidad)
              .sort(([, a], [, b]) => a.localeCompare(b, "es"))
              .map(([clave, texto]) => (
                <option key={clave} value={clave}>
                  {texto}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="a-area">Área</label>
          <select id="a-area" name="area" defaultValue={filtros.area ?? ""}>
            <option value="">Todas</option>
            <option value="general">General</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="a-desde">Desde</label>
          <input id="a-desde" name="desde" type="date" defaultValue={filtros.desde ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="a-hasta">Hasta</label>
          <input id="a-hasta" name="hasta" type="date" defaultValue={filtros.hasta ?? ""} />
        </div>
        <div className="list-search-actions">
          <button type="submit" className="secondary-action admin-button">
            Filtrar
          </button>
          {filtrando ? (
            <Link className="list-reset" href="/admin/general/auditoria">
              Restablecer
            </Link>
          ) : null}
        </div>
      </Form>
      <ResumenResultados total={cambios.total} pagina={filtros.pagina} unidad={["cambio", "cambios"]} />
      {cambios.filas.length === 0 ? (
        <p className="empty-note">{filtrando ? "Ningún cambio coincide con los filtros." : "Todavía no hay cambios registrados."}</p>
      ) : (
        <table className="admin-table" aria-label="Cambios">
          <thead>
            <tr>
              <th scope="col">Qué pasó</th>
              <th scope="col">Sobre</th>
              <th scope="col">Quién</th>
              <th scope="col">Área</th>
              <th scope="col">Cuándo</th>
            </tr>
          </thead>
          <tbody>
            {cambios.filas.map((c) => (
              <tr key={c.id}>
                <th scope="row">
                  {accionClara(c.accion)}
                  {resumenDetalle(c.detalle) ? <span className="field-help"> · {resumenDetalle(c.detalle)}</span> : null}
                </th>
                <td data-etiqueta="Sobre">{entidadClara(c.entidad)}</td>
                <td data-etiqueta="Quién">{actores.get(c.actor) ?? "Otra cuenta"}</td>
                <td data-etiqueta="Área">{c.area_id ? (nombreArea.get(c.area_id) ?? "Área") : "General"}</td>
                <td data-etiqueta="Cuándo">{formatearFecha(c.creado_en)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Paginacion total={cambios.total} pagina={filtros.pagina} enlace={ruta} etiqueta="Páginas de cambios" />
    </main>
  );
}
