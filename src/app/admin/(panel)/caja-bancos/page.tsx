import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { conRetorno } from "../../../../modules/academia/admin/listados";
import { filtrandoMovimientos, leerFiltrosMovimientos, rutaCaja, type FiltrosMovimientos } from "../../../../modules/finanzas/historial";
import { FormularioBusqueda, Paginacion, ResumenResultados, SelectorFiltro } from "../../../../shared/listado";
import { esConsultaCanonica, TAMANO_PAGINA, totalPaginas } from "../../../../shared/listados";
import { VolverAFila } from "../../../../shared/volver-a-fila";
import { redirect } from "next/navigation";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { numeroRecibo, textoMedio } from "../../../../modules/finanzas/cobros/saldos";
import { archivarCuenta, crearCuenta, registrarMovimiento, registrarPagoEnCuenta, restaurarCuenta } from "../../../../modules/finanzas/caja/acciones";
import { historialMovimientos, listarCuentas, pagosPorRegistrar, textoEstadoMovimiento, textoTipoCuenta } from "../../../../modules/finanzas/caja/datos";
import { maximoConcepto, maximoNombreCuenta, maximoReferenciaMovimiento } from "../../../../modules/finanzas/caja/validacion";
import { formatearDia, hoyEnQuito } from "../../../../modules/finanzas/planes/vigencia";
import { formatUsd } from "../../../../shared/format-usd";

export const metadata: Metadata = { title: "Caja y bancos | Administración Leones FC" };

const TAMANO_PENDIENTES = 25;

