import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { conRetorno, leerRetorno } from "../../../../../../modules/academia/admin/listados";
import { esUuid } from "../../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../../modules/cuenta/sesion";
import { historialPagos, listarCobros, pedidosCuenta, resumenCuenta, type Pago } from "../../../../../../modules/finanzas/cobros/datos";
import { leerFiltrosCuenta, rutaCuentaFamilia, type FiltrosCuenta, type VistaCuenta } from "../../../../../../modules/finanzas/cobros/listado-cobros";
import { disponiblePago, numeroRecibo, textoEstadoPago, textoMedio } from "../../../../../../modules/finanzas/cobros/saldos";
import { TablaCobros } from "../../../../../../modules/finanzas/cobros/tabla-cobros";
import { formatearDia } from "../../../../../../modules/finanzas/planes/vigencia";
import { textoEstadoPedido } from "../../../../../../modules/tienda/textos";
import { formatUsd } from "../../../../../../shared/format-usd";
import { Paginacion, ResumenResultados } from "../../../../../../shared/listado";
import { esConsultaCanonica, TAMANO_PAGINA, totalPaginas } from "../../../../../../shared/listados";
import { VolverAFila } from "../../../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Cuenta familiar | Administración Leones FC" };

const vistas: { ver: VistaCuenta; texto: string }[] = [
  { ver: "pendientes", texto: "Por cobrar" },
  { ver: "revision", texto: "En revisión" },
  { ver: "pagos", texto: "Pagos y recibos" },
  { ver: "pagados", texto: "Pagados y anulados" },
  { ver: "pedidos", texto: "Pedidos" },
];

// Cuenta de una familia: lo que debe, lo que está en revisión y su saldo a
// favor, nunca un neto. Cada lista se carga por separado y por páginas; abrir
// un pago, un alumno o un pedido y volver conserva la lista y la página.
export default async function CuentaFamiliaPage({ params, searchParams }: PageProps<"/admin/familias/[id]/cuenta">) {
  const { id } = await params;
  if (!esUuid(id)) notFound();
  const familiaId = id.toLowerCase();
  const parametros = await searchParams;
  const { supabase } = await exigirAdministrador(`/admin/familias/${familiaId}/cuenta`);
  const retorno = leerRetorno(typeof parametros.volver === "string" ? parametros.volver : undefined);
  const { volver: _volver, ...resto } = parametros;
  void _volver;
  const filtros = leerFiltrosCuenta(familiaId, resto);
  const actual = rutaCuentaFamilia(filtros);
  // El regreso se conserva en la URL canónica: solo se reescriben los filtros.
  // Las pestañas y páginas de la cuenta conservan el regreso a la lista de origen.
  const volver = retorno && typeof parametros.volver === "string" ? parametros.volver : null;
  const conVolver = (ruta: string) => (volver ? `${ruta}${ruta.includes("?") ? "&" : "?"}${new URLSearchParams({ volver }).toString()}` : ruta);
  if (!esConsultaCanonica(resto, actual)) redirect(conVolver(actual));

  const [resumen, deuda] = await Promise.all([resumenCuenta(supabase, familiaId), listarCobros(supabase, { familia: familiaId }, 1, 1)]);
  if (!resumen) notFound();
  const ruta = (cambios: Partial<FiltrosCuenta>) => conVolver(rutaCuentaFamilia({ ...filtros, ...cambios }));

  return (
    <main className="shell admin-page cuenta-familia">
      <p className="back-link">
        {retorno ? <Link href={retorno.href}>{retorno.texto}</Link> : <Link href={`/admin/familias/${familiaId}`}>Volver a la familia</Link>}
      </p>
      <h1>Cuenta de {resumen.familia.nombre}</h1>

      <dl className="balance-summary cuenta-resumen" aria-label="Resumen de la cuenta">
        <div>
          <dt>Por cobrar</dt>
          <dd>{formatUsd(deuda.pendiente_centavos)}</dd>
          <dd className="cuenta-detalle">
            {deuda.total === 0 ? "Sin cargos pendientes." : `${deuda.total} ${deuda.total === 1 ? "cargo" : "cargos"}`}
            {deuda.vencido_centavos > 0 ? ` · ${formatUsd(deuda.vencido_centavos)} vencido` : ""}
          </dd>
        </div>
        <div>
          <dt>En revisión</dt>
          <dd>{formatUsd(resumen.en_revision_centavos)}</dd>
          <dd className="cuenta-detalle">
            {resumen.en_revision === 0 ? "Ningún comprobante por revisar." : `${resumen.en_revision} ${resumen.en_revision === 1 ? "comprobante declarado" : "comprobantes declarados"}; aún no baja la deuda.`}
          </dd>
        </div>
        <div>
          <dt>Saldo a favor</dt>
          <dd>{formatUsd(resumen.credito_centavos)}</dd>
          <dd className="cuenta-detalle">Dinero ya validado que no se aplicó a ningún cargo.</dd>
        </div>
      </dl>

      <p className="cuenta-acciones">
        <Link className="primary-action admin-button" href={`/admin/pagos/cobrar?familia=${familiaId}`}>
          Registrar un pago
        </Link>
        {resumen.credito_centavos > 0 && deuda.total > 0 ? (
          <Link className="secondary-action admin-button" href={`/admin/pagos/cobrar?familia=${familiaId}#credito-titulo`}>
            Aplicar el saldo a favor
          </Link>
        ) : null}
        <Link className="list-reset" href={`/admin/familias/${familiaId}`}>
          Datos y representantes
        </Link>
      </p>

      {resumen.alumnos.length > 0 ? (
        <p className="admin-fact cuenta-alumnos">
          Alumnos:{" "}
          {resumen.alumnos.map((a, i) => (
            <span key={a.id}>
              {i > 0 ? ", " : ""}
              <Link href={`/admin/alumnos/${a.id}`}>{a.nombre}</Link>
              {a.compartido ? " (compartido con otra familia)" : ""}
            </span>
          ))}
        </p>
      ) : (
        <p className="admin-fact">Sin alumnos vinculados.</p>
      )}

      <nav className="admin-tabs" aria-label="Listas de la cuenta">
        {vistas.map((v) => (
          <Link key={v.ver} href={ruta({ ver: v.ver, pagina: 1 })} aria-current={v.ver === filtros.ver ? "page" : undefined}>
            {v.texto}
            {v.ver === "revision" && resumen.en_revision + resumen.observados > 0 ? ` (${resumen.en_revision + resumen.observados})` : ""}
          </Link>
        ))}
      </nav>

      <ListaCuenta filtros={filtros} actual={actual} ruta={ruta} supabase={supabase} />
      <VolverAFila />
    </main>
  );
}

