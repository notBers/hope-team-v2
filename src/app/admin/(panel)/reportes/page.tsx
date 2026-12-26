import type { Metadata } from "next";
import Link from "next/link";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { obtenerReporte, textoTipoCuenta } from "../../../../modules/finanzas/caja/datos";
import { leerCorte } from "../../../../modules/finanzas/caja/validacion";
import { numeroRecibo, textoMedio } from "../../../../modules/finanzas/cobros/saldos";
import { formatearDia, hoyEnQuito } from "../../../../modules/finanzas/planes/vigencia";
import { formatUsd } from "../../../../shared/format-usd";

// La vista del reporte limita las listas largas; el Excel conserva todo al corte.
const maximoVista = 20;

export const metadata: Metadata = { title: "Reportes | Administración Leones FC" };

export default async function ReportesPage({ searchParams }: PageProps<"/admin/reportes">) {
  const { supabase } = await exigirAdministrador("/admin/reportes");
  const hoy = hoyEnQuito();
  const leido = leerCorte((await searchParams).corte, hoy);
  const corte = "datos" in leido ? leido.datos : hoy;
  const r = await obtenerReporte(supabase, corte);
  const t = r.totales;
  const cuadra = t.pagos_descuadrados === 0 && t.pagos_validados === t.pagos_en_caja + t.pagos_sin_registrar;

  return (
    <main className="shell admin-page">
      <h1>Reportes</h1>
      <p className="admin-lead">
        Elige una fecha de corte para ver el saldo de cada cuenta, lo que deben las familias y si los pagos cuadran con caja y banco.
      </p>
      <form className="admin-filters" method="get" aria-label="Fecha de corte">
        <div className="field">
          <label htmlFor="corte">Fecha de corte</label>
          <input id="corte" name="corte" type="date" max={hoy} defaultValue={corte} required />
        </div>
        <button type="submit" className="secondary-action admin-button">
          Ver reporte
        </button>
        <a className="primary-action admin-button" href={`/admin/reportes/excel?corte=${corte}`} download aria-describedby="corte-ayuda">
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

      <section className="admin-block" aria-labelledby="reporte-cuentas">
        <h2 id="reporte-cuentas">Cuentas al {formatearDia(corte)}</h2>
        <table className="admin-table" aria-label="Saldo por cuenta">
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
                Gastos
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
                  {formatUsd(c.ingresos_pagos)}
                </td>
                <td data-etiqueta="Otros ingresos" className="importe">
                  {formatUsd(c.otros_ingresos)}
                </td>
                <td data-etiqueta="Gastos" className="importe">
                  {formatUsd(c.gastos)}
                </td>
                <td data-etiqueta="Saldo" className="importe">
                  {formatUsd(c.saldo)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td data-etiqueta="Ingresos por pagos" className="importe">
                {formatUsd(t.ingresos_pagos)}
              </td>
              <td data-etiqueta="Otros ingresos" className="importe">
                {formatUsd(t.otros_ingresos)}
              </td>
              <td data-etiqueta="Gastos" className="importe">
                {formatUsd(t.gastos)}
              </td>
              <td data-etiqueta="Saldo" className="importe">
                {formatUsd(t.saldo_cuentas)}
              </td>
            </tr>
          </tfoot>
        </table>
      </section>

      <div className="admin-sections reporte-bloques">
        <section className="admin-card" aria-labelledby="reporte-cotejo">
          <h2 id="reporte-cotejo">Cotejo de pagos validados</h2>
          <ul className="admin-history" aria-label="Cotejo de pagos validados">
            <li>
              <strong>Pagos validados ({t.pagos_validados_cantidad})</strong>
              <span>{formatUsd(t.pagos_validados)}</span>
            </li>
            <li>
              <strong>En caja o banco, una vez cada uno ({t.pagos_en_caja_cantidad})</strong>
              <span>{formatUsd(t.pagos_en_caja)}</span>
            </li>
            <li>
              <strong>Sin registrar ({t.pagos_sin_registrar_cantidad})</strong>
              <span>{formatUsd(t.pagos_sin_registrar)}</span>
            </li>
          {t.pagos_anulados_cantidad > 0 ? (
              <li>
                <strong>Anulados por error de validación, no suman ({t.pagos_anulados_cantidad})</strong>
                <span>{formatUsd(t.pagos_anulados)}</span>
              </li>
            ) : null}
          </ul>
          <p className={cuadra ? "form-ok" : "form-alert"} role="status">
            {cuadra
              ? "Cuadra: cada pago validado está una sola vez en caja o banco, o en la lista de pendientes."
              : "No cuadra: hay pagos contados más de una vez o por otro importe. Avisa al responsable técnico."}
          </p>
          {r.pagos_sin_registrar.length > 0 ? (
            <ul className="admin-history caja-pendientes" aria-label="Pagos sin registrar en caja o banco">
              {r.pagos_sin_registrar.slice(-maximoVista).reverse().map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/pagos/${p.id}`}>
                    {p.familia} · {formatUsd(p.importe_centavos)}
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
              Se muestran los {maximoVista} más recientes de {r.pagos_sin_registrar.length}. La lista completa está en{" "}
              <Link href="/admin/caja-bancos">Caja y bancos</Link> y en la hoja «Pagos sin registrar» del Excel.
            </p>
          ) : null}
        </section>

        <section className="admin-card" aria-labelledby="reporte-cobros">
          <h2 id="reporte-cobros">Cargos y saldos</h2>
          <ul className="admin-history" aria-label="Cargos y saldos">
            <li>
              <strong>Cargos con período iniciado ({r.cargos.length})</strong>
              <span>{formatUsd(t.cargos)}</span>
            </li>
            <li>
              <strong>Aplicado a cargos</strong>
              <span>{formatUsd(t.cargos_aplicado)}</span>
            </li>
            <li>
              <strong>Pendiente de cobro</strong>
              <span>{formatUsd(t.cargos_pendiente)}</span>
            </li>
            <li>
              <strong>Saldo a favor de familias</strong>
              <span>{formatUsd(t.saldo_a_favor)}</span>
            </li>
          </ul>
          <p className="admin-fact">
            Un cargo cuenta desde que empieza su período, y un pago, desde la fecha en que se hizo.
          </p>
        </section>
      </div>
    </main>
  );
}