export default async function CajaBancosPage({ searchParams }: PageProps<"/admin/caja-bancos">) {
  const { supabase } = await exigirAdministrador("/admin/caja-bancos");
  const parametros = await searchParams;
  const leidos = leerFiltrosMovimientos(parametros);
  const hoy = hoyEnQuito();
  const cuentas = await listarCuentas(supabase);
  // Una cuenta que no existe se descarta y la URL vuelve a su forma canónica.
  const filtros = { ...leidos, cuenta: leidos.cuenta && cuentas.some((c) => c.id === leidos.cuenta) ? leidos.cuenta : null };
  const actual = rutaCaja(filtros);
  if (!esConsultaCanonica(parametros, actual)) redirect(actual);
  const [pendientes, historial] = await Promise.all([
    pagosPorRegistrar(supabase, filtros.pendientes, TAMANO_PENDIENTES),
    historialMovimientos(supabase, filtros, filtros.pagina, TAMANO_PAGINA),
  ]);
  if (historial.filas.length === 0 && historial.total > 0) redirect(rutaCaja({ ...filtros, pagina: totalPaginas(historial.total) }));
  if (pendientes.filas.length === 0 && pendientes.total > 0)
    redirect(rutaCaja({ ...filtros, pendientes: Math.max(1, Math.ceil(pendientes.total / TAMANO_PENDIENTES)) }));
  const activas = cuentas.filter((c) => c.archivado_en === null);
  const filtrando = filtrandoMovimientos(filtros);
  const ruta = (cambios: Partial<FiltrosMovimientos>) => rutaCaja({ ...filtros, ...cambios });
  const paginasPendientes = Math.max(1, Math.ceil(pendientes.total / TAMANO_PENDIENTES));

  return (
    <main className="shell admin-page">
      <div className="admin-heading">
        <div>
          <h1>Caja y bancos</h1>
          <p className="admin-lead">
            Aquí ves cuánto dinero hay en cada caja y cuenta del club, y qué pagos falta registrar en ellas.
          </p>
        </div>
        <div className="heading-actions">
          <Link className="secondary-action admin-button" href="/admin/reportes">
            Reporte y Excel
          </Link>
        </div>
      </div>

      <dl className="balance-summary cuentas-resumen" aria-label="Saldo de las cuentas hoy">
        {activas.map((c) => (
          <div key={c.id}>
            <dt>
              {c.nombre} · {textoTipoCuenta[c.tipo]}
            </dt>
            <dd>{formatUsd(c.saldo)}</dd>
          </div>
        ))}
      </dl>

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="pagos-pendientes">
          <h2 id="pagos-pendientes">Pagos validados por registrar</h2>
          {pendientes.total === 0 ? (
            <p className="empty-note">Todos los pagos validados ya están registrados en una caja o cuenta.</p>
          ) : (
            <p className="admin-fact caja-nota-pendientes">
              {pendientes.total === 1 ? "1 pago" : `${pendientes.total} pagos`} por {formatUsd(pendientes.importe)}, del más reciente al más antiguo.
            </p>
          )}
          {pendientes.total === 0 ? null : (
            <ul className="admin-history caja-pendientes" aria-label="Pagos validados por registrar">
              {pendientes.filas.map((p) => {
                const destino = activas.filter((c) => c.tipo === (p.medio === "efectivo" ? "caja" : "banco"));
                return (
                  <li key={p.id} id={`pago-${p.id}`}>
                    <div>
                      <strong>
                        <Link href={conRetorno(`/admin/pagos/${p.id}`, actual, `pago-${p.id}`)}>
                          {p.familia} · {formatUsd(p.importe_centavos)}
                        </Link>
                      </strong>
                      <span className="acuerdo-detalle">
                        {textoMedio[p.medio]} del {formatearDia(p.fecha_pago)} · Recibo {numeroRecibo(p.recibo_numero)}
                      </span>
                      {p.motivo_pendiente ? (
                        <span className="acuerdo-detalle">
                          Pendiente por decisión de {p.responsable ?? "la administración"}
                          {p.pendiente_desde ? ` desde el ${formatearFecha(p.pendiente_desde)}` : ""}: {p.motivo_pendiente}
                        </span>
                      ) : null}
                    </div>
                    {destino.length === 0 ? (
                      <p className="form-alert">Crea una {p.medio === "efectivo" ? "caja" : "cuenta bancaria"} para registrarlo.</p>
                    ) : (
                      <FormularioAccion
                        accion={registrarPagoEnCuenta.bind(null, p.fecha_pago)}
                        boton="Registrar"
                        enviando="Registrando…"
                        etiqueta={`Registrar pago ${numeroRecibo(p.recibo_numero)} en caja o banco`}
                        className="admin-inline"
                      >
                        <input type="hidden" name="clave" value={randomUUID()} />
                        <input type="hidden" name="pago" value={p.id} />
                        <div className="field">
                          <label htmlFor={`pago-cuenta-${p.id}`}>Cuenta</label>
                          <select id={`pago-cuenta-${p.id}`} name="cuenta" defaultValue={destino[0].id}>
                            {destino.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.nombre}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor={`pago-fecha-${p.id}`}>Fecha</label>
                          <input id={`pago-fecha-${p.id}`} name="fecha" type="date" min={p.fecha_pago} max={hoy} defaultValue={p.fecha_pago} required />
                        </div>
                      </FormularioAccion>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {paginasPendientes > 1 ? (
            <nav className="pagination" aria-label="Páginas de pagos por registrar">
              {filtros.pendientes > 1 ? (
                <Link className="secondary-action admin-button" href={ruta({ pendientes: filtros.pendientes - 1 })} rel="prev">
                  Anterior
                </Link>
              ) : (
                <span className="secondary-action admin-button" aria-disabled="true">
                  Anterior
                </span>
              )}
              <p className="pagination-position">
                Página {filtros.pendientes} de {paginasPendientes}
              </p>
              {filtros.pendientes < paginasPendientes ? (
                <Link className="secondary-action admin-button" href={ruta({ pendientes: filtros.pendientes + 1 })} rel="next">
                  Siguiente
                </Link>
              ) : (
                <span className="secondary-action admin-button" aria-disabled="true">
                  Siguiente
                </span>
              )}
            </nav>
          ) : null}
        </section>

        <section className="admin-card" aria-labelledby="nuevo-movimiento">
          <h2 id="nuevo-movimiento">Registrar ingreso o gasto</h2>
          <p className="admin-fact">Para dinero que no viene de un pago de familia: compras, arbitrajes, aportes. Los pagos se registran desde la lista.</p>
          {activas.length === 0 ? (
            <p className="empty-note">Crea una cuenta primero.</p>
          ) : (
            <FormularioAccion accion={registrarMovimiento} boton="Registrar movimiento" enviando="Registrando…" etiqueta="Registrar ingreso o gasto" limpiarAlGuardar>
              <input type="hidden" name="clave" value={randomUUID()} />
              <div className="field-pair">
                <div className="field">
                  <label htmlFor="movimiento-cuenta">Cuenta</label>
                  <select id="movimiento-cuenta" name="cuenta" defaultValue={activas[0].id}>
                    {activas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="movimiento-tipo">Tipo</label>
                  <select id="movimiento-tipo" name="tipo" defaultValue="gasto">
                    <option value="gasto">Gasto</option>
                    <option value="ingreso">Ingreso</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="movimiento-concepto">Concepto</label>
                <input id="movimiento-concepto" name="concepto" maxLength={maximoConcepto} required autoComplete="off" />
              </div>
              <div className="field-pair">
                <div className="field">
                  <label htmlFor="movimiento-importe">Importe en USD</label>
                  <input id="movimiento-importe" name="importe" inputMode="decimal" required autoComplete="off" />
                </div>
                <div className="field">
                  <label htmlFor="movimiento-fecha">Fecha</label>
                  <input id="movimiento-fecha" name="fecha" type="date" max={hoy} defaultValue={hoy} required />
                </div>
              </div>
              <div className="field">
                <label htmlFor="movimiento-referencia">Referencia o factura (opcional)</label>
                <input id="movimiento-referencia" name="referencia" maxLength={maximoReferenciaMovimiento} autoComplete="off" />
              </div>
            </FormularioAccion>
          )}
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="lista-movimientos">
          <h2 id="lista-movimientos">Movimientos</h2>
          <FormularioBusqueda
            key={actual}
            ruta="/admin/caja-bancos"
            etiqueta="Buscar por concepto, referencia, familia o recibo"
            q={filtros.q}
            restablecer={filtrando ? rutaCaja({ ...filtros, cuenta: null, tipo: null, estado: null, q: "", desde: null, hasta: null, pagina: 1 }) : null}
          >
            <SelectorFiltro
              id="filtro-cuenta"
              nombre="cuenta"
              etiqueta="Cuenta"
              valor={filtros.cuenta}
              todas="Todas"
              opciones={cuentas.map((c) => ({ id: c.id, nombre: c.archivado_en ? `${c.nombre} (archivada)` : c.nombre }))}
            />
            <SelectorFiltro
              id="filtro-tipo"
              nombre="tipo"
              etiqueta="Tipo"
              valor={filtros.tipo}
              todas="Ingresos y gastos"
              opciones={[
                { id: "ingreso", nombre: "Ingresos" },
                { id: "gasto", nombre: "Gastos" },
              ]}
            />
            <SelectorFiltro
              id="filtro-estado"
              nombre="estado"
              etiqueta="Estado"
              valor={filtros.estado}
              todas="Todos"
              opciones={(["vigente", "revertido", "reversion", "reemplazo"] as const).map((e) => ({ id: e, nombre: textoEstadoMovimiento[e] }))}
            />
            <div className="field">
              <label htmlFor="filtro-desde">Desde</label>
              <input id="filtro-desde" name="desde" type="date" defaultValue={filtros.desde ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="filtro-hasta">Hasta</label>
              <input id="filtro-hasta" name="hasta" type="date" defaultValue={filtros.hasta ?? ""} />
            </div>
          </FormularioBusqueda>
          <ResumenResultados total={historial.total} pagina={filtros.pagina} unidad={["movimiento", "movimientos"]} />
          {historial.total > 0 ? (
            <dl className="historial-totales" aria-label="Totales de los movimientos filtrados">
              <div>
                <dt>Entradas</dt>
                <dd>{formatUsd(historial.entradas)}</dd>
              </div>
              <div>
                <dt>Salidas</dt>
                <dd>{formatUsd(historial.salidas)}</dd>
              </div>
              <div>
                <dt>Efecto neto</dt>
                <dd>{formatUsd(historial.neto)}</dd>
              </div>
            </dl>
          ) : null}
          {historial.filas.length === 0 ? (
            <p className="empty-note">{filtrando ? "Ningún movimiento coincide con los filtros." : "Todavía no hay movimientos."}</p>
          ) : (
            <table className="admin-table cargo-table" aria-label="Movimientos de caja y banco">
              <thead>
                <tr>
                  <th scope="col">Concepto</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Cuenta</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="importe">
                    Importe
                  </th>
                </tr>
              </thead>
              <tbody>
                {historial.filas.map((m) => (
                  <tr key={m.id} id={`movimiento-${m.id}`} className={m.estado === "revertido" || m.estado === "reversion" ? "is-archived" : undefined}>
                    <th scope="row">
                      <Link className="cargo-concepto" href={conRetorno(`/admin/caja-bancos/movimientos/${m.id}`, actual, `movimiento-${m.id}`)}>
                        {m.concepto}
                      </Link>
                      {m.recibo_numero !== null &&
                      !(m.familia && m.concepto.includes(m.familia) && m.concepto.includes(numeroRecibo(m.recibo_numero))) ? (
                        <span className="cargo-detalle">
                          {m.familia} · Recibo {numeroRecibo(m.recibo_numero)}
                        </span>
                      ) : null}
                      {m.referencia ? <span className="cargo-detalle">Referencia: {m.referencia}</span> : null}
                      {m.motivo ? <span className="cargo-detalle">Motivo: {m.motivo}</span> : null}
                    </th>
                    <td data-etiqueta="Fecha">{formatearDia(m.fecha)}</td>
                    <td data-etiqueta="Cuenta">{m.cuenta}</td>
                    <td data-etiqueta="Estado">{textoEstadoMovimiento[m.estado]}</td>
                    <td data-etiqueta="Importe" className="importe">
                      {formatUsd(m.importe_centavos)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Paginacion pagina={filtros.pagina} total={historial.total} enlace={(n) => ruta({ pagina: n })} etiqueta="Páginas de movimientos" />
          <p className="admin-fact caja-nota">El reporte en Excel incluye todos los movimientos hasta la fecha de corte.</p>
          <VolverAFila />
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="cuentas-titulo">
          <h2 id="cuentas-titulo">Cuentas</h2>
          <ul className="admin-history acuerdos-lista" aria-label="Cuentas del club">
            {cuentas.map((c) => (
              <li key={c.id}>
                <div>
                  <strong>
                    {c.nombre} · {textoTipoCuenta[c.tipo]}
                    {c.archivado_en ? <span className="status-tag">Archivada</span> : null}
                  </strong>
                  <span className="acuerdo-detalle">Saldo {formatUsd(c.saldo)}</span>
                </div>
                {c.archivado_en ? (
                  <FormularioAccion accion={restaurarCuenta.bind(null, c.id)} boton="Restaurar" enviando="Restaurando…" variante="secundario" etiqueta={`Restaurar ${c.nombre}`} className="admin-inline" />
                ) : (
                  <FormularioAccion
                    accion={archivarCuenta.bind(null, c.id)}
                    boton="Archivar"
                    enviando="Archivando…"
                    variante="secundario"
                    etiqueta={`Archivar ${c.nombre}`}
                    className="admin-inline"
                    deshabilitado={c.saldo !== 0}
                  />
                )}
              </li>
            ))}
          </ul>
          <p className="admin-fact">Solo se archiva una cuenta con saldo cero. Sus movimientos se conservan.</p>
          <FormularioAccion accion={crearCuenta} boton="Crear cuenta" enviando="Creando…" variante="secundario" etiqueta="Crear cuenta" limpiarAlGuardar>
            <div className="field-pair">
              <div className="field">
                <label htmlFor="cuenta-nombre">Nombre de la cuenta</label>
                <input id="cuenta-nombre" name="nombre" maxLength={maximoNombreCuenta} required autoComplete="off" />
              </div>
              <div className="field">
                <label htmlFor="cuenta-tipo">Tipo</label>
                <select id="cuenta-tipo" name="tipo" defaultValue="caja">
                  <option value="caja">Caja (efectivo)</option>
                  <option value="banco">Cuenta bancaria</option>
                </select>
              </div>
            </div>
          </FormularioAccion>
        </section>
      </div>
    </main>
  );
}
