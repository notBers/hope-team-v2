import Link from "next/link";
import type { ReactNode } from "react";
import { formatMxn } from "../../../shared/format-mxn";
import { formatearDia } from "../planes/vigencia";
import type { Cargo } from "./datos";
import { describirPeriodo, detalleImporte, estadoCargo, saldoCargo, textoEstadoCargo } from "./saldos";

// Cargos de un alumno con lo aplicado y el saldo de cada uno. La familia y la
// administración ven la misma tabla; la administración añade sus acciones.
export function TablaCargos({
  cargos,
  hoy,
  etiqueta,
  acciones,
  rutaPedido,
  alumnos,
}: {
  cargos: Cargo[];
  hoy: string;
  etiqueta: string;
  acciones?: (cargo: Cargo) => ReactNode;
  // Los cargos de tienda enlazan con su pedido en lugar de explicar la tarifa.
  rutaPedido?: (pedidoId: string) => string;
  // Con varios alumnos en una misma tabla, el nombre de cada uno.
  alumnos?: Map<string, string>;
}) {
  if (cargos.length === 0) return <p className="empty-note">Sin cargos emitidos.</p>;
  return (
    <table className="admin-table cargo-table" aria-label={etiqueta}>
      <thead>
        <tr>
          <th scope="col">Concepto</th>
          <th scope="col">Vence</th>
          <th scope="col">Importe</th>
          <th scope="col">Aplicado</th>
          <th scope="col">Saldo</th>
          <th scope="col">Estado</th>
        </tr>
      </thead>
      <tbody>
        {cargos.map((cargo) => {
          const estado = estadoCargo(cargo, cargo.aplicado, hoy);
          return (
            <tr key={cargo.id} id={`cargo-${cargo.id}`} className={cargo.anulado_en ? "is-archived" : undefined}>
              <th scope="row">
                <span className="cargo-concepto">
                  {cargo.plan_nombre} · {describirPeriodo(cargo.periodo_desde, cargo.periodo_hasta)}
                </span>
                {cargo.alumno_id && alumnos?.has(cargo.alumno_id) ? <span className="cargo-detalle">{alumnos.get(cargo.alumno_id)}</span> : null}
                {cargo.origen === "tienda" && cargo.pedido_id ? (
                  <span className="cargo-detalle">
                    {rutaPedido ? <Link href={rutaPedido(cargo.pedido_id)}>Ver el pedido</Link> : "Compra en la tienda"}
                  </span>
                ) : (
                  <span className="cargo-detalle">{detalleImporte(cargo)}</span>
                )}
                {cargo.anulado_en ? <span className="cargo-detalle">Motivo de la anulación: {cargo.motivo_anulacion}</span> : null}
                {acciones ? acciones(cargo) : null}
              </th>
              <td data-etiqueta="Vence">{formatearDia(cargo.vence_el)}</td>
              <td data-etiqueta="Importe">{formatMxn(cargo.importe_centavos)}</td>
              <td data-etiqueta="Aplicado">{formatMxn(cargo.aplicado)}</td>
              <td data-etiqueta="Saldo">{formatMxn(saldoCargo(cargo, cargo.aplicado))}</td>
              <td data-etiqueta="Estado">
                <span className={`estado-tag cargo-${estado}`}>{textoEstadoCargo[estado]}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
