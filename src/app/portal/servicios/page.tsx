import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { FormularioAccion } from "../../../modules/academia/admin/formulario-accion";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { hoyEnMexicoIso } from "../../../modules/finanzas/planes/vigencia";
import { cancelarSolicitud, solicitarServicio } from "../../../modules/servicios/acciones";
import { catalogo, solicitudesDeCuentas, type Servicio } from "../../../modules/servicios/datos";
import { esRecurrente, imagenServicio, textoPeriodicidad, textoSolicitud, tonoSolicitud } from "../../../modules/servicios/reglas";
import { listarCuentasPropias, listarRiders, type Cuenta, type Rider } from "../../../modules/taller/datos";
import { formatearDiaCorto, formatearMomento } from "../../../modules/taller/estados";
import { formatMxn } from "../../../shared/format-mxn";

export const metadata: Metadata = { title: "Servicios" };

function Solicitar({ s, cuentas, riders }: { s: Servicio; cuentas: Cuenta[]; riders: Rider[] }) {
  const recurrente = esRecurrente(s.periodicidad);
  const nombreCuenta = new Map(cuentas.map((c) => [c.id, c.nombre]));
  return (
    <details>
      <summary>Solicitar</summary>
      {recurrente && riders.length === 0 ? (
        <p className="muted">Este servicio es para un rider inscrito y tu cuenta todavía no tiene ninguno.</p>
      ) : (
        <FormularioAccion accion={solicitarServicio.bind(null, recurrente)} boton="Enviar solicitud" enviando="Enviando…" limpiarAlGuardar etiqueta={`Solicitar ${s.nombre}`}>
          <input type="hidden" name="plan" value={s.id} />
          <input type="hidden" name="clave" value={randomUUID()} />
          {cuentas.length === 1 ? (
            <input type="hidden" name="familia" value={cuentas[0].id} />
          ) : (
            <div className="field">
              <label htmlFor={`familia-${s.id}`}>Cuenta</label>
              <select id={`familia-${s.id}`} name="familia">
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}
          {riders.length > 0 ? (
            <div className="field">
              <label htmlFor={`alumno-${s.id}`}>Para quién{recurrente ? "" : " (opcional)"}</label>
              <select id={`alumno-${s.id}`} name="alumno" defaultValue={riders.length === 1 ? riders[0].id : ""}>
                <option value="">Sin especificar</option>
                {riders.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombre}
                    {cuentas.length > 1 ? ` (${nombreCuenta.get(r.familia_id)})` : ""}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="tll-campos">
            {recurrente ? null : (
              <div className="field">
                <label htmlFor={`cantidad-${s.id}`}>Cantidad</label>
                <input id={`cantidad-${s.id}`} name="cantidad" type="number" inputMode="numeric" min={1} max={20} defaultValue={1} />
              </div>
            )}
            <div className="field">
              <label htmlFor={`fecha-${s.id}`}>{recurrente ? "Desde cuándo" : "Para qué día"} (opcional)</label>
              <input id={`fecha-${s.id}`} name="fecha" type="date" min={hoyEnMexicoIso()} />
            </div>
          </div>
          <div className="field">
            <label htmlFor={`nota-${s.id}`}>Nota (opcional)</label>
            <textarea id={`nota-${s.id}`} name="nota" rows={2} maxLength={500} />
          </div>
          <p className="field-help">
            {s.modo === "voucher"
              ? "Se abre un trabajo en el taller y ahí te llega el presupuesto."
              : s.modo === "directo" && !recurrente
                ? "Al enviarla se agrega el cargo a tu cuenta."
                : "La revisan antes de cobrarte."}
          </p>
        </FormularioAccion>
      )}
    </details>
  );
}

export default async function ServiciosPage() {
  const { supabase } = await exigirSesionFamiliar("/portal/servicios");
  const cuentas = await listarCuentasPropias(supabase);
  const ids = cuentas.map((c) => c.id);
  const [servicios, solicitudes, riders] = await Promise.all([catalogo(supabase), solicitudesDeCuentas(supabase, ids), listarRiders(supabase, ids)]);
  const areas = [...new Map(servicios.map((s) => [s.area_id, s.area]))];

  return (
    <main className="shell admin-page">
      <h1>Servicios</h1>

      {servicios.length === 0 ? (
        <div className="vacio">
          <h2>No hay servicios disponibles</h2>
          <p>Cuando Hope Team publique alguno, podrás pedirlo desde aquí.</p>
        </div>
      ) : (
        areas.map(([areaId, area]) => (
          <section key={areaId} className="tll-bloque" aria-labelledby={`area-${areaId}`}>
            <h2 id={`area-${areaId}`}>{area}</h2>
            <ul className="tll-catalogo">
              {servicios
                .filter((s) => s.area_id === areaId)
                .map((s) => (
                  <li key={s.id}>
                    <Image src={imagenServicio(s.nombre)} alt="" width={480} height={270} sizes="(max-width: 640px) 100vw, 360px" />
                    <h3>{s.nombre}</h3>
                    {s.descripcion ? <p className="muted">{s.descripcion}</p> : null}
                    <p className="tll-precio cifra">
                      {s.modo === "voucher" || s.tarifa_centavos === null ? "Se cotiza en el taller" : `${formatMxn(s.tarifa_centavos)} ${textoPeriodicidad(s.periodicidad)}`}
                    </p>
                    {cuentas.length > 0 ? <Solicitar s={s} cuentas={cuentas} riders={riders} /> : null}
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}

      <section className="tll-bloque" aria-labelledby="mis-solicitudes">
        <h2 id="mis-solicitudes">Mis solicitudes</h2>
        {solicitudes.length === 0 ? (
          <p className="muted">Todavía no has pedido ningún servicio.</p>
        ) : (
          <ul className="document-list">
            {solicitudes.map((s) => (
              <li key={s.id} className="document-card">
                <h3>
                  {s.servicio}
                  {s.cantidad > 1 ? ` × ${s.cantidad}` : ""}
                </h3>
                <p className="tll-trabajo-pie">
                  <span className="estado-tag" data-tono={tonoSolicitud[s.estado]}>
                    {textoSolicitud[s.estado]}
                  </span>
                  <span className="muted">Pedida el {formatearMomento(s.creado_en)}</span>
                  {s.fecha_deseada ? <span className="muted">Para {formatearDiaCorto(s.fecha_deseada)}</span> : null}
                  {s.importe_centavos != null ? <span className="cifra">{formatMxn(s.importe_centavos)}</span> : null}
                </p>
                {s.motivo ? <p className="muted">{s.motivo}</p> : null}
                {s.voucher_id ? (
                  <Link className="enlace" href={`/portal/taller/${s.voucher_id}`}>
                    Ver en el taller
                  </Link>
                ) : s.cargo_id ? (
                  <Link className="enlace" href="/portal/pagos">
                    Ver en mi cuenta
                  </Link>
                ) : null}
                {s.estado === "solicitada" ? <FormularioAccion accion={cancelarSolicitud.bind(null, s.id)} boton="Cancelar solicitud" enviando="Cancelando…" variante="secundario" /> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
