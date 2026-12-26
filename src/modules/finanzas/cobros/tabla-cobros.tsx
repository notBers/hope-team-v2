import Link from "next/link";
import { conRetorno } from "../../academia/admin/listados";
import { formatUsd } from "../../../shared/format-usd";
import { formatearDia } from "../planes/vigencia";
import type { FilaCobro } from "./datos";
import { rutaBaseCuenta, textoAtraso } from "./listado-cobros";
import { describirPeriodo } from "./saldos";

// Una fila por cargo, en la pestaña Cobros y en la cuenta de una familia. Un
// cargo compartido nombra a todas sus familias; uno sin vínculo vigente se
// señala y lleva al alumno, sin atribuirlo a ninguna familia.
export function TablaCobros({
  filas,
  etiqueta,
  regreso,
  familiaActual,
}: {
  filas: FilaCobro[];
  etiqueta: string;
  // Ruta canónica de la lista, para volver al mismo filtro y página.
  regreso: string;
  // En la cuenta de una familia, no se repite su propio nombre.
  familiaActual?: string;
}) {
  return (
    <table className="admin-table cargo-table cobros-tabla" aria-label={etiqueta}>
      <thead>
        <tr>
          <th scope="col">Cargo</th>
          <th scope="col">Vence</th>
          <th scope="col">Importe</th>
          <th scope="col">Aplicado</th>
          <th scope="col">Pendiente</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((c) => {
          const ancla = `cargo-${c.cargo_id}`;
          const otras = c.familias.filter((f) => f.id !== familiaActual);
          const sinVinculo = c.familias.length === 0;
          return (
            <tr key={c.cargo_id} id={ancla} className={c.anulado ? "is-archived" : undefined}>
              <th scope="row">
                <span className="cargo-concepto">
                  {c.origen === "tienda" ? `Tienda · Pedido P-${String(c.pedido_numero ?? 0).padStart(6, "0")}` : `${c.concepto} · ${describirPeriodo(c.periodo_desde, c.periodo_hasta)}`}
                </span>
                {c.alumno_id && c.alumno ? (
                  <span className="cargo-detalle">
                    <Link href={conRetorno(`/admin/alumnos/${c.alumno_id}`, regreso, ancla)}>{c.alumno}</Link>
                    {c.alumno_archivado ? " · archivado" : ""}
                  </span>
                ) : null}
                {c.origen === "tienda" && c.pedido_id ? (
                  <span className="cargo-detalle">
                    <Link href={`/admin/tienda/pedidos/${c.pedido_id}`}>Ver el pedido</Link>
                  </span>
                ) : null}
                {sinVinculo ? (
                  <span className="cargo-detalle cobro-incidencia">
                    <span className="estado-tag cargo-vencido">Sin familia vigente</span> Revisa los vínculos del alumno antes de cobrar.
                  </span>
                ) : otras.length > 0 ? (
                  <span className="cargo-detalle cobro-familias">
                    {familiaActual ? "También de: " : otras.length > 1 ? "Familias: " : "Familia: "}
                    {otras.map((f, i) => (
                      <span key={f.id}>
                        {i > 0 ? ", " : ""}
                        <Link href={conRetorno(rutaBaseCuenta(f.id), regreso, ancla)} aria-label={`Abrir la cuenta de ${f.nombre}`}>
                          {f.nombre}
                        </Link>
                      </span>
                    ))}
                  </span>
                ) : null}
                {c.en_revision_centavos > 0 ? (
                  <span className="cargo-detalle">Un comprobante en revisión propone {formatUsd(c.en_revision_centavos)}.</span>
                ) : null}
              </th>
              <td data-etiqueta="Vence">
                {formatearDia(c.vence_el)}
                {c.dias_vencido > 0 ? <span className="cargo-detalle cobro-atraso">{textoAtraso(c.dias_vencido)}</span> : null}
              </td>
              <td data-etiqueta="Importe">{formatUsd(c.importe_centavos)}</td>
              <td data-etiqueta="Aplicado">{formatUsd(c.aplicado_centavos)}</td>
              <td data-etiqueta="Pendiente">{c.anulado ? "Anulado" : formatUsd(c.pendiente_centavos)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