type Supabase = Awaited<ReturnType<typeof exigirAdministrador>>["supabase"];

async function ListaCuenta({ filtros, actual, ruta, supabase }: { filtros: FiltrosCuenta; actual: string; ruta: (c: Partial<FiltrosCuenta>) => string; supabase: Supabase }) {
  const paginacion = (total: number, etiqueta: string) => <Paginacion pagina={filtros.pagina} total={total} enlace={(p) => ruta({ pagina: p })} etiqueta={etiqueta} />;
  const fueraDeRango = (filas: number, total: number) => {
    if (filas === 0 && total > 0) redirect(ruta({ pagina: totalPaginas(total) }));
  };

  if (filtros.ver === "pendientes" || filtros.ver === "pagados") {
    const saldados = filtros.ver === "pagados";
    const cobros = await listarCobros(supabase, { familia: filtros.familia, saldados }, filtros.pagina, TAMANO_PAGINA);
    fueraDeRango(cobros.filas.length, cobros.total);
    return (
      <section aria-label={saldados ? "Cargos pagados y anulados" : "Cargos por cobrar"}>
        <ResumenResultados total={cobros.total} pagina={filtros.pagina} unidad={["cargo", "cargos"]} />
        {cobros.filas.length === 0 ? (
          <p className="empty-note">{saldados ? "Todavía no hay cargos pagados ni anulados." : "Esta familia no tiene cargos pendientes."}</p>
        ) : (
          <TablaCobros filas={cobros.filas} etiqueta={saldados ? "Cargos pagados y anulados" : "Cargos por cobrar"} regreso={actual} familiaActual={filtros.familia} />
        )}
        {paginacion(cobros.total, "Páginas de cargos")}
      </section>
    );
  }

  if (filtros.ver === "revision") {
    const [revision, observados] = await Promise.all([
      historialPagos(supabase, { estado: "en_revision", q: "", familia: filtros.familia, medio: null, desde: null, hasta: null }, filtros.pagina, TAMANO_PAGINA),
      historialPagos(supabase, { estado: "observado", q: "", familia: filtros.familia, medio: null, desde: null, hasta: null }, 1, TAMANO_PAGINA),
    ]);
    fueraDeRango(revision.filas.length, revision.total);
    return (
      <>
        <section aria-labelledby="cuenta-revision">
          <h2 id="cuenta-revision" className="section-title">
            Por revisar
          </h2>
          <ResumenResultados total={revision.total} pagina={filtros.pagina} unidad={["comprobante", "comprobantes"]} />
          {revision.filas.length === 0 ? <p className="empty-note">Ningún comprobante espera revisión.</p> : <ListaPagos pagos={revision.filas} actual={actual} etiqueta="Comprobantes por revisar" />}
          {paginacion(revision.total, "Páginas de comprobantes")}
        </section>
        <section aria-labelledby="cuenta-observados">
          <h2 id="cuenta-observados" className="section-title">
            Corrección pedida
          </h2>
          {observados.filas.length === 0 ? (
            <p className="empty-note">No hay comprobantes devueltos a la familia para corregir.</p>
          ) : (
            <ListaPagos pagos={observados.filas} actual={actual} etiqueta="Comprobantes con corrección pedida" />
          )}
          {observados.total > observados.filas.length ? (
            <p className="admin-fact">
              <Link href={`/admin/pagos?estado=observado&familia=${filtros.familia}`}>Ver los {observados.total} en Pagos</Link>
            </p>
          ) : null}
        </section>
      </>
    );
  }

  if (filtros.ver === "pagos") {
    const pagos = await historialPagos(supabase, { estado: "validado", q: "", familia: filtros.familia, medio: null, desde: null, hasta: null }, filtros.pagina, TAMANO_PAGINA);
    fueraDeRango(pagos.filas.length, pagos.total);
    return (
      <section aria-label="Pagos validados">
        <ResumenResultados total={pagos.total} pagina={filtros.pagina} unidad={["pago", "pagos"]} />
        {pagos.total > 0 ? (
          <p className="admin-fact historial-total">
            Validado: <strong>{formatUsd(pagos.importe)}</strong>
          </p>
        ) : null}
        {pagos.filas.length === 0 ? <p className="empty-note">Todavía no hay pagos validados.</p> : <ListaPagos pagos={pagos.filas} actual={actual} etiqueta="Pagos validados" />}
        {paginacion(pagos.total, "Páginas de pagos")}
        <p className="admin-fact">
          Anulados y vinculados: <Link href={`/admin/pagos?estado=anulado&familia=${filtros.familia}`}>Anulados</Link> ·{" "}
          <Link href={`/admin/pagos?estado=vinculado&familia=${filtros.familia}`}>Vinculados</Link>
        </p>
      </section>
    );
  }

  const pedidos = await pedidosCuenta(supabase, filtros.familia, filtros.pagina, TAMANO_PAGINA);
  fueraDeRango(pedidos.filas.length, pedidos.total);
  return (
    <section aria-label="Pedidos de la tienda">
      <ResumenResultados total={pedidos.total} pagina={filtros.pagina} unidad={["pedido", "pedidos"]} />
      {pedidos.filas.length === 0 ? (
        <p className="empty-note">Esta familia no tiene pedidos.</p>
      ) : (
        <ul className="document-list" aria-label="Pedidos">
          {pedidos.filas.map((p) => (
            <li key={p.id} id={`pedido-${p.id}`} className="admin-card document-card">
              <div className="document-heading">
                <h2>
                  <Link href={`/admin/tienda/pedidos/${p.id}`}>
                    Pedido P-{String(p.numero).padStart(6, "0")} · {formatUsd(p.total_centavos)}
                  </Link>
                </h2>
                <span className="estado-tag">{textoEstadoPedido[p.estado] ?? p.estado}</span>
              </div>
              <p className="document-file">
                <span>
                  Confirmado {formatearFecha(p.confirmado_en)}
                  {p.estado === "confirmado" && p.reserva === "reservada" ? ` · reservado hasta ${formatearFecha(p.reserva_vence_en)}` : ""}
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {paginacion(pedidos.total, "Páginas de pedidos")}
    </section>
  );
}

function ListaPagos({ pagos, actual, etiqueta }: { pagos: Pago[]; actual: string; etiqueta: string }) {
  return (
    <ul className="document-list" aria-label={etiqueta}>
      {pagos.map((p) => (
        <li key={p.id} id={`pago-${p.id}`} className="admin-card document-card">
          <div className="document-heading">
            <h3>
              <Link href={conRetorno(`/admin/pagos/${p.id}`, actual, `pago-${p.id}`)}>
                {formatUsd(p.importe_centavos ?? p.importe_declarado_centavos)} · {formatearDia(p.fecha_pago)}
              </Link>
            </h3>
            <span className="estado-tag">{textoEstadoPago[p.estado]}</span>
          </div>
          <p className="document-file">
            <span>
              {textoMedio[p.medio]}
              {p.referencia ? ` · ${p.referencia}` : ""}
            </span>
            {p.estado === "validado" && p.recibo_numero !== null ? (
              <span>
                <Link href={`/recibos/${p.id}`}>Recibo {numeroRecibo(p.recibo_numero)}</Link> · aplicado {formatUsd(p.aplicado)} · a favor {formatUsd(disponiblePago(p, p.aplicado))}
              </span>
            ) : null}
            {p.estado === "observado" && p.observacion ? <span>Corrección pedida: {p.observacion}</span> : null}
          </p>
        </li>
      ))}
    </ul>
  );
}
