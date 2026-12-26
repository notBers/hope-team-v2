import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listarAlumnosVinculados } from "../../../modules/academia/alumnos";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import {
  historialCargos,
  historialPagosCuenta,
  listarFamiliasPropias,
  listarPlanesFamilia,
  pagosSinResolver,
  resultadosPagos,
  type ResultadoPago,
  type Pago,
} from "../../../modules/finanzas/cobros/datos";
import { leerFiltrosCuenta, rutaCuenta, type FiltrosCuenta } from "../../../modules/finanzas/historial";
import { disponiblePago, numeroRecibo, textoEstadoPago } from "../../../modules/finanzas/cobros/saldos";
import { TablaCargos } from "../../../modules/finanzas/cobros/tabla-cargos";
import { nombreLineaResultado } from "../../../modules/finanzas/cobros/reparto";
import { formatearDia, hoyEnQuito, textoPeriodicidad } from "../../../modules/finanzas/planes/vigencia";
import { saldoCargos, saldosFamilias } from "../../../modules/finanzas/totales";
import { CargarMas } from "../../../shared/cargar-mas";
import { formatUsd } from "../../../shared/format-usd";
import { esConsultaCanonica } from "../../../shared/listados";
import { VolverAFila } from "../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Pagos | Leones FC" };

export default async function PagosFamiliaPage({ searchParams }: PageProps<"/familia/pagos">) {
  const { supabase } = await exigirSesionFamiliar("/familia/pagos");
  const parametros = await searchParams;
  const filtros = leerFiltrosCuenta(parametros);
  const canonica = rutaCuenta(filtros);
  if (!esConsultaCanonica(parametros, canonica)) redirect(canonica);
  // Los totales se agregan en la base sobre todos los cargos y pagos de la
  // cuenta. Las listas separan lo pendiente, completo, del historial, que se
  // lee por tramos con «Cargar más».
  const [alumnos, familias, planes, abiertos, pendientes, historial, resueltos, deuda, saldos] = await Promise.all([
    listarAlumnosVinculados(supabase),
    listarFamiliasPropias(supabase),
    listarPlanesFamilia(supabase),
    historialCargos(supabase, { abiertos: true, extra: 100 }),
    pagosSinResolver(supabase),
    historialPagosCuenta(supabase, {
      anio: filtros.anio,
      hasta: filtros.pagos,
    }),
    historialCargos(supabase, {
      alumno: filtros.alumno,
      abiertos: false,
      anio: filtros.anio,
      hasta: filtros.cargos,
    }),
    saldoCargos(supabase),
    saldosFamilias(supabase),
  ]);
  // T027: lo pedido frente a lo aprobado, con la explicación de la administración.
  const resultados = await resultadosPagos(
    supabase,
    [...pendientes, ...historial.filas].filter((p) => p.origen === "familia").map((p) => p.id),
  );
  const alumnoFiltro = alumnos.find((a) => a.id === filtros.alumno);
  if (filtros.alumno && !alumnoFiltro) redirect(rutaCuenta({ ...filtros, alumno: null, cargos: null }));
  const anios = [...new Set([...historial.anios, ...resueltos.anios])].sort((a, b) => b - a);
  const nombreAlumno = new Map(alumnos.map((a) => [a.id, `${a.nombres} ${a.apellidos}`]));
  const siguiente = (cambio: Partial<FiltrosCuenta>, ancla: string) => `${rutaCuenta({ ...filtros, ...cambio })}#${ancla}`;
  const ultimoPago = historial.filas.at(-1);
  const ultimoCargo = resueltos.filas.at(-1);
  const hoy = hoyEnQuito();
  // Lo declarado en comprobantes por revisar: todavía no baja el saldo pendiente.
  const enRevision = pendientes.filter((p) => p.estado === "en_revision").reduce((t, p) => t + p.importe_declarado_centavos, 0);

  return (
    <main className="shell admin-page">
      <h1>Pagos</h1>
      <p className="admin-lead">
        Aquí ves lo que debes y tus pagos. Cuando envías un comprobante, la administración lo revisa y aquí verás si quedó aplicado o si falta algo. Si tienes saldo a favor, se descuenta solo de los próximos cargos.
      </p>
      <dl className="balance-summary cuenta-resumen" aria-label="Resumen de pagos">
        <div>
          <dt>Saldo pendiente</dt>
          <dd>{formatUsd(deuda.pendiente)}</dd>
        </div>
        {enRevision > 0 ? (
          <div>
            <dt>En revisión</dt>
            <dd>{formatUsd(enRevision)}</dd>
          </div>
        ) : null}
        {familias.map((familia) => (
          <div key={familia.id}>
            <dt>{familias.length > 1 ? `Saldo a favor · ${familia.nombre}` : "Saldo a favor"}</dt>
            <dd>{formatUsd(saldos.get(familia.id)?.a_favor ?? 0)}</dd>
          </div>
        ))}
      </dl>
      {pendientes.some((p) => p.estado === "en_revision") ? (
        <p className="admin-fact">
          Tienes <a href="#revision-titulo">comprobantes en revisión</a>. Lo que debes baja cuando la administración los confirma; mientras tanto, no vuelvas a pagar esos cargos.
        </p>
      ) : null}

      {alumnos.length === 0 ? (
        <p className="empty-note">Tu cuenta todavía no tiene alumnos vinculados. Si es un error, avisa a la administración del club.</p>
      ) : (
        <div className="admin-sections">
          {alumnos.map((alumno) => {
            const nombre = `${alumno.nombres} ${alumno.apellidos}`;
            const propios = planes.filter((p) => p.alumno_id === alumno.id);
            return (
              <section key={alumno.id} className="admin-card admin-card-wide" aria-labelledby={`alumno-${alumno.id}`}>
                <h2 id={`alumno-${alumno.id}`}>{nombre}</h2>
                <h3>Plan</h3>
                {propios.length === 0 ? (
                  <p className="empty-note">Sin plan asignado.</p>
                ) : (
                  <ul className="admin-history" aria-label={`Plan de ${nombre}`}>
                    {propios.map((p) => (
                      <li key={`${p.plan}-${p.vigente_desde}`}>
                        <strong>{p.plan}</strong>
                        <span>
                          {textoPeriodicidad[p.periodicidad]}
                          {p.tarifa_centavos !== null ? ` · tarifa ${formatUsd(p.tarifa_centavos)}` : ""} ·{" "}
                          {p.vigente_hasta ? `${formatearDia(p.vigente_desde)} – ${formatearDia(p.vigente_hasta)}` : `desde ${formatearDia(p.vigente_desde)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <h3>Por pagar</h3>
                {abiertos.filas.some((c) => c.alumno_id === alumno.id) ? (
                  <TablaCargos
            acciones={accionPagar}
                    cargos={abiertos.filas.filter((c) => c.alumno_id === alumno.id)}
                    hoy={hoy}
                    etiqueta={`Cargos por pagar de ${nombre}`}
                  />
                ) : (
                  <p className="empty-note">No hay cargos por pagar.</p>
                )}
              </section>
            );
          })}
        </div>
      )}

      {abiertos.filas.some((c) => c.origen === "tienda") ? (
        <section className="admin-card admin-card-wide admin-block" aria-labelledby="tienda-cargos-titulo">
          <h2 id="tienda-cargos-titulo">Pedidos de la tienda</h2>
          <TablaCargos
            acciones={accionPagar}
            cargos={abiertos.filas.filter((c) => c.origen === "tienda")}
            hoy={hoy}
            etiqueta="Cargos de la tienda"
            rutaPedido={(id) => `/familia/tienda/pedidos/${id}`}
          />
        </section>
      ) : null}

      {familias.length > 0 ? (
        <section className="admin-card admin-block" aria-labelledby="comprobante-titulo">
          <h2 id="comprobante-titulo">¿Hiciste una transferencia?</h2>
          <p className="admin-fact">Envía el comprobante y dinos qué pagas con él: puedes repartirlo entre tus hijos y la tienda, pagar una parte o dejarlo a favor.</p>
          {familias.length === 1 ? (
            <p>
              <a className="primary-action admin-button" href={`/familia/pagos/enviar?familia=${familias[0].id}`}>
                Enviar comprobante
              </a>
            </p>
          ) : (
            <ul className="envio-cuentas" aria-label="Enviar comprobante por cuenta">
              {familias.map((f) => (
                <li key={f.id}>
                  <a className="primary-action admin-button" href={`/familia/pagos/enviar?familia=${f.id}`}>
                    Enviar comprobante · {f.nombre}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {pendientes.length > 0 ? (
        <section className="admin-block" aria-labelledby="revision-titulo">
          <h2 id="revision-titulo" className="section-title">
            Comprobantes en revisión
          </h2>
          <ListaPagos pagos={pendientes} varias={familias.length > 1} etiqueta="Comprobantes en revisión" resultados={resultados} />
        </section>
      ) : null}

      <section className="admin-block" aria-labelledby="historial-titulo">
        <h2 id="historial-titulo" className="section-title">
          Historial
        </h2>
        <form className="historial-filtros" method="get" action="/familia/pagos" aria-label="Filtrar el historial">
          {alumnos.length > 1 ? (
            <div className="field">
              <label htmlFor="historial-alumno">Alumno</label>
              <select id="historial-alumno" name="alumno" defaultValue={filtros.alumno ?? ""}>
                <option value="">Todos</option>
                {alumnos.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombres} {a.apellidos}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="historial-anio">Año</label>
            <select id="historial-anio" name="anio" defaultValue={filtros.anio ?? ""}>
              <option value="">Todos</option>
              {anios.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="secondary-action admin-button">
            Ver
          </button>
        </form>

        <h3 id="pagos-titulo" className="historial-subtitulo">
          Pagos validados y anulados{filtros.anio ? ` en ${filtros.anio}` : ""}
        </h3>
        {historial.total === 0 ? (
          <p className="empty-note">
            {filtros.anio ? `No hay pagos validados ni anulados en ${filtros.anio}.` : "Todavía no hay pagos validados."}
          </p>
        ) : (
          <>
            <p className="historial-total">
              Validado{filtros.anio ? ` en ${filtros.anio}` : ""}: <strong>{formatUsd(historial.importe_validado_centavos)}</strong>
            </p>
            <ListaPagos pagos={historial.filas} varias={familias.length > 1} etiqueta="Pagos validados y anulados" resultados={resultados} />
          </>
        )}
        <CargarMas
          mostradas={historial.filas.length}
          total={historial.total}
          tope={historial.tope}
          que="pagos"
          href={
            historial.mas && ultimoPago
              ? siguiente(
                  {
                    pagos: { fecha: ultimoPago.fecha_pago, id: ultimoPago.id },
                  },
                  `pago-${ultimoPago.id}`,
                )
              : null
          }
        />

        <h3 id="cargos-historial-titulo" className="historial-subtitulo">
          Cargos pagados y anulados
          {alumnoFiltro ? ` de ${alumnoFiltro.nombres} ${alumnoFiltro.apellidos}` : ""}
          {filtros.anio ? ` en ${filtros.anio}` : ""}
        </h3>
        {resueltos.total === 0 ? (
          <p className="empty-note">
            No hay cargos pagados ni anulados
            {filtros.anio ? ` en ${filtros.anio}` : ""}.
          </p>
        ) : (
          <TablaCargos
            acciones={accionPagar}
            cargos={resueltos.filas}
            hoy={hoy}
            etiqueta="Cargos pagados y anulados"
            alumnos={alumnos.length > 1 && !alumnoFiltro ? nombreAlumno : undefined}
            rutaPedido={(id) => `/familia/tienda/pedidos/${id}`}
          />
        )}
        <CargarMas
          mostradas={resueltos.filas.length}
          total={resueltos.total}
          tope={resueltos.tope}
          que="cargos"
          href={
            resueltos.mas && ultimoCargo
              ? siguiente(
                  {
                    cargos: {
                      fecha: ultimoCargo.periodo_desde,
                      id: ultimoCargo.id,
                    },
                  },
                  `cargo-${ultimoCargo.id}`,
                )
              : null
          }
        />
      </section>
      <VolverAFila />
    </main>
  );
}

// Atajo para pagar un cargo abierto: abre el envío con ese cargo marcado.
function accionPagar(cargo: { id: string; importe_centavos: number; aplicado: number; anulado_en: string | null }) {
  if (cargo.anulado_en || cargo.importe_centavos - cargo.aplicado <= 0) return null;
  return (
    <span className="cargo-detalle">
      <a href={`/familia/pagos/enviar?cargo=${cargo.id}`}>Pagar este cargo</a>
    </span>
  );
}

function ResultadoDePago({ r }: { r: ResultadoPago }) {
  const difiere = r.lineas.some((l) => (l.pedido_centavos ?? 0) !== l.aprobado_centavos) || (r.credito_pedido_centavos ?? 0) !== (r.credito_aprobado_centavos ?? 0);
  const pedidas = r.lineas.filter((l) => l.pedido_centavos);
  if (r.estado === "vinculado") {
    return (
      <p className="admin-fact">
        Este comprobante corresponde a un pago que ya registró la administración
        {r.vinculado_a_recibo !== null ? ` (recibo ${numeroRecibo(r.vinculado_a_recibo)})` : ""}. No se cobró dos veces.
      </p>
    );
  }
  if (r.estado === "en_revision") {
    if (r.modo === "ayuda") return <p className="admin-fact">Pediste ayuda para repartirlo.</p>;
    if (r.modo === "anticipo") return <p className="admin-fact">Pediste dejarlo como saldo a favor.</p>;
    if (pedidas.length === 0) return null;
    return (
      <ul className="resultado-lineas" aria-label="Lo que pediste pagar">
        {pedidas.map((l, i) => (
          <li key={l.cargo_id ?? i}>
            {nombreLineaResultado(l)}: {formatUsd(l.pedido_centavos!)}
          </li>
        ))}
        {r.credito_pedido_centavos ? <li>Saldo a favor: {formatUsd(r.credito_pedido_centavos)}</li> : null}
      </ul>
    );
  }
  if (r.estado !== "validado") return null;
  return (
    <>
      {r.modo !== null && !difiere ? <p className="admin-fact">Se aplicó como lo pediste.</p> : null}
      {r.modo !== null && difiere ? (
        <ul className="resultado-lineas" aria-label="Lo que pediste y lo que se aprobó">
          {r.lineas.map((l, i) => (
            <li key={l.cargo_id ?? i}>
              {nombreLineaResultado(l)}: {l.pedido_centavos ? `pediste ${formatUsd(l.pedido_centavos)}, ` : ""}se aplicó {formatUsd(l.aprobado_centavos)}
            </li>
          ))}
          {r.credito_pedido_centavos || r.credito_aprobado_centavos ? (
            <li>
              Saldo a favor: {r.credito_pedido_centavos ? `pediste ${formatUsd(r.credito_pedido_centavos)}, ` : ""}quedó {formatUsd(r.credito_aprobado_centavos ?? 0)}
            </li>
          ) : null}
        </ul>
      ) : null}
      {r.explicaciones.map((e, i) => (
        <p key={i} className="document-observation" role="note">
          <strong>Mensaje de la administración:</strong> {e.texto}
        </p>
      ))}
    </>
  );
}

function ListaPagos({
  pagos,
  varias,
  etiqueta,
  resultados,
}: {
  pagos: Pago[];
  varias: boolean;
  etiqueta: string;
  resultados: Map<string, ResultadoPago>;
}) {
  return (
    <ul className="document-list" aria-label={etiqueta}>
      {pagos.map((p) => (
        <li key={p.id} id={`pago-${p.id}`} className="admin-card document-card">
          <div className="document-heading">
            <h3>
              {formatUsd(p.importe_centavos ?? p.importe_declarado_centavos)} · {formatearDia(p.fecha_pago)}
            </h3>
            <span className={`status-tag pago-${p.estado}`}>{textoEstadoPago[p.estado]}</span>
          </div>
          {varias ? <p className="admin-fact">{p.familia}</p> : null}
          {p.referencia ? <p className="admin-fact">Referencia: {p.referencia}</p> : null}
          {p.estado === "observado" ? (
            <p className="document-observation" role="note">
              <strong>Corrección pedida:</strong> {p.observacion}{" "}
              <a href={`/familia/pagos/enviar?familia=${p.familia_id}&corrige=${p.id}`}>Corregir este comprobante</a>
            </p>
          ) : null}
          {p.estado === "anulado" ? (
            <p className="document-observation" role="note">
              <strong>Validación anulada el {formatearFecha(p.anulado_en!)}:</strong> {p.motivo_anulacion}
              {/[.!?]$/.test(p.motivo_anulacion ?? "") ? "" : "."} Este pago ya no cubre cargos ni cuenta como saldo a favor. Si tienes
              dudas, consulta con la administración.
            </p>
          ) : null}
          {resultados.get(p.id) ? <ResultadoDePago r={resultados.get(p.id)!} /> : null}
          {p.estado === "validado" ? (
            <p className="admin-fact">
              Aplicado {formatUsd(p.aplicado)} · saldo a favor <strong>{formatUsd(disponiblePago(p, p.aplicado))}</strong>
              {p.importe_centavos !== p.importe_declarado_centavos ? ` · declarado ${formatUsd(p.importe_declarado_centavos)}` : ""}
            </p>
          ) : null}
          <p className="document-file">
            {p.nombre_original ? (
              <a href={`/comprobantes/${p.id}`} target="_blank" rel="noopener">
                {p.nombre_original}
              </a>
            ) : null}
            {p.recibo_numero !== null ? (
              <a href={`/recibos/${p.id}`} target="_blank" rel="noopener">
                Recibo {numeroRecibo(p.recibo_numero)}
              </a>
            ) : null}
          </p>
        </li>
      ))}
    </ul>
  );
}
