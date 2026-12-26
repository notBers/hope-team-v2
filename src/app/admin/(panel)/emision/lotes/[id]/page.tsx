import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../../../modules/areas/areas";
import { Encabezado } from "../../../../../../modules/finanzas/encabezado";
import { procesarLote, reintentarEmision } from "../../../../../../modules/finanzas/emision/acciones";
import { areaDeLote, leerLote, listarEmisiones } from "../../../../../../modules/finanzas/emision/datos";
import { estadosEmision, sePuedeReintentar, textoEstadoEmision, textoOrigenLote, type EstadoEmision } from "../../../../../../modules/finanzas/emision/textos";
import { maximoMotivo } from "../../../../../../modules/finanzas/planes/validacion";
import { formatearDia } from "../../../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../../../shared/format-mxn";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../../../shared/listado";
import { construirRuta, leerBusqueda, leerPagina, valor } from "../../../../../../shared/listados";

export const metadata: Metadata = { title: "Lote de emisión" };

export default async function LoteEmisionPage({ params, searchParams }: PageProps<"/admin/emision/lotes/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) notFound();
  const ruta = `/admin/emision/lotes/${id}`;
  const { supabase, areas } = await exigirArea(ruta, "academia");
  const parametros = await searchParams;
  const pedido = valor(parametros, "estado");
  const estado = estadosEmision.find((e) => e === pedido) ?? null;
  const q = leerBusqueda(valor(parametros, "q"));
  const pagina = leerPagina(valor(parametros, "pagina"));

  const lote = await leerLote(supabase, id);
  if (!lote) notFound();
  const areaId = await areaDeLote(supabase, id);
  const area = areas.find((a) => a.id === areaId);
  if (!area) notFound();
  const puedeGestionar = area.nivel === "gestion";
  const emisiones = await listarEmisiones(supabase, id, { estado, q }, pagina);
  const conteo: Record<EstadoEmision, number> = {
    pendiente: lote.pendientes,
    emitido: lote.emitidos,
    cubierto: lote.cubiertos,
    beca: lote.becas,
    omitido: lote.omitidos,
    revision: lote.revisiones,
    fallido: lote.fallidos,
  };
  const enlace = (extra: Record<string, string | number | null>) => construirRuta(ruta, { estado, q, ...extra });

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/emision">
        Volver a cobro automático
      </Link>
      <Encabezado titulo={`Lote ${textoOrigenLote[lote.origen].toLowerCase()} del ${formatearDia(lote.fecha_referencia)}`} area={area} />
      <p className="admin-lead">
        {lote.plan ? `${lote.plan}, período desde el ${formatearDia(lote.periodo_desde!)}. ` : ""}
        Creado {formatearFecha(lote.creado_en)} con {lote.candidatos} {lote.candidatos === 1 ? "candidato" : "candidatos"}.
      </p>

      <dl className="balance-summary emision-totales" aria-label="Resumen del lote">
        <div>
          <dt>Emitidos</dt>
          <dd>{lote.emitidos}</dd>
        </div>
        <div>
          <dt>Importe emitido</dt>
          <dd>{formatMxn(lote.importe_centavos)}</dd>
        </div>
        <div>
          <dt>Saldo a favor aplicado</dt>
          <dd>{formatMxn(lote.aplicado_centavos)}</dd>
        </div>
        <div>
          <dt>Queda por cobrar</dt>
          <dd>{formatMxn(lote.pendiente_centavos)}</dd>
        </div>
      </dl>

      <section className="admin-card admin-block" aria-labelledby="procesar-titulo">
        <h2 id="procesar-titulo">
          {lote.pendientes === 0
            ? "Sin candidatos pendientes"
            : `${lote.pendientes} ${lote.pendientes === 1 ? "candidato pendiente" : "candidatos pendientes"}`}
        </h2>
        <p className="admin-fact">Cada candidato se emite en su propia operación. Si algo falla, el resto sigue y el fallido queda para reintentar.</p>
        {puedeGestionar ? (
        <FormularioAccion
          accion={procesarLote.bind(null, id)}
          boton="Procesar pendientes"
          enviando="Procesando…"
          etiqueta="Procesar el lote"
          deshabilitado={lote.pendientes === 0}
        />
        ) : null}
      </section>

      <nav className="admin-tabs" aria-label="Estado de los candidatos">
        <Link href={construirRuta(ruta, { q })} aria-current={estado === null ? "page" : undefined}>
          Todos ({lote.candidatos})
        </Link>
        {estadosEmision
          .filter((e) => conteo[e] > 0 || e === estado)
          .map((e) => (
            <Link key={e} href={construirRuta(ruta, { estado: e, q })} aria-current={estado === e ? "page" : undefined}>
              {textoEstadoEmision[e]} ({conteo[e]})
            </Link>
          ))}
      </nav>
      <FormularioBusqueda
        ruta={ruta}
        etiqueta="Buscar alumno"
        q={q}
        ocultos={estado ? { estado } : undefined}
        restablecer={q ? construirRuta(ruta, { estado }) : null}
      />
      <ResumenResultados total={emisiones.total} pagina={pagina} unidad={["candidato", "candidatos"]} />
      {emisiones.total === 0 ? (
        <p className="empty-note">No hay candidatos con ese filtro.</p>
      ) : (
        <div className="admin-card emision-tabla">
          <table className="admin-table" aria-label="Candidatos del lote">
            <thead>
              <tr>
                <th scope="col">Alumno</th>
                <th scope="col">Resultado</th>
                <th scope="col" className="importe">
                  Importe
                </th>
                <th scope="col" className="importe">
                  Saldo aplicado
                </th>
                <th scope="col" className="importe">
                  Por cobrar
                </th>
              </tr>
            </thead>
            <tbody>
              {emisiones.filas.map((e) => (
                <tr key={e.id}>
                  <th scope="row">
                    <Link href={`/admin/alumnos/${e.alumno_id}`}>
                      {e.alumnos.nombres} {e.alumnos.apellidos}
                    </Link>
                    <span className="muted emision-creado">
                      {e.planes.nombre} · {formatearDia(e.periodo_desde)} al {formatearDia(e.periodo_hasta)}
                    </span>
                  </th>
                  <td data-etiqueta="Resultado">
                    <span className={`estado-tag emision-${e.estado}`}>{textoEstadoEmision[e.estado]}</span>
                    {e.intentos > 1 ? <span className="muted"> {e.intentos} intentos</span> : null}
                    {e.motivo ? <span className="emision-motivo">{e.motivo}</span> : null}
                    {puedeGestionar && sePuedeReintentar(e.estado) ? (
                      <details className="admin-details">
                        <summary>Reintentar</summary>
                        <FormularioAccion
                          accion={reintentarEmision.bind(null, e.id, id)}
                          boton="Dejar pendiente"
                          enviando="Guardando…"
                          variante="secundario"
                          etiqueta={`Reintentar la emisión de ${e.alumnos.nombres} ${e.alumnos.apellidos}`}
                        >
                          <div className="field">
                            <label htmlFor={`motivo-${e.id}`}>Qué cambió</label>
                            <input id={`motivo-${e.id}`} name="motivo" maxLength={maximoMotivo} required />
                          </div>
                        </FormularioAccion>
                      </details>
                    ) : null}
                  </td>
                  <td data-etiqueta="Importe" className="importe">
                    {e.estado === "emitido" && e.importe_centavos !== null ? formatMxn(e.importe_centavos) : "—"}
                  </td>
                  <td data-etiqueta="Saldo aplicado" className="importe">
                    {e.estado === "emitido" && e.aplicado_centavos ? formatMxn(e.aplicado_centavos) : "—"}
                  </td>
                  <td data-etiqueta="Por cobrar" className="importe">
                    {e.estado === "emitido" && e.pendiente_centavos !== null ? formatMxn(e.pendiente_centavos) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Paginacion pagina={pagina} total={emisiones.total} enlace={(n) => enlace({ pagina: n })} etiqueta="Páginas del lote" />
    </main>
  );
}
