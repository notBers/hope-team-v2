import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { exigirArea } from "../../../../../modules/areas/areas";
import { asignarMecanico } from "../../../../../modules/taller/acciones";
import { detalleVoucher, listarMecanicos } from "../../../../../modules/taller/datos";
import { EditorPresupuesto } from "../../../../../modules/taller/editor-presupuesto";
import {
  abierto,
  atrasado,
  fichaBici,
  formatearDiaCorto,
  nombreBici,
  numeroVoucher,
  presupuestoAprobado,
  presupuestoBase,
  presupuestoEnviado,
  puedePresupuestar,
  siguientePaso,
  textoPresupuesto,
  textoTipoTrabajo,
} from "../../../../../modules/taller/estados";
import { Cancelacion, CambiarEtapa, Entrega, NotaDeAvance, RespuestaEnMostrador } from "../../../../../modules/taller/formularios";
import { FotosTrabajo } from "../../../../../modules/taller/fotos";
import { Historial } from "../../../../../modules/taller/historial";
import { CambioDePresupuesto, Desglose } from "../../../../../modules/taller/presupuesto";
import { SubirFotos } from "../../../../../modules/taller/subir-fotos";
import { Tramo } from "../../../../../modules/taller/tramo";
import { hoyEnMexicoIso } from "../../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Voucher" };

