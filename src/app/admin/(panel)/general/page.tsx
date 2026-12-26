import type { Metadata } from "next";
import Link from "next/link";
import { obtenerAreas } from "../../../../modules/areas/areas";
import { EtiquetaArea } from "../../../../modules/areas/selector-area";
import { exigirGeneral } from "../../../../modules/cuenta/sesion";
import { tableroDeArea, type Tablero } from "../../../../modules/general/datos";
import { formatMxn } from "../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Consolidado" };

const mes = new Intl.DateTimeFormat("es-MX", { month: "short", year: "numeric", timeZone: "UTC" });

const dinero: [string, (t: Tablero) => string][] = [
  ["Cobrado este mes", (t) => formatMxn(t.cobrado_mes_centavos)],
  ["Por cobrar", (t) => formatMxn(t.por_cobrar_centavos)],
  ["Vencido", (t) => formatMxn(t.vencido_centavos)],
  ["Parte vencida de lo por cobrar", (t) => (t.por_cobrar_centavos > 0 ? `${Math.round((t.vencido_centavos / t.por_cobrar_centavos) * 100)} %` : "Sin saldos")],
  ["Cargos vencidos", (t) => String(t.vencidos)],
  ["Comprobantes por revisar", (t) => `${t.por_revisar} · ${formatMxn(t.por_revisar_centavos)}`],
  ["Saldo a favor de clientes", (t) => formatMxn(t.a_favor_centavos)],
  ["En caja y bancos", (t) => formatMxn(t.saldo_cuentas_centavos)],
];

function operacion(t: Tablero): [string, number][] {
  const filas: [string, number | undefined][] = [
    ["Riders activos", t.alumnos_activos],
    ["Suspendidos", t.alumnos_suspendidos],
    ["Altas del mes", t.altas_mes],
    ["Sin plan de mensualidad", t.sin_plan],
    ["Documentos por revisar", t.documentos_pendientes],
    ["Vouchers abiertos", t.vouchers ? Object.values(t.vouchers).reduce((s, n) => s + n, 0) : undefined],
    ["Vouchers atrasados", t.atrasados],
    ["Sin mecánico", t.sin_mecanico],
    ["Pedidos por entregar", t.pedidos_por_entregar],
    ["Solicitudes pendientes", t.solicitudes],
  ];
  return filas.filter((f): f is [string, number] => f[1] !== undefined);
}

export default async function ConsolidadoPage() {
  const { supabase } = await exigirGeneral("/admin/general");
  const areas = await obtenerAreas(supabase);
  const tableros = (await Promise.all(areas.map(async (area) => ({ area, tablero: await tableroDeArea(supabase, area) })))).filter(
    (x): x is { area: (typeof areas)[number]; tablero: Tablero } => x.tablero !== null,
  );

  return (
    <main className="shell admin-page">
      <h1>Consolidado</h1>
      {tableros.length === 0 ? (
        <div className="vacio">
          <h2>Todavía no puedes consultar ningún área</h2>
          <p>La administración general no da acceso al dinero. Otórgate consulta o gestión de cada área en Personal y permisos.</p>
          <Link className="primary-action admin-button" href="/admin/general/personal">
            Ir a Personal y permisos
          </Link>
        </div>
      ) : (
        <>
          <p className="admin-lead">Cada área lleva su dinero por separado; no se suman.</p>
          <section aria-labelledby="comparar">
            <h2 id="comparar">{tableros.length > 1 ? "Comparativo" : "Dinero"}</h2>
            <table className="admin-table" aria-label="Cifras por área">
              <thead>
                <tr>
                  <th scope="col">Concepto</th>
                  {tableros.map(({ area }) => (
                    <th key={area.id} scope="col" className="importe">
                      <EtiquetaArea area={area} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dinero.map(([nombre, leer]) => (
                  <tr key={nombre}>
                    <th scope="row">{nombre}</th>
                    {tableros.map(({ area, tablero }) => (
                      <td key={area.id} data-etiqueta={area.nombre} className="importe cifra">
                        {leer(tablero)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {tableros.map(({ area, tablero }) => (
            <section key={area.id} className="admin-block" aria-labelledby={`area-${area.id}`}>
              <h2 id={`area-${area.id}`}>
                <EtiquetaArea area={area} />
              </h2>
              <dl className="balance-summary" aria-label={`Operación de ${area.nombre}`}>
                {operacion(tablero).map(([nombre, n]) => (
                  <div key={nombre}>
                    <dt>{nombre}</dt>
                    <dd>{n}</dd>
                  </div>
                ))}
              </dl>
              <table className="admin-table" aria-label={`Últimos seis meses de ${area.nombre}`}>
                <thead>
                  <tr>
                    <th scope="col">Mes</th>
                    <th scope="col" className="importe">
                      Cargado
                    </th>
                    <th scope="col" className="importe">
                      Cobrado
                    </th>
                    <th scope="col" className="importe">
                      Gastado
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tablero.meses.map((m) => (
                    <tr key={m.mes}>
                      <th scope="row">{mes.format(new Date(`${m.mes}T00:00:00Z`))}</th>
                      <td data-etiqueta="Cargado" className="importe cifra">
                        {formatMxn(m.emitido)}
                      </td>
                      <td data-etiqueta="Cobrado" className="importe cifra">
                        {formatMxn(m.cobrado)}
                      </td>
                      <td data-etiqueta="Gastado" className="importe cifra">
                        {formatMxn(m.gastado)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </>
      )}
    </main>
  );
}
