import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { conRetorno, leerFiltrosDocumentos, rutaDocumentos, type FiltrosDocumentos } from "../../../../modules/academia/admin/listados";
import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { revisarDocumento } from "../../../../modules/documentos/acciones";
import { formatearTamano } from "../../../../modules/documentos/archivo";
import { buscarEnBandeja, listarTiposDocumento } from "../../../../modules/documentos/datos";
import { FormularioBusqueda, Paginacion, ResumenResultados, SelectorFiltro } from "../../../../shared/listado";
import { esConsultaCanonica, totalPaginas } from "../../../../shared/listados";
import { VolverAFila } from "../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Documentos | Administración Leones FC" };

const bandejas = [
  { estado: "pendiente", texto: "Por revisar", vacio: "No hay documentos por revisar." },
  { estado: "observada", texto: "Corrección pedida", vacio: "No hay documentos esperando corrección." },
  { estado: "aprobada", texto: "Aprobados", vacio: "Todavía no hay documentos aprobados." },
] as const;

export default async function DocumentosAdminPage({ searchParams }: PageProps<"/admin/documentos">) {
  const { supabase } = await exigirAdministrador("/admin/documentos");
  const parametros = await searchParams;
  const filtros = leerFiltrosDocumentos(parametros);
  if (!esConsultaCanonica(parametros, rutaDocumentos(filtros))) redirect(rutaDocumentos(filtros));
  const bandeja = bandejas.find((b) => b.estado === filtros.estado) ?? bandejas[0];
  const [{ filas: versiones, total }, tipos] = await Promise.all([buscarEnBandeja(supabase, filtros), listarTiposDocumento(supabase)]);
  if (versiones.length === 0 && total > 0) redirect(rutaDocumentos({ ...filtros, pagina: totalPaginas(total) }));
  const filtrando = filtros.q !== "" || filtros.tipo !== null;
  const ruta = (cambios: Partial<FiltrosDocumentos>) => rutaDocumentos({ ...filtros, ...cambios });
  const actual = rutaDocumentos(filtros);

  return (
    <main className="shell admin-page">
      <h1>Documentos</h1>
      <p className="admin-lead">Al pedir una corrección, la familia ve tu observación y puede subir un archivo nuevo.</p>
      <nav className="admin-tabs" aria-label="Estado de los documentos">
        {bandejas.map((b) => (
          <Link key={b.estado} href={ruta({ estado: b.estado, pagina: 1 })} aria-current={b.estado === bandeja.estado ? "page" : undefined}>
            {b.texto}
          </Link>
        ))}
      </nav>
      <FormularioBusqueda
        key={actual}
        ruta="/admin/documentos"
        etiqueta="Buscar por alumno"
        q={filtros.q}
        ocultos={filtros.estado === "pendiente" ? undefined : { estado: filtros.estado }}
        restablecer={filtrando ? ruta({ q: "", tipo: null, pagina: 1 }) : null}
      >
        <SelectorFiltro id="filtro-tipo" nombre="tipo" etiqueta="Tipo de documento" valor={filtros.tipo} todas="Todos" opciones={tipos} />
      </FormularioBusqueda>
      <ResumenResultados total={total} pagina={filtros.pagina} unidad={["documento", "documentos"]} />
      {versiones.length === 0 ? (
        <p className="empty-note">{filtrando ? "Ningún documento de esta bandeja coincide con la búsqueda." : bandeja.vacio}</p>
      ) : (
        <ul className="document-list" aria-label={bandeja.texto}>
          {versiones.map((v) => {
            const alumno = `${v.alumno.nombres} ${v.alumno.apellidos}`;
            return (
              <li key={v.id} id={`documento-${v.id}`} className="admin-card document-card">
                <div className="document-heading">
                  <h2>
                    <Link href={conRetorno(`/admin/alumnos/${v.alumno.id}`, actual, `documento-${v.id}`)}>{alumno}</Link> · {v.tipo}
                  </h2>
                </div>
                <p className="document-file">
                  <a href={`/archivos/${v.id}`} target="_blank" rel="noopener">
                    {v.nombre_original}
                  </a>
                  <span>
                    Versión {v.numero} · {formatearTamano(v.tamano_bytes)} · recibido {formatearFecha(v.subido_en)}
                  </span>
                </p>
                {v.estado === "observada" ? (
                  <p className="document-observation">
                    <strong>Corrección pedida:</strong> {v.observacion}
                  </p>
                ) : null}
                {v.estado === "pendiente" ? (
                  <div className="document-review">
                    <FormularioAccion accion={revisarDocumento.bind(null, v.id, true)} boton="Aprobar" enviando="Aprobando…" etiqueta={`Aprobar ${v.tipo} de ${alumno}`} />
                    <FormularioAccion
                      accion={revisarDocumento.bind(null, v.id, false)}
                      boton="Pedir corrección"
                      enviando="Enviando…"
                      variante="secundario"
                      etiqueta={`Pedir corrección de ${v.tipo} de ${alumno}`}
                    >
                      <div className="field">
                        <label htmlFor={`observacion-${v.id}`}>Qué debe corregir la familia</label>
                        <textarea id={`observacion-${v.id}`} name="observacion" rows={2} maxLength={500} required />
                      </div>
                    </FormularioAccion>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <Paginacion pagina={filtros.pagina} total={total} enlace={(pagina) => ruta({ pagina })} etiqueta="Páginas de documentos" />
      <VolverAFila />
    </main>
  );
}
