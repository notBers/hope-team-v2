import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listarAlumnosVinculados } from "../../../modules/academia/alumnos";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import {
  cuentasPorArea,
  destinosFamilia,
  historialCargos,
  historialPagosCuenta,
  listarFamiliasPropias,
  pagosSinResolver,
  resultadosPagos,
  type CuentaDeArea,
  type Pago,
  type ResultadoPago,
  type ResumenArea,
} from "../../../modules/finanzas/cobros/datos";
import { conceptoDestino, nombreLineaResultado } from "../../../modules/finanzas/cobros/reparto";
import { disponiblePago, numeroRecibo, textoEstadoPago, textoOrigenCargo } from "../../../modules/finanzas/cobros/saldos";
import { TablaCargos } from "../../../modules/finanzas/cobros/tabla-cargos";
import { leerFiltrosCuenta, rutaCuenta, type FiltrosCuenta } from "../../../modules/finanzas/historial";
import { formatearDia, hoyEnMexicoIso } from "../../../modules/finanzas/planes/vigencia";
import { CargarMas } from "../../../shared/cargar-mas";
import { formatMxn } from "../../../shared/format-mxn";
import { esConsultaCanonica } from "../../../shared/listados";
import { VolverAFila } from "../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Cuenta" };

// El dinero se lee siempre por área: el equipo y la tienda con taller son dos
// cuentas que no se suman ni se compensan entre sí.
export default async function CuentaPage({ searchParams }: PageProps<"/portal/pagos">) {
  const { supabase } = await exigirSesionFamiliar("/portal/pagos");
  const parametros = await searchParams;
  const filtros = leerFiltrosCuenta(parametros);
  const canonica = rutaCuenta(filtros);
  if (!esConsultaCanonica(parametros, canonica)) redirect(canonica);

  const [alumnos, familias, pendientes, historial, resueltos] = await Promise.all([
    listarAlumnosVinculados(supabase),
    listarFamiliasPropias(supabase),
    pagosSinResolver(supabase),
    historialPagosCuenta(supabase, { anio: filtros.anio, hasta: filtros.pagos, area: filtros.area }),
    historialCargos(supabase, { alumno: filtros.alumno, abiertos: false, anio: filtros.anio, hasta: filtros.cargos, area: filtros.area }),
  ]);
  const cuentas = await Promise.all(
    familias.map(async (familia) => {
      const [resumen, destinos] = await Promise.all([cuentasPorArea(supabase, familia.id), destinosFamilia(supabase, familia.id)]);
      return { familia, resumen, destinos };
    }),
  );
  // Lo pedido frente a lo aprobado, con la explicación de la administración.
  const resultados = await resultadosPagos(
    supabase,
    [...pendientes, ...historial.filas].filter((p) => p.origen === "familia").map((p) => p.id),
  );

  const areas = cuentas[0]?.resumen ?? [];
  const nombreArea = new Map(areas.map((a) => [a.area_id, `${a.nombre} · ${a.responsable}`]));
  if (filtros.area && !nombreArea.has(filtros.area)) redirect(rutaCuenta({ ...filtros, area: null, pagos: null, cargos: null }));
  const alumnoFiltro = alumnos.find((a) => a.id === filtros.alumno);
  if (filtros.alumno && !alumnoFiltro) redirect(rutaCuenta({ ...filtros, alumno: null, cargos: null }));

  const porAtender = pendientes.filter((p) => !filtros.area || p.area_id === filtros.area);
  const anios = [...new Set([...historial.anios, ...resueltos.anios])].sort((a, b) => b - a);
  const nombreAlumno = new Map(alumnos.map((a) => [a.id, `${a.nombres} ${a.apellidos}`]));
  const variosAlumnos = alumnos.length > 1;
  const variasCuentas = familias.length > 1;
  const siguiente = (cambio: Partial<FiltrosCuenta>, ancla: string) => `${rutaCuenta({ ...filtros, ...cambio })}#${ancla}`;
  const ultimoPago = historial.filas.at(-1);
  const ultimoCargo = resueltos.filas.at(-1);
  const hoy = hoyEnMexicoIso();

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <h1>Cuenta</h1>
      </div>
      <p className="admin-lead">
        El equipo y la tienda con taller cobran por separado. Cada una tiene sus propios datos de pago, y el dinero de una no cubre
        cargos de la otra.
      </p>

      {familias.length === 0 ? (
        <p className="empty-note">Todavía no hay una cuenta ligada a tu usuario. Si es un error, avisa a la administración.</p>
      ) : (
        cuentas.map(({ familia, resumen, destinos }) => (
          <section key={familia.id} className="fin-estado" aria-label={variasCuentas ? `Cuentas de ${familia.nombre}` : "Tus cuentas"}>
            {variasCuentas ? <h2 className="section-title">{familia.nombre}</h2> : null}
            <div className="cuentas fin-cuentas">
              {resumen.map((r) => (
                <CuentaArea
                  key={r.area_id}
                  familiaId={familia.id}
                  resumen={r}
                  detalle={destinos.find((d) => d.area.id === r.area_id)}
                  variosAlumnos={variosAlumnos}
                  hoy={hoy}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {porAtender.length > 0 ? (
        <section className="admin-block" aria-labelledby="revision-titulo">
          <h2 id="revision-titulo" className="section-title">
            Comprobantes en revisión
          </h2>
          <ListaPagos pagos={porAtender} areas={nombreArea} varias={variasCuentas} etiqueta="Comprobantes en revisión" resultados={resultados} />
        </section>
      ) : null}

      <section className="admin-block" aria-labelledby="historial-titulo">
        <h2 id="historial-titulo" className="section-title">
          Historial
        </h2>
        <form className="historial-filtros" method="get" action="/portal/pagos" aria-label="Filtrar el historial">
          {areas.length > 0 ? (
            <div className="field">
              <label htmlFor="historial-area">Cuenta</label>
              <select id="historial-area" name="area" defaultValue={filtros.area ?? ""}>
                <option value="">Las dos, cada pago con su cuenta</option>
                {areas.map((a) => (
                  <option key={a.area_id} value={a.area_id}>
                    {nombreArea.get(a.area_id)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {variosAlumnos ? (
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
          Pagos y recibos{filtros.anio ? ` de ${filtros.anio}` : ""}
        </h3>
        {historial.total === 0 ? (
          <p className="empty-note">
            {filtros.anio || filtros.area ? "No hay pagos con ese filtro." : "Cuando se confirme tu primer pago, aquí estará su recibo."}
          </p>
        ) : (
          <>
            {filtros.area ? (
              <p className="historial-total">
                Pagado a {nombreArea.get(filtros.area)}
                {filtros.anio ? ` en ${filtros.anio}` : ""}: <strong>{formatMxn(historial.importe_validado_centavos)}</strong>
              </p>
            ) : null}
            <ListaPagos pagos={historial.filas} areas={nombreArea} varias={variasCuentas} etiqueta="Pagos y recibos" resultados={resultados} />
          </>
        )}
        <CargarMas
          mostradas={historial.filas.length}
          total={historial.total}
          tope={historial.tope}
          que="pagos"
          href={
            historial.mas && ultimoPago
              ? siguiente({ pagos: { fecha: ultimoPago.fecha_pago, id: ultimoPago.id } }, `pago-${ultimoPago.id}`)
              : null
          }
        />

        <h3 id="cargos-historial-titulo" className="historial-subtitulo">
          Cargos pagados y anulados
          {alumnoFiltro ? ` de ${alumnoFiltro.nombres} ${alumnoFiltro.apellidos}` : ""}
          {filtros.anio ? ` en ${filtros.anio}` : ""}
        </h3>
        {resueltos.total === 0 ? (
          <p className="empty-note">No hay cargos pagados ni anulados{filtros.anio || filtros.area ? " con ese filtro" : ""}.</p>
        ) : (
          <TablaCargos
            cargos={resueltos.filas}
            hoy={hoy}
            etiqueta="Cargos pagados y anulados"
            alumnos={variosAlumnos && !alumnoFiltro ? nombreAlumno : undefined}
            acciones={filtros.area ? undefined : (c) => <span className="cargo-detalle">Cuenta: {nombreArea.get(c.area_id)}</span>}
            rutaPedido={(id) => `/portal/tienda/pedidos/${id}`}
            rutaVoucher={(id) => `/portal/taller/${id}`}
          />
        )}
        <CargarMas
          mostradas={resueltos.filas.length}
          total={resueltos.total}
          tope={resueltos.tope}
          que="cargos"
          href={
            resueltos.mas && ultimoCargo
              ? siguiente({ cargos: { fecha: ultimoCargo.periodo_desde, id: ultimoCargo.id } }, `cargo-${ultimoCargo.id}`)
              : null
          }
        />
      </section>
      <VolverAFila />
    </main>
  );
}

function CuentaArea({
  familiaId,
  resumen,
  detalle,
  variosAlumnos,
  hoy,
}: {
  familiaId: string;
  resumen: ResumenArea;
  detalle: CuentaDeArea | undefined;
  variosAlumnos: boolean;
  hoy: string;
}) {
  const id = `cuenta-${familiaId}-${resumen.area_id}`;
  const cargos = detalle?.cargos ?? [];
  const pagar = `/portal/pagos/enviar?familia=${familiaId}&area=${resumen.area_id}`;
  return (
    <article data-area={resumen.clave} aria-labelledby={id}>
      <h2 id={id}>
        {resumen.nombre} · {resumen.responsable}
      </h2>
      <p className="cuentas-nota">Debes</p>
      <p className="cuentas-monto cifra">{formatMxn(resumen.pendiente_centavos)}</p>
      <dl className="fin-cifras">
        <div data-tono={resumen.vencido_centavos > 0 ? "peligro" : undefined}>
          <dt>Vencido</dt>
          <dd className="cifra">{formatMxn(resumen.vencido_centavos)}</dd>
        </div>
        <div>
          <dt>A favor</dt>
          <dd className="cifra">{formatMxn(resumen.a_favor_centavos)}</dd>
        </div>
        <div>
          <dt>En revisión</dt>
          <dd className="cifra">{formatMxn(resumen.en_revision_centavos)}</dd>
        </div>
      </dl>
      {cargos.length === 0 ? (
        <p className="empty-note">Al corriente: no hay cargos por pagar en esta cuenta.</p>
      ) : (
        <ul className="renglones" aria-label={`Cargos por pagar a ${resumen.responsable}`}>
          {cargos.map((c) => (
            <li key={c.cargo_id}>
              <div>
                <span>
                  {conceptoDestino(c)}
                  <small>
                    {variosAlumnos && c.alumno ? `${c.alumno} · ` : ""}
                    {c.origen === "academia" ? "" : `${textoOrigenCargo[c.origen]} · `}
                    {c.vence_el < hoy ? "Venció" : "Vence"} el {formatearDia(c.vence_el)}
                  </small>
                  {(c.en_revision_propio_centavos ?? 0) > 0 ? <small>En revisión: {formatMxn(c.en_revision_propio_centavos!)}</small> : null}
                  {c.pedido_id ? (
                    <small>
                      <Link className="enlace" href={`/portal/tienda/pedidos/${c.pedido_id}`}>
                        Ver el pedido
                      </Link>
                    </small>
                  ) : null}
                  {c.voucher_id ? (
                    <small>
                      <Link className="enlace" href={`/portal/taller/${c.voucher_id}`}>
                        Ver el voucher
                      </Link>
                    </small>
                  ) : null}
                </span>
                <span className="cifra">{formatMxn(c.pendiente_centavos)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="cuentas-acciones">
        {resumen.pendiente_centavos > 0 ? (
          <Link className="primary-action" href={pagar}>
            Pagar
          </Link>
        ) : (
          <Link className="enlace" href={pagar}>
            Adelantar un pago
          </Link>
        )}
      </div>
    </article>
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
            {nombreLineaResultado(l)}: {formatMxn(l.pedido_centavos!)}
          </li>
        ))}
        {r.credito_pedido_centavos ? <li>Saldo a favor: {formatMxn(r.credito_pedido_centavos)}</li> : null}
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
              {nombreLineaResultado(l)}: {l.pedido_centavos ? `pediste ${formatMxn(l.pedido_centavos)}, ` : ""}se aplicó {formatMxn(l.aprobado_centavos)}
            </li>
          ))}
          {r.credito_pedido_centavos || r.credito_aprobado_centavos ? (
            <li>
              Saldo a favor: {r.credito_pedido_centavos ? `pediste ${formatMxn(r.credito_pedido_centavos)}, ` : ""}quedó {formatMxn(r.credito_aprobado_centavos ?? 0)}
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
  areas,
  varias,
  etiqueta,
  resultados,
}: {
  pagos: Pago[];
  areas: Map<string, string>;
  varias: boolean;
  etiqueta: string;
  resultados: Map<string, ResultadoPago>;
}) {
  return (
    <ul className="document-list" aria-label={etiqueta}>
      {pagos.map((p) => (
        <li key={p.id} id={`pago-${p.id}`} className="document-card">
          <div className="document-heading">
            <h3 className="cifra">
              {formatMxn(p.importe_centavos ?? p.importe_declarado_centavos)} · {formatearDia(p.fecha_pago)}
            </h3>
            <span className={`status-tag pago-${p.estado}`}>{textoEstadoPago[p.estado]}</span>
          </div>
          <p className="admin-fact">
            {p.medio === "nota_credito" ? "Nota de crédito (no es dinero recibido) · " : ""}
            {areas.get(p.area_id)}
            {varias ? ` · ${p.familia}` : ""}
            {p.referencia ? ` · Referencia: ${p.referencia}` : ""}
          </p>
          {p.estado === "observado" ? (
            <p className="document-observation" role="note">
              <strong>Corrección pedida:</strong> {p.observacion}{" "}
              <Link className="enlace" href={`/portal/pagos/enviar?familia=${p.familia_id}&corrige=${p.id}`}>
                Corregir este comprobante
              </Link>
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
              Aplicado {formatMxn(p.aplicado)}
              {p.devuelto > 0 ? ` · devuelto ${formatMxn(p.devuelto)}` : ""} · a favor <strong>{formatMxn(disponiblePago(p, p.aplicado))}</strong>
              {p.importe_centavos !== p.importe_declarado_centavos ? ` · declarado ${formatMxn(p.importe_declarado_centavos)}` : ""}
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
