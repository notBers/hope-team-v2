import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { textoEstadoAlumno, tonoEstadoAlumno } from "../../../../modules/academia/alumnos";
import { buscarAlumnos, listarCategorias } from "../../../../modules/academia/admin/datos";
import { conRetorno, estadosLista, leerFiltrosAlumnos, rutaAlumnos, type EstadoLista, type FiltrosAlumnos } from "../../../../modules/academia/admin/listados";
import { exigirArea } from "../../../../modules/areas/areas";
import { iniciales } from "../../../../modules/fotos/reglas";
import { FormularioBusqueda, Paginacion, ResumenResultados, SelectorFiltro } from "../../../../shared/listado";
import { esConsultaCanonica, totalPaginas } from "../../../../shared/listados";
import { VolverAFila } from "../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Alumnos" };

const textoEstado: Record<EstadoLista, string> = { activo: "Activos", suspendido: "Suspendidos", baja: "Baja", todos: "Todos", archivados: "Archivados" };
const vacio: Record<EstadoLista, string> = {
  activo: "Todavía no hay alumnos activos.",
  suspendido: "No hay alumnos suspendidos.",
  baja: "No hay alumnos de baja.",
  todos: "Todavía no hay alumnos.",
  archivados: "No hay alumnos archivados.",
};

export default async function AlumnosAdminPage({ searchParams }: PageProps<"/admin/alumnos">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/alumnos", "academia");
  const parametros = await searchParams;
  const filtros = leerFiltrosAlumnos(parametros);
  if (!esConsultaCanonica(parametros, rutaAlumnos(filtros))) redirect(rutaAlumnos(filtros));
  const [{ filas: alumnos, total }, categorias] = await Promise.all([buscarAlumnos(supabase, filtros), listarCategorias(supabase)]);
  if (alumnos.length === 0 && total > 0) redirect(rutaAlumnos({ ...filtros, pagina: totalPaginas(total) }));

  const filtrando = filtros.q !== "" || filtros.categoria !== null;
  const ruta = (cambios: Partial<FiltrosAlumnos>) => rutaAlumnos({ ...filtros, ...cambios });
  const actual = rutaAlumnos(filtros);

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <h1>Alumnos</h1>
        {puedeGestionar ? (
          <div className="encabezado-acciones">
            <Link className="primary-action admin-button" href="/admin/alumnos/nuevo">
              Nuevo alumno
            </Link>
          </div>
        ) : null}
      </div>
      <nav className="admin-tabs" aria-label="Estado de los alumnos">
        {estadosLista.map((estado) => (
          <Link key={estado} href={ruta({ estado, pagina: 1 })} aria-current={filtros.estado === estado ? "page" : undefined}>
            {textoEstado[estado]}
          </Link>
        ))}
      </nav>
      <FormularioBusqueda
        key={actual}
        ruta="/admin/alumnos"
        etiqueta="Buscar por nombre"
        q={filtros.q}
        ocultos={filtros.estado === "activo" ? undefined : { estado: filtros.estado }}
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
        <p className="empty-note">{filtrando ? "Ningún alumno coincide con la búsqueda." : vacio[filtros.estado]}</p>
      ) : (
        <table className="admin-table">
          <caption className="sr-only">Alumnos: {textoEstado[filtros.estado].toLowerCase()}</caption>
          <thead>
            <tr>
              <th scope="col">Alumno</th>
              <th scope="col">Matrícula</th>
              <th scope="col">Categoría</th>
              <th scope="col">Estado</th>
              <th scope="col">Cuenta</th>
            </tr>
          </thead>
          <tbody>
            {alumnos.map((alumno) => (
              <tr key={alumno.id} id={`alumno-${alumno.id}`}>
                <th scope="row">
                  <span className="alumno-celda">
                    {alumno.fotoId ? (
                      // Foto privada servida con la sesión: sin optimizador de imágenes.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="fila-foto" src={`/fotos/${alumno.fotoId}`} alt="" width={36} height={44} loading="lazy" />
                    ) : (
                      <span className="fila-inicial" aria-hidden="true">
                        {iniciales(alumno.nombres, alumno.apellidos)}
                      </span>
                    )}
                    <Link href={conRetorno(`/admin/alumnos/${alumno.id}`, actual, `alumno-${alumno.id}`)}>
                      {alumno.apellidos}, {alumno.nombres}
                    </Link>
                  </span>
                </th>
                <td data-etiqueta="Matrícula" className="cifra">
                  {alumno.matricula}
                </td>
                <td data-etiqueta="Categoría">{alumno.categoria}</td>
                <td data-etiqueta="Estado">
                  <span className="estado-tag" data-tono={alumno.archivado ? "acero" : tonoEstadoAlumno[alumno.estado]}>
                    {alumno.archivado ? "Archivado" : textoEstadoAlumno[alumno.estado]}
                  </span>
                </td>
                <td data-etiqueta="Cuenta">{alumno.cuentas.length > 0 ? alumno.cuentas.join(", ") : <span className="muted">Sin cuenta</span>}</td>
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
