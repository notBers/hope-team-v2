import { randomUUID } from "node:crypto";
import Link from "next/link";
import { conRetorno } from "../../academia/admin/listados";
import { FormularioAccion } from "../../academia/admin/formulario-accion";
import { formatMxn } from "../../../shared/format-mxn";
import { formatearDia } from "../planes/vigencia";
import type { FilaCobro } from "./datos";
import { rutaBaseCuenta, textoAtraso } from "./listado-cobros";
import { crearNotaCredito } from "./acciones";
import { describirPeriodo, textoOrigenCargo } from "./saldos";
import { centavosATexto, maximoMotivoNota } from "./validacion";

// Una fila por cargo, en Por cobrar y en la ficha de una cuenta. Un cargo
// compartido nombra a todas sus cuentas; uno sin vínculo vigente se
// señala y lleva al alumno, sin atribuirlo a ninguna cuenta.
export function TablaCobros({
  filas,
  etiqueta,
  regreso,
  familiaActual,
  puedeGestionar = false,
}: {
  filas: FilaCobro[];
  etiqueta: string;
  // Ruta canónica de la lista, para volver al mismo filtro y página.
  regreso: string;
  // En la ficha de una cuenta no se repite su propio nombre.
  familiaActual?: string;
  puedeGestionar?: boolean;
}) {
  return (
    <table className="admin-table cargo-table cobros-tabla" aria-label={etiqueta}>
      <thead>
        <tr>
          <th scope="col">Cargo</th>
          <th scope="col">Origen</th>
          <th scope="col">Vence</th>
          <th scope="col" className="importe">
            Importe
          </th>
          <th scope="col" className="importe">
            Aplicado
          </th>
          <th scope="col" className="importe">
            Pendiente
          </th>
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
                  {c.origen === "academia" ? `${c.concepto} · ${describirPeriodo(c.periodo_desde, c.periodo_hasta)}` : c.concepto}
                </span>
                {c.alumno_id && c.alumno ? (
                  <span className="cargo-detalle">
                    <Link href={conRetorno(`/admin/alumnos/${c.alumno_id}`, regreso, ancla)}>{c.alumno}</Link>
                    {c.alumno_archivado ? " · archivado" : ""}
                  </span>
                ) : null}
                {sinVinculo ? (
                  <span className="cargo-detalle cobro-incidencia">
                    <span className="estado-tag cargo-vencido">Sin cuenta vigente</span> Revisa los vínculos del alumno antes de cobrar.
                  </span>
                ) : otras.length > 0 ? (
                  <span className="cargo-detalle cobro-familias">
                    {familiaActual ? "También de: " : otras.length > 1 ? "Cuentas: " : "Cuenta: "}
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
                  <span className="cargo-detalle">Un comprobante en revisión propone {formatMxn(c.en_revision_centavos)}.</span>
                ) : null}
                {puedeGestionar && !c.anulado && c.pendiente_centavos > 0 && c.familias.length === 1 ? (
                  <details className="admin-details">
                    <summary>Nota de crédito</summary>
                    <FormularioAccion
                      accion={crearNotaCredito.bind(null, c.cargo_id)}
                      boton="Crear nota de crédito"
                      enviando="Creando…"
                      variante="secundario"
                      etiqueta={`Nota de crédito para ${c.concepto}`}
                    >
                      <input type="hidden" name="clave" value={randomUUID()} />
                      <p className="field-help">Reduce lo que se debe sin que entre dinero.</p>
                      <div className="field-pair">
                        <div className="field">
                          <label htmlFor={`nota-importe-${c.cargo_id}`}>Importe</label>
                          <input id={`nota-importe-${c.cargo_id}`} name="importe" inputMode="decimal" autoComplete="off" defaultValue={centavosATexto(c.pendiente_centavos)} required />
                        </div>
                        <div className="field">
                          <label htmlFor={`nota-motivo-${c.cargo_id}`}>Motivo</label>
                          <input id={`nota-motivo-${c.cargo_id}`} name="motivo" maxLength={maximoMotivoNota} autoComplete="off" required />
                        </div>
                      </div>
                    </FormularioAccion>
                  </details>
                ) : null}
              </th>
              <td data-etiqueta="Origen">
                {textoOrigenCargo[c.origen]}
                {c.pedido_id ? (
                  <span className="cargo-detalle">
                    <Link href={`/admin/tienda/pedidos/${c.pedido_id}`}>Pedido P-{String(c.pedido_numero ?? 0).padStart(6, "0")}</Link>
                  </span>
                ) : null}
                {c.voucher_id ? (
                  <span className="cargo-detalle">
                    <Link href={`/admin/taller/${c.voucher_id}`}>Ver voucher</Link>
                  </span>
                ) : null}
              </td>
              <td data-etiqueta="Vence">
                {formatearDia(c.vence_el)}
                {c.dias_vencido > 0 ? <span className="cargo-detalle cobro-atraso">{textoAtraso(c.dias_vencido)}</span> : null}
              </td>
              <td data-etiqueta="Importe" className="importe">{formatMxn(c.importe_centavos)}</td>
              <td data-etiqueta="Aplicado" className="importe">{formatMxn(c.aplicado_centavos)}</td>
              <td data-etiqueta="Pendiente" className="importe">{c.anulado ? "Anulado" : formatMxn(c.pendiente_centavos)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
