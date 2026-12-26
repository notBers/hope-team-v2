import type { Metadata } from "next";
import Link from "next/link";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { exigirArea } from "../../../../modules/areas/areas";
import { hoyEnMexicoIso } from "../../../../modules/finanzas/planes/vigencia";
import { resolverSolicitud } from "../../../../modules/servicios/acciones";
import { solicitudesDeArea } from "../../../../modules/servicios/datos";
import { bandejas, esRecurrente, leerBandeja, textoSolicitud, tonoSolicitud } from "../../../../modules/servicios/reglas";
import { formatearDiaCorto, formatearMomento } from "../../../../modules/taller/estados";
import { formatMxn } from "../../../../shared/format-mxn";
import { valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Solicitudes" };

export default async function SolicitudesPage({ searchParams }: PageProps<"/admin/servicios">) {
  const { supabase, area, puedeGestionar } = await exigirArea("/admin/servicios");
  const bandeja = leerBandeja(valor(await searchParams, "ver"));
  const estados = bandejas.find((b) => b.valor === bandeja)!.estados;
  const filas = await solicitudesDeArea(supabase, area.id, estados);

  return (
    <main className="shell admin-page">
      <header className="encabezado">
        <h1>Solicitudes de servicio</h1>
        <Link className="secondary-action admin-button" href="/admin/planes">
          Configurar servicios
        </Link>
      </header>
      <nav className="admin-tabs" aria-label="Solicitudes">
        {bandejas.map((b) => (
          <Link key={b.valor} href={b.valor === "pendientes" ? "/admin/servicios" : `/admin/servicios?ver=${b.valor}`} aria-current={b.valor === bandeja ? "page" : undefined}>
            {b.texto}
          </Link>
        ))}
      </nav>

      {filas.length === 0 ? (
        <div className="vacio">
          <h2>{bandeja === "pendientes" ? "Nada por resolver" : "Sin solicitudes aquí"}</h2>
          <p>{bandeja === "pendientes" ? `Las solicitudes nuevas de ${area.nombre} aparecen aquí.` : "Todavía no hay solicitudes en este estado."}</p>
        </div>
      ) : (
        <ul className="tll-solicitudes">
          {filas.map((s) => (
            <li key={s.id}>
              <div className="tll-solicitud-datos">
                <h2>
                  {s.servicio}
                  {s.cantidad > 1 ? ` × ${s.cantidad}` : ""}
                </h2>
                <p>
                  <Link className="enlace" href={`/admin/familias/${s.familia_id}`}>
                    {s.cuenta}
                  </Link>
                  {s.alumno ? ` · ${s.alumno}` : ""}
                </p>
                <p className="tll-trabajo-pie">
                  <span className="estado-tag" data-tono={tonoSolicitud[s.estado]}>
                    {textoSolicitud[s.estado]}
                  </span>
                  <span className="muted">Pedida el {formatearMomento(s.creado_en)}</span>
                  {s.fecha_deseada ? <span className="muted">Para {formatearDiaCorto(s.fecha_deseada)}</span> : null}
                  {s.importe_centavos != null ? (
                    <span className="cifra">
                      {formatMxn(s.importe_centavos)}
                      {esRecurrente(s.periodicidad) ? " por periodo" : ""}
                    </span>
                  ) : null}
                </p>
                {s.nota ? <p className="muted">“{s.nota}”</p> : null}
                {s.motivo ? <p className="muted">Motivo: {s.motivo}</p> : null}
                {s.voucher_id ? (
                  <Link className="enlace" href={`/admin/taller/${s.voucher_id}`}>
                    Ver voucher
                  </Link>
                ) : null}
              </div>
              {s.estado === "solicitada" && puedeGestionar ? (
                <div className="tll-solicitud-acciones">
                  <FormularioAccion accion={resolverSolicitud.bind(null, s.id, true)} boton="Aprobar" enviando="Aprobando…" etiqueta={`Aprobar ${s.servicio} de ${s.cuenta}`}>
                    {esRecurrente(s.periodicidad) ? (
                      <div className="field">
                        <label htmlFor={`desde-${s.id}`}>Empieza el</label>
                        <input id={`desde-${s.id}`} name="desde" type="date" defaultValue={s.fecha_deseada ?? hoyEnMexicoIso()} />
                      </div>
                    ) : null}
                  </FormularioAccion>
                  <details>
                    <summary>Rechazar</summary>
                    <FormularioAccion accion={resolverSolicitud.bind(null, s.id, false)} boton="Rechazar solicitud" enviando="Rechazando…" variante="secundario" className="tll-peligro">
                      <div className="field">
                        <label htmlFor={`motivo-${s.id}`}>Motivo (lo verá el cliente)</label>
                        <textarea id={`motivo-${s.id}`} name="motivo" rows={2} maxLength={300} />
                      </div>
                    </FormularioAccion>
                  </details>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
