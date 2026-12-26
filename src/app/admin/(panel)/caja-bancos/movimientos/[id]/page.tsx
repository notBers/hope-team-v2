import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../../../modules/academia/admin/validacion";
import { leerRetorno } from "../../../../../../modules/academia/admin/listados";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../../../modules/areas/areas";
import { EtiquetaArea } from "../../../../../../modules/areas/selector-area";
import { corregirMovimiento } from "../../../../../../modules/finanzas/caja/acciones";
import {
  estadoMovimiento,
  listarCuentas,
  obtenerMovimiento,
  textoEstadoMovimiento,
  textoTipoMovimiento,
} from "../../../../../../modules/finanzas/caja/datos";
import { maximoConcepto, maximoReferenciaMovimiento } from "../../../../../../modules/finanzas/caja/validacion";
import { centavosATexto } from "../../../../../../modules/finanzas/cobros/validacion";
import { maximoMotivo } from "../../../../../../modules/finanzas/planes/validacion";
import { formatearDia, hoyEnMexicoIso } from "../../../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Movimiento" };

export default async function MovimientoPage({ params, searchParams }: PageProps<"/admin/caja-bancos/movimientos/[id]">) {
  const { id } = await params;
  const { volver } = await searchParams;
  const retorno = leerRetorno(typeof volver === "string" ? volver : undefined);
  const { supabase, areas } = await exigirArea(`/admin/caja-bancos/movimientos/${id}`);
  if (!esUuid(id)) notFound();
  const encontrado = await obtenerMovimiento(supabase, id);
  if (!encontrado) notFound();
  const { movimiento: m, relacionados } = encontrado;
  // El área es la del movimiento, no la del menú.
  const area = areas.find((a) => a.id === m.area_id);
  if (!area) notFound();
  const cuentas = await listarCuentas(supabase, area.id);
  const revertidos = new Set(relacionados.map((r) => r.revierte_id).filter((v): v is string => v !== null));
  const estado = estadoMovimiento(m, revertidos);
  const corregible = area.nivel === "gestion" && (estado === "vigente" || estado === "reemplazo");
  const cuentaArchivada = cuentas.some((c) => c.id === m.cuenta_id && c.archivado_en !== null);
  const esPago = m.pago_id !== null;
  const hoy = hoyEnMexicoIso();
  const destinos = cuentas.filter((c) => c.archivado_en === null);
  const importe = Math.abs(m.importe_centavos);

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={retorno?.href ?? "/admin/caja-bancos"}>
        {retorno?.texto ?? "Volver a caja y bancos"}
      </Link>
      <div className="admin-heading">
        <div>
          <h1>
            {m.concepto} · {formatMxn(m.importe_centavos)}
          </h1>
          <EtiquetaArea area={area} />
          <p className="admin-lead">
            {textoTipoMovimiento[m.tipo]} en {m.cuenta} del {formatearDia(m.fecha)}
            <span className="status-tag">{textoEstadoMovimiento[estado]}</span>
          </p>
        </div>
      </div>

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="movimiento-datos">
          <h2 id="movimiento-datos">Datos</h2>
          <ul className="admin-history" aria-label="Datos del movimiento">
            <li>
              <strong>Referencia</strong>
              <span>{m.referencia ?? "Sin referencia"}</span>
            </li>
            <li>
              <strong>Registrado</strong>
              <span>{formatearFecha(m.registrado_en)}</span>
            </li>
            {m.motivo ? (
              <li>
                <strong>Motivo</strong>
                <span>{m.motivo}</span>
              </li>
            ) : null}
          </ul>
          {esPago ? (
            <p className="document-file">
              <Link href={`/admin/pagos/${m.pago_id}`}>Ver el pago</Link>
              <a href={`/recibos/${m.pago_id}`} target="_blank" rel="noopener">
                Ver el recibo
              </a>
            </p>
          ) : null}
        </section>

        {corregible && cuentaArchivada ? (
          <section className="admin-card" aria-labelledby="movimiento-corregir">
            <h2 id="movimiento-corregir">Corregir</h2>
            <p className="admin-fact">Restaura la cuenta original antes de corregir el movimiento.</p>
          </section>
        ) : null}

        {corregible && !cuentaArchivada ? (
          <section className="admin-card" aria-labelledby="movimiento-corregir">
            <h2 id="movimiento-corregir">Corregir</h2>
            <p className="admin-fact">
              Al corregir, este movimiento se compensa con otro igual de signo contrario, en la misma cuenta y fecha; el original no se borra. Si además anotas el dato correcto, se registra como un movimiento nuevo.
            </p>
            <FormularioAccion accion={corregirMovimiento.bind(null, m.id, esPago)} boton="Registrar corrección" enviando="Corrigiendo…" etiqueta="Corregir movimiento">
              <input type="hidden" name="clave" value={randomUUID()} />
              <div className="field">
                <label htmlFor="corregir-motivo">Motivo</label>
                <input id="corregir-motivo" name="motivo" maxLength={maximoMotivo} required autoComplete="off" />
              </div>
              <fieldset className="choice-row">
                <legend>Qué hacer</legend>
                <label className="choice">
                  <input type="radio" name="accion" value="reemplazar" defaultChecked />
                  Revertir y registrar el dato correcto
                </label>
                <label className="choice">
                  <input type="radio" name="accion" value="revertir" />
                  Solo revertir
                </label>
              </fieldset>
              <div className="field-pair">
                <div className="field">
                  <label htmlFor="corregir-cuenta">Cuenta correcta</label>
                  <select id="corregir-cuenta" name="cuenta" defaultValue={destinos.some((c) => c.id === m.cuenta_id) ? m.cuenta_id : destinos[0]?.id}>
                    {destinos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="corregir-fecha">Fecha correcta</label>
                  <input id="corregir-fecha" name="fecha" type="date" max={hoy} defaultValue={m.fecha} />
                </div>
              </div>
              {esPago ? null : (
                <>
                  <div className="field-pair">
                    <div className="field">
                      <label htmlFor="corregir-tipo">Tipo</label>
                      <select id="corregir-tipo" name="tipo" defaultValue={m.tipo}>
                        <option value="gasto">Gasto</option>
                        <option value="ingreso">Ingreso</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="corregir-importe">Importe</label>
                      <input id="corregir-importe" name="importe" inputMode="decimal" defaultValue={centavosATexto(importe)} autoComplete="off" />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="corregir-concepto">Concepto</label>
                    <input id="corregir-concepto" name="concepto" maxLength={maximoConcepto} defaultValue={m.concepto} autoComplete="off" />
                  </div>
                  <div className="field">
                    <label htmlFor="corregir-referencia">Referencia (opcional)</label>
                    <input id="corregir-referencia" name="referencia" maxLength={maximoReferenciaMovimiento} defaultValue={m.referencia ?? ""} autoComplete="off" />
                  </div>
                </>
              )}
            </FormularioAccion>
          </section>
        ) : null}

        <section className="admin-card admin-card-wide" aria-labelledby="movimiento-historial">
          <h2 id="movimiento-historial">Historial</h2>
          <ol className="admin-history acuerdos-lista" aria-label="Historial del movimiento">
            {relacionados.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>
                    {r.id === m.id ? (
                      `${textoEstadoMovimiento[estadoMovimiento(r, revertidos)]}: ${formatMxn(r.importe_centavos)} · ${r.cuenta}`
                    ) : (
                      <Link href={`/admin/caja-bancos/movimientos/${r.id}`}>
                        {textoEstadoMovimiento[estadoMovimiento(r, revertidos)]}: {formatMxn(r.importe_centavos)} · {r.cuenta}
                      </Link>
                    )}
                  </strong>
                  <span className="acuerdo-detalle">
                    {formatearDia(r.fecha)} · registrado {formatearFecha(r.registrado_en)}
                    {r.motivo ? ` · Motivo: ${r.motivo}` : ""}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
