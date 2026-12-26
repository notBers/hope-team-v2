import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buscarAlumnos, listarCategorias } from "../../../../modules/academia/admin/datos";
import { conRetorno, leerFiltrosAlumnos, rutaAlumnos, type FiltrosAlumnos } from "../../../../modules/academia/admin/listados";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { FormularioBusqueda, Paginacion, ResumenResultados, SelectorFiltro } from "../../../../shared/listado";
import { esConsultaCanonica, totalPaginas } from "../../../../shared/listados";
import { VolverAFila } from "../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Alumnos | Administración Leones FC" };

export default async function AlumnosAdminPage({ searchParams }: PageProps<"/admin/alumnos">) {
  const { supabase } = await exigirAdministrador("/admin/alumnos");
  const parametros = await searchParams;
  const filtros = leerFiltrosAlumnos(parametros);
  if (!esConsultaCanonica(parametros, rutaAlumnos(filtros))) redirect(rutaAlumnos(filtros));
  const [{ filas: alumnos, total }, categorias] = await Promise.all([buscarAlumnos(supabase, filtros), listarCategorias(supabase)]);
  if (alumnos.length === 0 && total > 0) redirect(rutaAlumnos({ ...filtros, pagina: totalPaginas(total) }));

  const archivados = filtros.estado === "archivados";
  const filtrando = filtros.q !== "" || filtros.categoria !== null;
  const ruta = (cambios: Partial<FiltrosAlumnos>) => rutaAlumnos({ ...filtros, ...cambios });
  const actual = rutaAlumnos(filtros);

  return (
    <main className="shell admin-page">
      <div className="admin-heading">
        <div>
          <h1>Alumnos</h1>
          {archivados ? <p className="admin-lead">Para que un alumno vuelva a la lista activa, ábrelo y restáuralo desde su ficha.</p> : null}
        </div>
        <Link className="primary-action admin-button" href="/admin/alumnos/nuevo">
          Nuevo alumno
        </Link>
      </div>
      <nav className="admin-tabs" aria-label="Estado de los alumnos">
        <Link href={ruta({ estado: "activos", pagina: 1 })} aria-current={archivados ? undefined : "page"}>
          Activos
        </Link>
        <Link href={ruta({ estado: "archivados", pagina: 1 })} aria-current={archivados ? "page" : undefined}>
          Archivados
        </Link>
      </nav>
      <FormularioBusqueda
        key={actual}
        ruta="/admin/alumnos"
        etiqueta="Buscar por nombres o apellidos"
        q={filtros.q}
        ocultos={archivados ? { estado: "archivados" } : undefined}
        restablecer={filtrando ? ruta({ q: "", categoria: null, pagina: 1 }) : null}
      >
        <SelectorFiltro
          id="filtro-categoria"
          nombre="categoria"
          etiqueta="Categoría"
          valor={filtros.categoria}
          todas="Todas"
          opciones={categorias.map((c) => ({ id: c.id, nombre: c.archivado_en ? `${c.nombre} (archivada)` : c.nombre }))}
        />
      </FormularioBusqueda>
      <ResumenResultados total={total} pagina={filtros.pagina} unidad={["alumno", "alumnos"]} />
      {alumnos.length === 0 ? (
        <p className="empty-note">
          {filtrando ? "Ningún alumno coincide con la búsqueda." : archivados ? "No hay alumnos archivados." : "Todavía no hay alumnos activos."}
        </p>
      ) : (
        <table className="admin-table">
          <caption className="sr-only">{archivados ? "Alumnos archivados" : "Alumnos activos"}</caption>
          <thead>
            <tr>
              <th scope="col">Alumno</th>
              <th scope="col">Categoría</th>
              <th scope="col">Grupo</th>
              <th scope="col">Familia</th>
            </tr>
          </thead>
          <tbody>
            {alumnos.map((alumno) => (
              <tr key={alumno.id} id={`alumno-${alumno.id}`}>
                <th scope="row">
                  <Link href={conRetorno(`/admin/alumnos/${alumno.id}`, actual, `alumno-${alumno.id}`)}>
                    {alumno.apellidos}, {alumno.nombres}
                  </Link>
                </th>
                <td data-etiqueta="Categoría">{alumno.categoria}</td>
                <td data-etiqueta="Grupo">{alumno.grupo ?? <span className="muted">Sin grupo</span>}</td>
                <td data-etiqueta="Familia">
                  {alumno.familias.length > 0 ? alumno.familias.join(", ") : <span className="muted">Sin familia</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Paginacion pagina={filtros.pagina} total={total} enlace={(pagina) => ruta({ pagina })} etiqueta="Páginas de alumnos" />
      <VolverAFila />
    </main>
  );
}
