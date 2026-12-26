import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buscarFamilias } from "../../../../modules/academia/admin/familias";
import { conRetorno, leerFiltrosFamilias, rutaFamilias } from "../../../../modules/academia/admin/listados";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../shared/listado";
import { esConsultaCanonica, totalPaginas } from "../../../../shared/listados";
import { VolverAFila } from "../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Familias | Administración Leones FC" };

export default async function FamiliasAdminPage({ searchParams }: PageProps<"/admin/familias">) {
  const { supabase } = await exigirAdministrador("/admin/familias");
  const parametros = await searchParams;
  const filtros = leerFiltrosFamilias(parametros);
  if (!esConsultaCanonica(parametros, rutaFamilias(filtros))) redirect(rutaFamilias(filtros));
  const { filas: familias, total } = await buscarFamilias(supabase, filtros);
  if (familias.length === 0 && total > 0) redirect(rutaFamilias({ ...filtros, pagina: totalPaginas(total) }));
  const actual = rutaFamilias(filtros);

  return (
    <main className="shell admin-page">
      <div className="admin-heading">
        <h1>Familias</h1>
        <Link className="primary-action admin-button" href="/admin/familias/nueva">
          Nueva familia
        </Link>
      </div>
      <FormularioBusqueda key={actual} ruta="/admin/familias" etiqueta="Buscar por nombre de familia" q={filtros.q} restablecer={filtros.q ? "/admin/familias" : null} />
      <ResumenResultados total={total} pagina={filtros.pagina} unidad={["familia", "familias"]} />
      {familias.length === 0 ? (
        <p className="empty-note">{filtros.q ? "Ninguna familia coincide con la búsqueda." : "Todavía no hay familias."}</p>
      ) : (
        <table className="admin-table">
          <caption className="sr-only">Familias</caption>
          <thead>
            <tr>
              <th scope="col">Familia</th>
              <th scope="col">Representantes</th>
              <th scope="col">Alumnos</th>
              <th scope="col">Invitaciones pendientes</th>
            </tr>
          </thead>
          <tbody>
            {familias.map((f) => (
              <tr key={f.id} id={`familia-${f.id}`}>
                <th scope="row">
                  <Link href={conRetorno(`/admin/familias/${f.id}`, actual, `familia-${f.id}`)}>{f.nombre}</Link>
                  {f.archivada ? <span className="status-tag">Archivada</span> : null}
                </th>
                <td data-etiqueta="Representantes">{f.representantes}</td>
                <td data-etiqueta="Alumnos">{f.alumnos}</td>
                <td data-etiqueta="Invitaciones pendientes">{f.invitacionesPendientes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Paginacion pagina={filtros.pagina} total={total} enlace={(pagina) => rutaFamilias({ ...filtros, pagina })} etiqueta="Páginas de familias" />
      <VolverAFila />
    </main>
  );
}
