import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { esUuid } from "../../../../../modules/academia/admin/validacion";
import { leerRetorno } from "../../../../../modules/academia/admin/listados";
import { exigirArea } from "../../../../../modules/areas/areas";
import { EtiquetaArea } from "../../../../../modules/areas/selector-area";
import { anularDevolucion, anularPago, aplicarPago, corregirAplicacion, devolverDinero, observarPago } from "../../../../../modules/finanzas/cobros/acciones";
import { cerrarComprobante, reabrirComprobante, vincularComprobante } from "../../../../../modules/finanzas/cobros/acciones-cobro";
import { RevisionCobro } from "../../../../../modules/finanzas/cobros/revision-cobro";
import { alumnosDeFamilia, vistaCobro, historialCargos, obtenerConfirmacion, obtenerPago, vistaAnulacion, devolucionesDePago } from "../../../../../modules/finanzas/cobros/datos";
import { registrarPagoEnCuenta } from "../../../../../modules/finanzas/caja/acciones";
import { listarCuentas, movimientoDePago } from "../../../../../modules/finanzas/caja/datos";
import { describirPeriodo, disponiblePago, numeroRecibo, saldoCargo, textoEstadoPago, textoMedio, textoOrigenAplicacion } from "../../../../../modules/finanzas/cobros/saldos";
import { maximoObservacion } from "../../../../../modules/finanzas/cobros/validacion";
import { maximoMotivo } from "../../../../../modules/finanzas/planes/validacion";
import { formatearDia, hoyEnMexicoIso } from "../../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Pago" };

