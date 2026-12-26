import Link from "next/link";
import type { ReactNode } from "react";
import { formatMxn } from "../../../shared/format-mxn";
import { formatearDia } from "../planes/vigencia";
import type { Cargo } from "./datos";
import { describirPeriodo, detalleImporte, estadoCargo, saldoCargo, textoEstadoCargo, textoOrigenCargo } from "./saldos";

// Cargos con lo aplicado y el saldo de cada uno. La cuenta y la administración
// ven la misma tabla; la administración añade sus acciones.
export function TablaCargos({
  cargos,
  hoy,
  etiqueta,
  acciones,
  rutaPedido,
  rutaVoucher,
  alumnos,
}: {
  cargos: Cargo[];
  hoy: string;
  etiqueta: string;
  acciones?: (cargo: Cargo) => ReactNode;
  // Los cargos de tienda y taller enlazan con su pedido o voucher.
  rutaPedido?: (pedidoId: string) => string;
  rutaVoucher?: (voucherId: string) => string;
  // Solo si en la tabla hay más de un alumno.
  alumnos?: Map<string, string>;
}) {
  if (cargos.length === 0) return <p className="empty-note">Sin cargos.</p>;
  return (
    <table className="admin-table cargo-table" aria-label={etiqueta}>
      <thead>
        <tr>
          <th scope="col">Concepto</th>
          <th scope="col">Vence</th>
          <th scope="col" className="importe">
            Importe
          </th>
          <th scope="col" className="importe">
            Aplicado
          </th>
          <th scope="col" className="importe">
            Saldo
          </th>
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
                  {cargo.plan_nombre}
                  {cargo.origen === "academia" ? ` · ${describirPeriodo(cargo.periodo_desde, cargo.periodo_hasta)}` : ""}
                </span>
                {cargo.alumno_id && alumnos?.has(cargo.alumno_id) ? <span className="cargo-detalle">{alumnos.get(cargo.alumno_id)}</span> : null}
                {cargo.origen === "academia" ? (
                  <span className="cargo-detalle">{detalleImporte(cargo)}</span>
                ) : (
                  <span className="cargo-detalle">
                    {textoOrigenCargo[cargo.origen]}
                    {cargo.pedido_id && rutaPedido ? (
                      <>
                        {" · "}
                        <Link href={rutaPedido(cargo.pedido_id)}>Ver el pedido</Link>
                      </>
                    ) : null}
                    {cargo.voucher_id && rutaVoucher ? (
                      <>
                        {" · "}
                        <Link href={rutaVoucher(cargo.voucher_id)}>Ver el voucher</Link>
                      </>
                    ) : null}
                  </span>
                )}
                {cargo.anulado_en ? <span className="cargo-detalle">Motivo de la anulación: {cargo.motivo_anulacion}</span> : null}
                {acciones ? acciones(cargo) : null}
              </th>
              <td data-etiqueta="Vence">{formatearDia(cargo.vence_el)}</td>
              <td data-etiqueta="Importe" className="importe">
                {formatMxn(cargo.importe_centavos)}
              </td>
              <td data-etiqueta="Aplicado" className="importe">
                {formatMxn(cargo.aplicado)}
              </td>
              <td data-etiqueta="Saldo" className="importe">
                {formatMxn(saldoCargo(cargo, cargo.aplicado))}
              </td>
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