export default async function FichaPage({ params }: PageProps<"/admin/taller/[id]">) {
  const { id } = await params;
  const { supabase, puedeGestionar } = await exigirArea(`/admin/taller/${id}`, "taller");
  const v = await detalleVoucher(supabase, id);
  if (!v || v.acceso !== "admin") notFound();
  const [mecanicos, { data: cuenta }] = await Promise.all([
    listarMecanicos(supabase),
    supabase.from("familias").select("externa").eq("id", v.familia_id).maybeSingle(),
  ]);

  const hoy = hoyEnMexicoIso();
  const paso = siguientePaso(v, "admin");
  const enviado = presupuestoEnviado(v.presupuestos);
  const aprobado = presupuestoAprobado(v.presupuestos);
  const base = presupuestoBase(v.presupuestos);
  const anteriores = v.presupuestos.filter((p) => p.id !== base?.id && p.id !== aprobado?.id);
  const dinero = v.dinero;
  const debe = dinero?.pendiente_centavos ?? 0;
  const editable = puedeGestionar && puedePresupuestar(v.estado);
  const vivo = abierto(v.estado);

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/taller">
        Taller
      </Link>
      <header className="encabezado">
        <div>
          <h1>
            <span className="tll-h1-numero cifra">{numeroVoucher(v.numero)}</span> {v.titulo}
          </h1>
          <p className="muted">
            {nombreBici(v.bicicleta)} · <Link className="enlace" href={`/admin/familias/${v.familia_id}`}>{v.cliente}</Link>
            {cuenta?.externa ? " · Cliente externo" : ""}
            {v.alumno ? ` · ${v.alumno}` : ""}
          </p>
        </div>
      </header>

      <Tramo estado={v.estado} />

      <div className="tll-ficha">
        <div className="tll-columna">
          <section className="tll-siguiente" aria-labelledby="siguiente" data-paso={paso.paso}>
            <h2 id="siguiente">{paso.titulo}</h2>
            <p>{v.estado === "cancelado" ? v.motivo_cancelacion : v.estado === "entregado" ? `Recibió ${v.entregado_a}. ${paso.detalle}` : paso.detalle}</p>
            {!puedeGestionar ? <p className="muted">Tu cuenta solo puede consultar.</p> : null}
            {puedeGestionar ? (
              <div className="tll-siguiente-acciones">
                {v.estado === "solicitado" ? <CambiarEtapa v={v} a="en_revision" boton="Abrir revisión" /> : null}
                {paso.paso === "presupuestar" ? (
                  <a className="primary-action admin-button" href="#presupuesto">
                    Ir al presupuesto
                  </a>
                ) : null}
                {enviado ? <RespuestaEnMostrador id={v.id} presupuesto={enviado} /> : null}
                {v.estado === "aprobado" && !enviado ? <CambiarEtapa v={v} a="en_proceso" boton="Empezar trabajo" /> : null}
                {v.estado === "en_proceso" && !enviado ? <CambiarEtapa v={v} a="listo" boton="Marcar como lista" mensaje={{ etiqueta: "Mensaje para el cliente (opcional)" }} /> : null}
                {v.estado === "listo" ? (
                  <>
                    <Entrega v={v} pendiente={debe} cliente={v.cliente} />
                    <details>
                      <summary>Regresar al taller</summary>
                      <CambiarEtapa v={v} a="en_proceso" boton="Regresar a trabajo" secundario mensaje={{ etiqueta: "Por qué vuelve" }} />
                    </details>
                  </>
                ) : null}
                {debe > 0 ? (
                  <Link className="secondary-action admin-button" href={`/admin/pagos/cobrar?familia=${v.familia_id}`}>
                    Cobrar {formatMxn(debe)}
                  </Link>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="tll-bloque" id="presupuesto" aria-labelledby="presupuesto-titulo">
            <div className="tll-bloque-cabeza">
              <h2 id="presupuesto-titulo">Diagnóstico y presupuesto</h2>
              {base ? (
                <span className="estado-tag" data-tono={base.estado === "aprobado" ? "ok" : base.estado === "enviado" ? "oro" : base.estado === "rechazado" ? "peligro" : "acero"}>
                  {textoPresupuesto[base.estado]}
                </span>
              ) : null}
            </div>
            {base?.estado === "rechazado" && base.motivo_respuesta ? <p className="aviso-alerta">El cliente respondió: {base.motivo_respuesta}</p> : null}
            {enviado && aprobado ? (
              <>
                <p className="muted">Cambio propuesto frente a lo aprobado.</p>
                <CambioDePresupuesto aprobado={aprobado} propuesto={enviado} />
              </>
            ) : null}
            {editable ? (
              <>
                {base?.estado === "enviado" ? <p className="aviso-alerta">Este presupuesto espera respuesta. Si guardas otra versión, la anterior queda sin efecto.</p> : null}
                <details className="tll-editar" open={!base || base.estado === "borrador" || base.estado === "rechazado" || undefined}>
                  <summary>{base ? "Editar presupuesto" : "Escribir diagnóstico"}</summary>
                  <EditorPresupuesto
                    key={base?.id ?? "nuevo"}
                    voucherId={v.id}
                    version={v.version}
                    clave={randomUUID()}
                    diagnostico={base?.diagnostico ?? ""}
                    nota={base?.nota ?? ""}
                    lineas={base?.lineas ?? []}
                    esCambio={aprobado !== null}
                  />
                </details>
              </>
            ) : null}
            {base && !(enviado && aprobado) ? (
              <>
                <p className="tll-diagnostico">{base.diagnostico}</p>
                {base.nota ? <p className="muted">Nota: {base.nota}</p> : null}
                <Desglose presupuesto={base} />
                {base.estado === "aprobado" && base.motivo_respuesta ? <p className="muted">{base.motivo_respuesta}</p> : null}
              </>
            ) : null}
            {!base && !editable ? <p className="muted">{v.estado === "solicitado" ? "Abre la revisión para diagnosticar." : "Sin presupuesto."}</p> : null}
            {anteriores.length > 0 ? (
              <details>
                <summary>Versiones anteriores ({anteriores.length})</summary>
                {anteriores.map((p) => (
                  <div key={p.id} className="tll-version">
                    <p>
                      Versión {p.numero} · {textoPresupuesto[p.estado]} · {formatMxn(p.total_centavos)}
                    </p>
                    <Desglose presupuesto={p} />
                  </div>
                ))}
              </details>
            ) : null}
          </section>

          <section className="tll-bloque" aria-labelledby="fotos-titulo">
            <h2 id="fotos-titulo">Fotos</h2>
            <FotosTrabajo fotos={v.fotos} />
            {puedeGestionar && v.estado !== "cancelado" ? (
              <SubirFotos
                voucherId={v.id}
                momentos={["recepcion", "diagnostico", "trabajo", "entrega"]}
                inicial={v.estado === "listo" || v.estado === "entregado" ? "entrega" : v.estado === "en_proceso" || v.estado === "aprobado" ? "trabajo" : v.estado === "solicitado" ? "recepcion" : "diagnostico"}
              />
            ) : null}
          </section>

          <section className="tll-bloque" aria-labelledby="historial-titulo">
            <h2 id="historial-titulo">Historial</h2>
            <Historial eventos={v.eventos} rol="admin" />
            {puedeGestionar && vivo ? <NotaDeAvance id={v.id} /> : null}
          </section>
        </div>

        <aside className="tll-lado">
          <section aria-labelledby="pedido-titulo">
            <h2 id="pedido-titulo">Lo que pidió</h2>
            <p className="tll-descripcion">{v.descripcion}</p>
            <dl className="tll-datos">
              <div>
                <dt>Tipo</dt>
                <dd>{textoTipoTrabajo[v.tipo] ?? v.tipo}</dd>
              </div>
              {v.fecha_deseada ? (
                <div>
                  <dt>La quiere para</dt>
                  <dd>{formatearDiaCorto(v.fecha_deseada)}</dd>
                </div>
              ) : null}
              {v.bicicleta ? (
                <div>
                  <dt>Bici</dt>
                  <dd>
                    {fichaBici(v.bicicleta)}
                    {v.bicicleta.serie ? <span className="muted"> · Serie {v.bicicleta.serie}</span> : null}
                    {v.bicicleta.notas ? <span className="muted tll-nota-bici">{v.bicicleta.notas}</span> : null}
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>

          <section aria-labelledby="asignacion-titulo">
            <h2 id="asignacion-titulo">Asignación</h2>
            {atrasado(v, hoy) ? <p className="aviso-alerta">Atrasada: se prometió para {formatearDiaCorto(v.prometido_para!)}.</p> : null}
            {puedeGestionar && vivo ? (
              <FormularioAccion key={v.version} accion={asignarMecanico.bind(null, v.id)} boton="Guardar" enviando="Guardando…" variante="secundario" etiqueta="Asignación">
                <input type="hidden" name="version" value={v.version} />
                <div className="field">
                  <label htmlFor="mecanico">Mecánico</label>
                  <select id="mecanico" name="mecanico" defaultValue={v.mecanico_id ?? ""}>
                    <option value="">Sin asignar</option>
                    {mecanicos.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre}
                        {m.puede_cotizar ? " · cotiza" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="prometido">Fecha prometida</label>
                  <input id="prometido" name="prometido" type="date" defaultValue={v.prometido_para ?? ""} />
                </div>
              </FormularioAccion>
            ) : (
              <dl className="tll-datos">
                <div>
                  <dt>Mecánico</dt>
                  <dd>{v.mecanico ?? "Sin asignar"}</dd>
                </div>
                <div>
                  <dt>Prometida</dt>
                  <dd>{v.prometido_para ? formatearDiaCorto(v.prometido_para) : "Sin fecha"}</dd>
                </div>
              </dl>
            )}
          </section>

          <section aria-labelledby="cargo-titulo">
            <h2 id="cargo-titulo">Cargo y pagos</h2>
            {dinero?.cargo_id ? (
              <>
                <dl className="tll-cuenta">
                  <div>
                    <dt>Total</dt>
                    <dd className="cifra">{formatMxn(dinero.total_centavos ?? 0)}</dd>
                  </div>
                  <div>
                    <dt>Pagado</dt>
                    <dd className="cifra">{formatMxn(dinero.pagado_centavos)}</dd>
                  </div>
                  <div className="tll-cuenta-saldo">
                    <dt>Pendiente</dt>
                    <dd className="cifra">{formatMxn(debe)}</dd>
                  </div>
                </dl>
                {dinero.vence_el && debe > 0 ? <p className="muted">Vence {formatearDiaCorto(dinero.vence_el)}.</p> : null}
                {dinero.en_revision ? <p className="aviso-alerta">Hay un comprobante por revisar.</p> : null}
                <div className="tll-enlaces">
                  {debe > 0 ? <Link className="enlace" href={`/admin/pagos/cobrar?familia=${v.familia_id}`}>Registrar cobro</Link> : null}
                  <Link className="enlace" href={`/admin/familias/${v.familia_id}/cuenta`}>Ver el cargo en la cuenta</Link>
                </div>
              </>
            ) : (
              <p className="muted">
                {v.estado === "cancelado" ? "Sin cargo." : "El cargo se crea cuando el cliente aprueba el presupuesto."}
              </p>
            )}
          </section>

          {puedeGestionar && vivo ? <Cancelacion id={v.id} quien="admin" pagado={dinero?.pagado_centavos ?? 0} /> : null}
        </aside>
      </div>
    </main>
  );
}