export default async function PagoAdminPage({ params, searchParams }: PageProps<"/admin/pagos/[id]">) {
  const { id } = await params;
  const { volver, hecho, siguiente } = await searchParams;
  const retorno = leerRetorno(typeof volver === "string" ? volver : undefined);
  const { supabase, areas } = await exigirArea(`/admin/pagos/${id}`);
  if (!esUuid(id)) notFound();
  const pago = await obtenerPago(supabase, id);
  if (!pago) notFound();
  // La ficha usa el área del propio pago, no la que se esté viendo en el menú.
  const area = areas.find((a) => a.id === pago.area_id);
  if (!area) notFound();
  const puedeGestionar = area.nivel === "gestion";
  const esNota = pago.medio === "nota_credito";
  const devoluciones = await devolucionesDePago(supabase, pago.id);
  const confirmacion = await obtenerConfirmacion(supabase, pago.id);
  const alumnos = pago.estado === "validado" ? await alumnosDeFamilia(supabase, pago.familia_id) : [];
  const nombreAlumno = new Map(alumnos.map((a) => [a.id, a.nombre]));
  // La base filtra los cargos abiertos de los alumnos y los de tienda de la cuenta.
  const abiertos = await Promise.all([
    ...alumnos.map((a) => historialCargos(supabase, { alumno: a.id, abiertos: true, extra: 100, area: area.id })),
    ...(pago.estado === "validado"
      ? [historialCargos(supabase, { tiendaFamilia: pago.familia_id, abiertos: true, extra: 100, area: area.id })]
      : []),
  ]);
  const pendientes = abiertos
    .flatMap((t) => t.filas)
    .sort((a, b) => a.periodo_desde.localeCompare(b.periodo_desde) || a.id.localeCompare(b.id));
  const disponible = disponiblePago(pago, pago.aplicado);
  const corregidas = new Set(pago.aplicaciones.map((a) => a.corrige_id).filter(Boolean));
  const [enCuenta, cuentas] =
    pago.estado === "validado"
      ? await Promise.all([movimientoDePago(supabase, pago.id), listarCuentas(supabase, area.id)])
      : pago.estado === "en_revision"
        ? [null, await listarCuentas(supabase, area.id)]
        : [null, []];
  // T027: la revisión se hace en una sola pantalla con lo que pidió la familia.
  const vista = pago.estado === "en_revision" && puedeGestionar ? await vistaCobro(supabase, pago.familia_id, pago.id) : null;
  // Pagos de oficina de la misma familia y medio a los que se puede vincular.
  const candidatos =
    pago.estado === "en_revision" && pago.origen === "familia"
      ? (
          await supabase
            .from("pagos")
            .select("id, importe_centavos, fecha_pago, referencia, recibo_numero")
            .eq("familia_id", pago.familia_id)
            .eq("area_id", area.id)
            .eq("origen", "administracion")
            .eq("estado", "validado")
            .eq("medio", pago.medio)
            .order("fecha_pago", { ascending: false })
            .limit(20)
        ).data ?? []
      : [];
  // Comprobantes vinculados a este pago, para reabrirlos si se anula.
  const vinculados =
    pago.estado === "validado" || pago.estado === "anulado"
      ? ((await supabase.from("pagos").select("id, importe_declarado_centavos, fecha_pago, nombre_original").eq("vinculado_a", pago.id)).data ?? [])
      : [];
  const mime = pago.estado === "en_revision" && pago.nombre_original
    ? ((await supabase.from("pagos").select("tipo_mime").eq("id", pago.id).single()).data?.tipo_mime as string | null)
    : null;
  const efectos = pago.estado === "validado" && puedeGestionar ? await vistaAnulacion(supabase, pago.id) : null;
  const movimientoAnulado = pago.estado === "anulado" ? await movimientoDePago(supabase, pago.id, { incluirRevertidos: true }) : null;
  const abiertas = cuentas.filter((c) => c.archivado_en === null);
  const destinos = abiertas.filter((c) => c.tipo === (pago.medio === "efectivo" ? "caja" : "banco"));

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={retorno?.href ?? (pago.estado === "en_revision" ? "/admin/pagos" : `/admin/pagos?estado=${pago.estado}`)}>
        {retorno?.texto ?? "Volver a pagos"}
      </Link>
      {hecho === "comprobante" || hecho === "oficina" || hecho === "vinculado" || hecho === "reabierto" || hecho === "nota" ? (
        <section className="admin-card revision-hecha" role="status" aria-labelledby="pago-hecho">
          <h2 id="pago-hecho">
            {
              {
                comprobante: "Pago validado y aplicado.",
                oficina: "Pago registrado y aplicado.",
                vinculado: "Comprobante vinculado. No se creó otro ingreso ni otro recibo.",
                reabierto: "El comprobante volvió a «Por revisar».",
                nota: "Nota de crédito creada. No entró dinero.",
              }[hecho]
            }
          </h2>
          {pago.recibo_numero !== null && (hecho === "comprobante" || hecho === "oficina") ? <p>Recibo {numeroRecibo(pago.recibo_numero)}. La cuenta ya ve el resultado.</p> : null}
          {pago.estado === "validado" && !enCuenta && (hecho === "comprobante" || hecho === "oficina") ? (
            <p>El ingreso en Caja y bancos quedó pendiente, con el motivo que escribiste.</p>
          ) : null}
          <p className="revision-siguiente">
            {typeof siguiente === "string" && esUuid(siguiente) ? (
              <Link className="primary-action admin-button" href={`/admin/pagos/${siguiente}`}>
                Abrir el siguiente por revisar
              </Link>
            ) : null}
            <Link className={typeof siguiente === "string" && esUuid(siguiente) ? "secondary-action admin-button" : "primary-action admin-button"} href={retorno?.href ?? "/admin/pagos"}>
              {retorno?.texto ?? "Volver a Pagos"}
            </Link>
          </p>
        </section>
      ) : null}
      <div className="admin-heading">
        <div>
          <h1>
            {esNota ? "Nota de crédito · " : ""}
            {pago.familia} · {formatMxn(pago.importe_centavos ?? pago.importe_declarado_centavos)}
          </h1>
          <EtiquetaArea area={area} />
          <p className="admin-lead">
            {textoMedio[pago.medio]} del {formatearDia(pago.fecha_pago)}
            {pago.referencia ? ` · ${pago.referencia}` : ""}
            <span className={`status-tag pago-${pago.estado}`}>{textoEstadoPago[pago.estado]}</span>
          </p>
        </div>
      </div>

      {vista ? (
        <div className="revision-layout">
          <section className="admin-card revision-archivo" aria-labelledby="pago-archivo">
            <h2 id="pago-archivo">Comprobante</h2>
            {pago.nombre_original ? (
              <>
                {mime?.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/comprobantes/${pago.id}?ver=1`} alt={`Comprobante ${pago.nombre_original}`} className="revision-vista" />
                ) : (
                  <object data={`/comprobantes/${pago.id}?ver=1`} type="application/pdf" className="revision-vista revision-pdf" aria-label={`Comprobante ${pago.nombre_original}`}>
                    <p className="empty-note">Este navegador no muestra el PDF aquí.</p>
                  </object>
                )}
                <p className="document-file">
                  <a href={`/comprobantes/${pago.id}?ver=1`} target="_blank" rel="noopener">
                    Abrir {pago.nombre_original} en otra pestaña
                  </a>
                </p>
              </>
            ) : (
              <p className="empty-note">Sin archivo.</p>
            )}
          </section>
          <section className="admin-card revision-panel" aria-labelledby="pago-revision">
            <h2 id="pago-revision">{vista.propuesta ? "Lo que pidió la cuenta" : "Reparto"}</h2>
            <RevisionCobro
              modo="comprobante"
              vista={vista}
              accion={cerrarComprobante.bind(null, pago.id, retorno && typeof volver === "string" ? volver : null)}
              cuentas={destinos.map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo }))}
              hoy={hoyEnMexicoIso()}
              clave={randomUUID()}
            />
            {candidatos.length > 0 ? (
              <details className="revision-observar">
                <summary>Ya está registrado en oficina</summary>
                <p className="field-help">Si este comprobante es del mismo dinero que un pago que ya registraste, vincúlalo: no se crea otro ingreso ni otro recibo.</p>
                <FormularioAccion accion={vincularComprobante.bind(null, pago.id, retorno && typeof volver === "string" ? volver : null)} boton="Vincular" enviando="Vinculando…" variante="secundario" etiqueta="Vincular a un pago de oficina">
                  <input type="hidden" name="clave" value={randomUUID()} />
                  <div className="field">
                    <label htmlFor="vincular-pago">Pago registrado en oficina</label>
                    <select id="vincular-pago" name="pago" required defaultValue="">
                      <option value="" disabled>
                        Elige el pago
                      </option>
                      {candidatos.map((c) => (
                        <option key={c.id} value={c.id}>
                          {formatMxn(c.importe_centavos ?? 0)} · {formatearDia(c.fecha_pago)}
                          {c.recibo_numero !== null ? ` · recibo ${numeroRecibo(c.recibo_numero)}` : ""}
                          {c.referencia ? ` · ${c.referencia}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="vincular-explicacion">
                      Mensaje para la cuenta <span className="opcional">(opcional)</span>
                    </label>
                    <textarea id="vincular-explicacion" name="explicacion" rows={2} maxLength={300} />
                  </div>
                </FormularioAccion>
              </details>
            ) : null}
            <details className="revision-observar">
              <summary>Pedir corrección</summary>
              <p className="field-help">Úsalo si el comprobante no se lee, no corresponde o le falta un dato. La cuenta verá tu mensaje y podrá enviar otro; no se aplica nada.</p>
              <FormularioAccion accion={observarPago.bind(null, pago.id)} boton="Pedir corrección" enviando="Enviando…" variante="secundario" etiqueta="Pedir corrección del pago">
                <div className="field">
                  <label htmlFor="observar-texto">Qué debe corregir</label>
                  <textarea id="observar-texto" name="observacion" rows={2} maxLength={maximoObservacion} required />
                </div>
              </FormularioAccion>
            </details>
          </section>
        </div>
      ) : null}

      {pago.estado === "vinculado" && puedeGestionar ? (
        <section className="admin-card admin-block" aria-labelledby="pago-reabrir">
          <h2 id="pago-reabrir">Volver a revisar</h2>
          <p className="admin-fact">Úsalo si el vínculo fue un error o si se anuló el pago de oficina. El comprobante vuelve a «Por revisar».</p>
          <FormularioAccion accion={reabrirComprobante.bind(null, pago.id)} boton="Volver a revisar" enviando="Guardando…" variante="secundario" etiqueta="Volver a revisar el comprobante">
            <input type="hidden" name="clave" value={randomUUID()} />
            <div className="field">
              <label htmlFor="reabrir-motivo">Motivo</label>
              <textarea id="reabrir-motivo" name="motivo" rows={2} maxLength={300} required />
            </div>
          </FormularioAccion>
        </section>
      ) : null}
      {vinculados.length > 0 ? (
        <section className="admin-card admin-block" aria-labelledby="pago-vinculados">
          <h2 id="pago-vinculados">Comprobantes vinculados</h2>
          <p className="admin-fact">
            {pago.estado === "anulado"
              ? "Este pago se anuló. Si el dinero sí llegó, abre cada comprobante y vuelve a revisarlo."
              : "La cuenta envió estos comprobantes por el mismo dinero."}
          </p>
          <ul className="document-list">
            {vinculados.map((v) => (
              <li key={v.id}>
                <Link href={`/admin/pagos/${v.id}`}>
                  {formatMxn(v.importe_declarado_centavos)} · {formatearDia(v.fecha_pago)}
                  {v.nombre_original ? ` · ${v.nombre_original}` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="pago-datos">
          <h2 id="pago-datos">Datos</h2>
          <ul className="admin-history" aria-label="Datos del pago">
            <li>
              <strong>{esNota ? "Importe de la nota" : `Declarado por ${pago.origen === "familia" ? "la cuenta" : "la administración"}`}</strong>
              <span>{formatMxn(pago.importe_declarado_centavos)}</span>
            </li>
            <li>
              <strong>Recibido</strong>
              <span>{formatearFecha(pago.registrado_en)}</span>
            </li>
            {pago.estado === "anulado" ? (
              <li>
                <strong>Validado y anulado</strong>
                <span>{formatMxn(pago.importe_centavos!)}</span>
              </li>
            ) : null}
            {pago.estado === "validado" ? (
              <>
                <li>
                  <strong>Validado</strong>
                  <span>{formatMxn(pago.importe_centavos!)}</span>
                </li>
                <li>
                  <strong>Aplicado</strong>
                  <span>{formatMxn(pago.aplicado)}</span>
                </li>
                {pago.devuelto > 0 ? (
                  <li>
                    <strong>Devuelto</strong>
                    <span>{formatMxn(pago.devuelto)}</span>
                  </li>
                ) : null}
                <li>
                  <strong>Saldo a favor</strong>
                  <span>{formatMxn(disponible)}</span>
                </li>
              </>
            ) : null}
          </ul>
          {pago.estado === "validado" && !esNota && puedeGestionar && (!enCuenta || (disponible > 0 && pendientes.length > 0)) ? (
            <p className="admin-fact">
              {disponible > 0 && pendientes.length > 0 ? (
                <>Hay saldo a favor y cargos pendientes. <a href="#pago-aplicar">Aplicar a un cargo</a>. </>
              ) : null}
              {!enCuenta ? <>Falta <a href="#pago-caja">registrar en caja o banco</a>.</> : null}
            </p>
          ) : null}
          <p className="document-file">
            {pago.nombre_original ? (
              <a href={`/comprobantes/${pago.id}`} target="_blank" rel="noopener">
                Comprobante: {pago.nombre_original}
              </a>
            ) : (
              <span>{esNota ? `Motivo: ${pago.referencia ?? ""}` : "Sin comprobante en la plataforma."}</span>
            )}
            {pago.recibo_numero !== null ? (
              <a href={`/recibos/${pago.id}`} target="_blank" rel="noopener">
                {esNota ? "Ver la nota" : "Recibo"} {numeroRecibo(pago.recibo_numero)}
              </a>
            ) : null}
          </p>
          {pago.estado === "anulado" ? (
            <div className="document-observation pago-anulado-nota">
              <p>
                <strong>Anulado el {formatearFecha(pago.anulado_en!)}:</strong> {pago.motivo_anulacion}
              </p>
              <p>
                El recibo conserva su número y queda marcado como anulado. El pago no cuenta como saldo a favor ni en los reportes.
                {movimientoAnulado ? (
                  <>
                    {" "}
                    Su ingreso en {movimientoAnulado.cuenta} se revirtió.{" "}
                    <Link href={`/admin/caja-bancos/movimientos/${movimientoAnulado.id}`}>Ver el movimiento</Link>
                  </>
                ) : null}
              </p>
            </div>
          ) : null}
          {pago.estado === "observado" ? (
            <p className="document-observation">
              <strong>Corrección pedida:</strong> {pago.observacion}
            </p>
          ) : null}
          {confirmacion ? (
            <div className="document-observation">
              <p>
                <strong>Confirmado como pago distinto:</strong> {confirmacion.motivo}
              </p>
              <p>
                Comparado con{" "}
                {confirmacion.coincide_con.map((otro, i) => (
                  <span key={otro}>
                    {i > 0 ? ", " : ""}
                    <Link href={`/admin/pagos/${otro}`}>{confirmacion.coincide_con.length > 1 ? `pago ${i + 1}` : "el pago parecido"}</Link>
                  </span>
                ))}{" "}
                el {formatearFecha(confirmacion.confirmado_en)}.
              </p>
            </div>
          ) : null}
        </section>


        {pago.estado === "validado" && puedeGestionar ? (
          <section className="admin-card" aria-labelledby="pago-aplicar">
            <h2 id="pago-aplicar">Aplicar a un cargo</h2>
            {disponible === 0 ? (
              <p className="empty-note">El pago está aplicado por completo.</p>
            ) : pendientes.length === 0 ? (
              <p className="empty-note">{pago.familia} no tiene cargos pendientes. El importe queda como saldo a favor.</p>
            ) : (
              <FormularioAccion accion={aplicarPago.bind(null, pago.id)} boton="Aplicar" enviando="Aplicando…" etiqueta="Aplicar pago" limpiarAlGuardar>
                <input type="hidden" name="clave" value={randomUUID()} />
                <div className="field">
                  <label htmlFor="aplicar-cargo">Cargo</label>
                  <select id="aplicar-cargo" name="cargo" required defaultValue={pendientes.length === 1 ? pendientes[0].id : ""}>
                    <option value="" disabled>
                      Elige un cargo pendiente
                    </option>
                    {pendientes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.origen !== "academia"
                          ? c.plan_nombre
                          : `${nombreAlumno.get(c.alumno_id ?? "")} · ${c.plan_nombre} · ${describirPeriodo(c.periodo_desde, c.periodo_hasta)}`}{" "}
                        · pendiente{" "}
                        {formatMxn(saldoCargo(c, c.aplicado))}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="aplicar-importe">Importe a aplicar</label>
                  <input id="aplicar-importe" name="importe" inputMode="decimal" required autoComplete="off" />
                  <span className="field-help">Disponible: {formatMxn(disponible)}. Puedes aplicar una parte y dejar el resto a favor.</span>
                </div>
              </FormularioAccion>
            )}
          </section>
        ) : null}

        {pago.estado === "validado" && !esNota ? (
          <section className="admin-card" aria-labelledby="pago-caja">
            <h2 id="pago-caja">Caja o banco</h2>
            {enCuenta ? (
              <p className="admin-fact">
                Registrado en <strong>{enCuenta.cuenta}</strong> el {formatearDia(enCuenta.fecha)} por {formatMxn(enCuenta.importe_centavos)}.{" "}
                <Link href={`/admin/caja-bancos/movimientos/${enCuenta.id}`}>Ver el movimiento</Link>
              </p>
            ) : !puedeGestionar ? (
              <p className="empty-note">Todavía no se registra en caja o banco.</p>
            ) : destinos.length === 0 ? (
              <p className="empty-note">Crea una {pago.medio === "efectivo" ? "caja" : "cuenta bancaria"} en Caja y bancos para registrar este pago.</p>
            ) : (
              <>
                <p className="admin-fact">El pago entra una sola vez por su importe validado, aunque se aplique a varios cargos.</p>
                <FormularioAccion accion={registrarPagoEnCuenta.bind(null, pago.fecha_pago)} boton="Registrar en la cuenta" enviando="Registrando…" etiqueta="Registrar pago en caja o banco">
                  <input type="hidden" name="clave" value={randomUUID()} />
                  <input type="hidden" name="pago" value={pago.id} />
                  <div className="field-pair">
                    <div className="field">
                      <label htmlFor="caja-cuenta">Cuenta</label>
                      <select id="caja-cuenta" name="cuenta" defaultValue={destinos[0].id}>
                        {destinos.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="caja-fecha">Fecha</label>
                      <input id="caja-fecha" name="fecha" type="date" min={pago.fecha_pago} max={hoyEnMexicoIso()} defaultValue={pago.fecha_pago} required />
                    </div>
                  </div>
                </FormularioAccion>
              </>
            )}
          </section>
        ) : null}

        {pago.estado === "validado" && !esNota && puedeGestionar && disponible > 0 ? (
          <section className="admin-card" aria-labelledby="pago-devolver">
            <h2 id="pago-devolver">Devolver dinero</h2>
            {abiertas.length === 0 ? (
              <p className="empty-note">Crea una cuenta en Caja y bancos para registrar la salida.</p>
            ) : (
              <details className="admin-details">
                <summary>Devolver saldo a favor ({formatMxn(disponible)})</summary>
                <FormularioAccion accion={devolverDinero.bind(null, pago.id)} boton="Registrar devolución" enviando="Registrando…" etiqueta="Devolver dinero" limpiarAlGuardar>
                  <input type="hidden" name="clave" value={randomUUID()} />
                  <div className="field-pair">
                    <div className="field">
                      <label htmlFor="devolver-importe">Importe</label>
                      <input id="devolver-importe" name="importe" inputMode="decimal" autoComplete="off" required />
                    </div>
                    <div className="field">
                      <label htmlFor="devolver-fecha">Fecha</label>
                      <input id="devolver-fecha" name="fecha" type="date" min={pago.fecha_pago} max={hoyEnMexicoIso()} defaultValue={hoyEnMexicoIso()} required />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="devolver-cuenta">Sale de</label>
                    <select id="devolver-cuenta" name="cuenta" required defaultValue={destinos[0]?.id ?? ""}>
                      <option value="" disabled>
                        Elige la cuenta
                      </option>
                      {abiertas.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="devolver-motivo">Motivo</label>
                    <input id="devolver-motivo" name="motivo" maxLength={maximoMotivo} required autoComplete="off" />
                  </div>
                </FormularioAccion>
              </details>
            )}
          </section>
        ) : null}

        {devoluciones.length > 0 ? (
          <section className="admin-card admin-card-wide" aria-labelledby="pago-devoluciones">
            <h2 id="pago-devoluciones">Devoluciones</h2>
            <ul className="admin-history acuerdos-lista" aria-label="Devoluciones del pago">
              {devoluciones.map((d) => (
                <li key={d.id}>
                  <div>
                    <strong>
                      {formatMxn(d.importe_centavos)} · {formatearDia(d.fecha)}
                      {d.anulada_en ? <span className="estado-tag" data-tono="peligro">Anulada</span> : null}
                    </strong>
                    <span className="acuerdo-detalle">
                      {d.motivo}
                      {d.motivo_anulacion ? ` · Anulada: ${d.motivo_anulacion}` : ""}
                      {" · "}
                      <Link href={`/admin/caja-bancos/movimientos/${d.movimiento_id}`}>Ver el movimiento</Link>
                    </span>
                  </div>
                  {!d.anulada_en && puedeGestionar ? (
                    <details className="admin-details">
                      <summary>Anular</summary>
                      <FormularioAccion
                        accion={anularDevolucion.bind(null, d.id)}
                        boton="Anular devolución"
                        enviando="Anulando…"
                        variante="secundario"
                        etiqueta={`Anular devolución de ${formatMxn(d.importe_centavos)}`}
                        className="admin-inline"
                      >
                        <input type="hidden" name="clave" value={randomUUID()} />
                        <div className="field field-grow">
                          <label htmlFor={`devolucion-${d.id}`}>Motivo</label>
                          <input id={`devolucion-${d.id}`} name="motivo" maxLength={maximoMotivo} required />
                        </div>
                      </FormularioAccion>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {efectos ? (
          <section className="admin-card admin-card-wide" aria-labelledby="pago-anular">
            <h2 id="pago-anular">Anular la validación</h2>
            <details className="admin-details">
              <summary>{esNota ? "Anular esta nota de crédito" : "Anular este pago por error de validación"}</summary>
              <p className="admin-fact">
                Anula solo si el pago se validó por error: el dinero no llegó, era de otra cuenta o se validó dos veces. Si hay que devolver dinero
                que sí llegó, no lo anules: usa «Devolver dinero».
              </p>
              <h3 className="section-title">Qué va a pasar</h3>
              <ul className="admin-history" aria-label="Efectos de la anulación">
                {efectos.aplicaciones.length === 0 ? (
                  <li>
                    <strong>No está aplicado a ningún cargo</strong>
                    <span>Sin cambios en cargos</span>
                  </li>
                ) : (
                  efectos.aplicaciones.map((a) => (
                    <li key={a.id}>
                      <strong>
                        Se reabre {formatMxn(a.importe_centavos)} de {a.alumno} · {a.plan} · {describirPeriodo(a.periodo_desde, a.periodo_hasta)}
                      </strong>
                      <span>Quedará pendiente {formatMxn(a.cargo_pendiente_despues)}</span>
                    </li>
                  ))
                )}
                <li>
                  <strong>
                    {efectos.caja_estado === "vigente" && efectos.caja
                      ? `Se revierte el ingreso de ${formatMxn(efectos.caja.importe_centavos)} en ${efectos.caja.cuenta} del ${formatearDia(efectos.caja.fecha)}`
                      : efectos.caja_estado === "revertido"
                        ? "El ingreso en caja o banco ya estaba revertido: no se registra otro movimiento"
                        : "El pago no se registró en caja ni banco: no se registra ningún movimiento"}
                  </strong>
                  <span>{efectos.caja?.archivada ? "Restaura la cuenta antes de anular" : ""}</span>
                </li>
                <li>
                  <strong>Saldo a favor que deja de existir</strong>
                  <span>{formatMxn(efectos.saldo_a_favor_centavos)}</span>
                </li>
              </ul>
              <p className="admin-fact">
                El recibo {numeroRecibo(pago.recibo_numero!)} quedará marcado como anulado, y lo que se reabre seguirá pendiente hasta que la cuenta
                pague.
              </p>
              <FormularioAccion accion={anularPago.bind(null, pago.id)} boton="Anular pago" enviando="Anulando…" etiqueta="Anular pago">
                <input type="hidden" name="clave" value={randomUUID()} />
                <div className="field">
                  <label htmlFor="anular-motivo">Motivo de la anulación</label>
                  <textarea id="anular-motivo" name="motivo" rows={2} maxLength={maximoMotivo} required />
                </div>
                <label className="choice">
                  <input type="checkbox" name="confirmo" value="si" required />
                  Confirmo que este pago se validó por error y no es una devolución
                </label>
              </FormularioAccion>
            </details>
          </section>
        ) : null}

        {pago.aplicaciones.length > 0 ? (
          <section className="admin-card admin-card-wide" aria-labelledby="pago-movimientos">
            <h2 id="pago-movimientos">Aplicaciones</h2>
            <p className="admin-fact">Si corriges una aplicación, el importe vuelve a quedar disponible en el pago y ambas quedan en el historial.</p>
            <ol className="admin-history acuerdos-lista" aria-label="Aplicaciones del pago">
              {pago.aplicaciones.map((a) => {
                const alumno = a.cargo?.alumno ? `${a.cargo.alumno.nombres} ${a.cargo.alumno.apellidos}` : "Alumno";
                // Los cargos de tienda no tienen alumno: su concepto ya dice el pedido.
                const destino = !a.cargo
                  ? alumno
                  : a.cargo.alumno
                    ? `${alumno} · ${a.cargo.plan_nombre} · ${describirPeriodo(a.cargo.periodo_desde, a.cargo.periodo_hasta)}`
                    : a.cargo.plan_nombre;
                const esCorreccion = a.corrige_id !== null;
                return (
                  <li key={a.id}>
                    <div>
                      <strong>
                        {esCorreccion && a.origen !== "anulacion" ? "Corrección" : textoOrigenAplicacion[a.origen]}: {formatMxn(a.importe_centavos)} · {destino}
                      </strong>
                      <span className="acuerdo-detalle">
                        {formatearFecha(a.creado_en)}
                        {a.motivo ? ` · Motivo: ${a.motivo}` : ""}
                        {!esCorreccion && corregidas.has(a.id) ? " · Corregida" : ""}
                      </span>
                    </div>
                    {!esCorreccion && !corregidas.has(a.id) && pago.estado === "validado" && puedeGestionar ? (
                      <details className="admin-details">
                        <summary>Corregir</summary>
                        <FormularioAccion
                          accion={corregirAplicacion.bind(null, a.id, pago.id)}
                          boton="Registrar corrección"
                          enviando="Corrigiendo…"
                          variante="secundario"
                          etiqueta={`Corregir aplicación de ${formatMxn(a.importe_centavos)}`}
                          className="admin-inline"
                        >
                          <input type="hidden" name="clave" value={randomUUID()} />
                          <div className="field field-grow">
                            <label htmlFor={`corregir-${a.id}`}>Motivo de la corrección</label>
                            <input id={`corregir-${a.id}`} name="motivo" maxLength={maximoMotivo} required />
                          </div>
                        </FormularioAccion>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}
      </div>
    </main>
  );
}
