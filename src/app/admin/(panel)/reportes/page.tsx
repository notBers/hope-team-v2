import type { Metadata } from "next";
import Link from "next/link";
import { exigirArea } from "../../../../modules/areas/areas";
import { EtiquetaArea } from "../../../../modules/areas/selector-area";
import { areasDelReporte, obtenerReporte, textoTipoCuenta, totalesConsolidados, type ReporteFinanciero } from "../../../../modules/finanzas/caja/datos";
import { leerCorte } from "../../../../modules/finanzas/caja/validacion";
import { numeroRecibo, textoMedio } from "../../../../modules/finanzas/cobros/saldos";
import { formatearDia, hoyEnMexicoIso } from "../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../shared/format-mxn";
import { notFound } from "next/navigation";

// La vista del reporte limita las listas largas; el Excel conserva todo al corte.
const maximoVista = 20;

export const metadata: Metadata = { title: "Reportes" };

export default async function ReportesPage({ searchParams }: PageProps<"/admin/reportes">) {
  const { supabase, area, areas } = await exigirArea("/admin/reportes");
  const parametros = await searchParams;
  const hoy = hoyEnMexicoIso();
  const leido = leerCorte(parametros.corte, hoy);
  const corte = "datos" in leido ? leido.datos : hoy;
  const pedida = typeof parametros.area === "string" ? parametros.area : undefined;
  const elegidas = areasDelReporte(areas, area, pedida);
  if (!elegidas) notFound();
  const consolidado = elegidas.length > 1;
  const [reportes, total] = await Promise.all([
    Promise.all(elegidas.map((a) => obtenerReporte(supabase, corte, a.id))),
    consolidado ? totalesConsolidados(supabase, corte) : Promise.resolve(null),
  ]);
  const seleccion = consolidado ? "consolidado" : elegidas[0].id;

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <div className="fin-titulo">
          <h1>Reportes</h1>
          {elegidas.map((a) => (
            <EtiquetaArea key={a.id} area={a} />
          ))}
        </div>
      </div>
      <form className="admin-filters" method="get" aria-label="Qué reporte ver">
        {areas.length > 1 ? (
          <div className="field">
            <label htmlFor="area">Área</label>
            <select key={seleccion} id="area" name="area" defaultValue={seleccion}>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
              <option value="consolidado">Consolidado</option>
            </select>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="corte">Fecha de corte</label>
          <input id="corte" name="corte" type="date" max={hoy} defaultValue={corte} required />
        </div>
        <button type="submit" className="secondary-action admin-button">
          Ver reporte
        </button>
        <a className="primary-action admin-button" href={`/admin/reportes/excel?${new URLSearchParams({ corte, area: seleccion })}`} download aria-describedby="corte-ayuda">
          Descargar Excel
        </a>
      </form>
      <p id="corte-ayuda" className="field-help">
        Si después registras algo con fecha anterior al corte, este reporte y el Excel cambiarán.
      </p>
      {"error" in leido ? (
        <p className="form-alert" role="alert">
          {leido.error} Se muestra el reporte de hoy.
        </p>
      ) : null}

      {reportes.map((r, i) => (
        <ReporteArea key={elegidas[i].id} r={r} area={elegidas[i]} corte={corte} />
      ))}

      {total ? (
        <section className="admin-block" aria-labelledby="reporte-total">
          <h2 id="reporte-total">Total por área</h2>
          <table className="admin-table" aria-label="Total consolidado">
            <thead>
              <tr>
                <th scope="col">Concepto</th>
                {elegidas.map((a) => (
                  <th key={a.id} scope="col" className="importe">
                    {a.nombre}
                  </th>
                ))}
                <th scope="col" className="importe">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Saldo en cajas y bancos", "saldo_cuentas"],
                  ["Pagos validados", "pagos_validados"],
                  ["Pendiente de cobro", "cargos_pendiente"],
                  ["Saldo a favor", "saldo_a_favor"],
                  ["Devoluciones", "devoluciones"],
                  ["Notas de crédito", "notas_credito"],
                ] as const
              ).map(([texto, clave]) => (
                <tr key={clave}>
                  <th scope="row">{texto}</th>
                  {reportes.map((r, i) => (
                    <td key={elegidas[i].id} data-etiqueta={elegidas[i].nombre} className="importe">
                      {formatMxn(r.totales[clave])}
                    </td>
                  ))}
                  <td data-etiqueta="Total" className="importe">
                    <strong>{formatMxn(total[clave])}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </main>
  );
}

function ReporteArea({ r, area, corte }: { r: ReporteFinanciero; area: { id: string; clave: string; nombre: string }; corte: string }) {
  const t = r.totales;
  const cuadra =
    t.pagos_descuadrados === 0 &&
    t.pagos_validados === t.pagos_en_caja + t.pagos_sin_registrar + t.notas_credito &&
    t.saldo_a_favor === t.pagos_validados - t.pagos_aplicado - t.devoluciones;
  const id = area.id;

  return (
    <section className="fin-reporte-area" data-area={area.clave} aria-label={area.nombre}>
      <h2 className="fin-reporte-titulo">
        <EtiquetaArea area={area} />
      </h2>
      <section className="admin-block" aria-labelledby={`cuentas-${id}`}>
        <h3 id={`cuentas-${id}`}>Cajas y bancos al {formatearDia(corte)}</h3>
        {r.cuentas.length === 0 ? (
          <p className="empty-note">
            Sin cuentas en esta área. <Link href="/admin/caja-bancos">Crea una en Caja y bancos</Link>
          </p>
        ) : (
          <table className="admin-table" aria-label={`Saldo por cuenta de ${area.nombre}`}>
            <thead>
              <tr>
                <th scope="col">Cuenta</th>
                <th scope="col" className="importe">
                  Ingresos por pagos
                </th>
                <th scope="col" className="importe">
                  Otros ingresos
                </th>
                <th scope="col" className="importe">
                  Gastos y devoluciones
                </th>
                <th scope="col" className="importe">
                  Saldo
                </th>
              </tr>
            </thead>
            <tbody>
              {r.cuentas.map((c) => (
                <tr key={c.id}>
                  <th scope="row">
                    {c.nombre} · {textoTipoCuenta[c.tipo]}
                    {c.archivada ? " (archivada)" : ""}
                  </th>
                  <td data-etiqueta="Ingresos por pagos" className="importe">
                    {formatMxn(c.ingresos_pagos)}
                  </td>
                  <td data-etiqueta="Otros ingresos" className="importe">
                    {formatMxn(c.otros_ingresos)}
                  </td>
                  <td data-etiqueta="Gastos y devoluciones" className="importe">
                    {formatMxn(c.gastos)}
                  </td>
                  <td data-etiqueta="Saldo" className="importe">
                    {formatMxn(c.saldo)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td data-etiqueta="Ingresos por pagos" className="importe">
                  {formatMxn(t.ingresos_pagos)}
                </td>
                <td data-etiqueta="Otros ingresos" className="importe">
                  {formatMxn(t.otros_ingresos)}
                </td>
                <td data-etiqueta="Gastos y devoluciones" className="importe">
                  {formatMxn(t.gastos)}
                </td>
                <td data-etiqueta="Saldo" className="importe">
                  {formatMxn(t.saldo_cuentas)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      <div className="admin-sections reporte-bloques">
        <section className="admin-card" aria-labelledby={`cotejo-${id}`}>
          <h3 id={`cotejo-${id}`}>Cotejo de pagos validados</h3>
          <ul className="admin-history" aria-label={`Cotejo de pagos de ${area.nombre}`}>
            <li>
              <strong>Pagos validados ({t.pagos_validados_cantidad})</strong>
              <span>{formatMxn(t.pagos_validados)}</span>
            </li>
            <li>
              <strong>En caja o banco ({t.pagos_en_caja_cantidad})</strong>
              <span>{formatMxn(t.pagos_en_caja)}</span>
            </li>
            <li>
              <strong>Sin registrar ({t.pagos_sin_registrar_cantidad})</strong>
              <span>{formatMxn(t.pagos_sin_registrar)}</span>
            </li>
            <li>
              <strong>Notas de crédito, sin dinero ({r.notas_credito.length})</strong>
              <span>{formatMxn(t.notas_credito)}</span>
            </li>
            <li>
              <strong>Devoluciones ({r.devoluciones.length})</strong>
              <span>{formatMxn(t.devoluciones)}</span>
            </li>
            {t.pagos_anulados_cantidad > 0 ? (
              <li>
                <strong>Anulados, no suman ({t.pagos_anulados_cantidad})</strong>
                <span>{formatMxn(t.pagos_anulados)}</span>
              </li>
            ) : null}
          </ul>
          <p className={cuadra ? "form-ok" : "form-alert"} role="status">
            {cuadra ? "Cuadra: validados = en caja + sin registrar + notas de crédito." : "No cuadra. Avisa al responsable técnico."}
          </p>
          {r.pagos_sin_registrar.length > 0 ? (
            <ul className="admin-history caja-pendientes" aria-label="Pagos sin registrar en caja o banco">
              {r.pagos_sin_registrar
                .slice(-maximoVista)
                .reverse()
                .map((p) => (
                  <li key={p.id}>
                    <Link href={`/admin/pagos/${p.id}`}>
                      {p.familia} · {formatMxn(p.importe_centavos)}
                    </Link>
                    <span className="acuerdo-detalle">
                      {textoMedio[p.medio]} del {formatearDia(p.fecha_pago)} · {numeroRecibo(p.recibo_numero)}
                    </span>
                  </li>
                ))}
            </ul>
          ) : null}
          {r.pagos_sin_registrar.length > maximoVista ? (
            <p className="admin-fact">
              Se muestran {maximoVista} de {r.pagos_sin_registrar.length}. La lista completa está en el Excel.
            </p>
          ) : null}
        </section>

        <section className="admin-card" aria-labelledby={`cobros-${id}`}>
          <h3 id={`cobros-${id}`}>Cargos y saldos</h3>
          <ul className="admin-history" aria-label={`Cargos y saldos de ${area.nombre}`}>
            <li>
              <strong>Cargos con período iniciado ({r.cargos.length})</strong>
              <span>{formatMxn(t.cargos)}</span>
            </li>
            <li>
              <strong>Aplicado a cargos</strong>
              <span>{formatMxn(t.cargos_aplicado)}</span>
            </li>
            <li>
              <strong>Pendiente de cobro</strong>
              <span>{formatMxn(t.cargos_pendiente)}</span>
            </li>
            <li>
              <strong>Saldo a favor de las cuentas</strong>
              <span>{formatMxn(t.saldo_a_favor)}</span>
            </li>
          </ul>
          <p className="admin-fact">Un cargo cuenta desde que empieza su período, y un pago, desde la fecha en que se hizo.</p>
        </section>
      </div>
    </section>
  );
}
