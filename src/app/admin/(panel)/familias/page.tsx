import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buscarFamilias } from "../../../../modules/academia/admin/familias";
import { conRetorno, leerFiltrosFamilias, rutaFamilias } from "../../../../modules/academia/admin/listados";
import { exigirArea } from "../../../../modules/areas/areas";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../shared/listado";
import { esConsultaCanonica, totalPaginas } from "../../../../shared/listados";
import { VolverAFila } from "../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Cuentas" };

export default async function CuentasAdminPage({ searchParams }: PageProps<"/admin/familias">) {
  const { supabase, area, puedeGestionar } = await exigirArea("/admin/familias");
  const parametros = await searchParams;
  const filtros = leerFiltrosFamilias(parametros);
  if (!esConsultaCanonica(parametros, rutaFamilias(filtros))) redirect(rutaFamilias(filtros));
  const { filas: cuentas, total } = await buscarFamilias(supabase, filtros);
  if (cuentas.length === 0 && total > 0) redirect(rutaFamilias({ ...filtros, pagina: totalPaginas(total) }));
  const actual = rutaFamilias(filtros);
  const titulo = area.modulos.includes("academia") ? "Cuentas" : "Clientes";

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <h1>{titulo}</h1>
        {puedeGestionar ? (
          <div className="encabezado-acciones">
            <Link className="primary-action admin-button" href="/admin/familias/nueva">
              Nueva cuenta
            </Link>
          </div>
        ) : null}
      </div>
      <FormularioBusqueda key={actual} ruta="/admin/familias" etiqueta="Buscar por nombre de la cuenta" q={filtros.q} restablecer={filtros.q ? "/admin/familias" : null} />
      <ResumenResultados total={total} pagina={filtros.pagina} unidad={["cuenta", "cuentas"]} />
      {cuentas.length === 0 ? (
        <p className="empty-note">{filtros.q ? "Ninguna cuenta coincide con la búsqueda." : "Todavía no hay cuentas."}</p>
      ) : (
        <table className="admin-table">
          <caption className="sr-only">{titulo}</caption>
          <thead>
            <tr>
              <th scope="col">Cuenta</th>
              <th scope="col">Contactos</th>
              <th scope="col">Alumnos</th>
              <th scope="col">Invitaciones pendientes</th>
            </tr>
          </thead>
          <tbody>
            {cuentas.map((c) => (
              <tr key={c.id} id={`familia-${c.id}`}>
                <th scope="row">
                  <Link href={conRetorno(`/admin/familias/${c.id}`, actual, `familia-${c.id}`)}>{c.nombre}</Link>
                  {c.externa ? <span className="status-tag">Cliente externo</span> : null}
                  {c.archivada ? <span className="status-tag">Archivada</span> : null}
                </th>
                <td data-etiqueta="Contactos">{c.representantes}</td>
                <td data-etiqueta="Alumnos">{c.alumnos}</td>
                <td data-etiqueta="Invitaciones pendientes">{c.invitacionesPendientes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Paginacion pagina={filtros.pagina} total={total} enlace={(pagina) => rutaFamilias({ ...filtros, pagina })} etiqueta="Páginas de cuentas" />
      <VolverAFila />
    </main>
  );
}
