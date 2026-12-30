import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { pausarCola, prepararRecordatorios, procesarCola, reanudarCola, reintentarEnvio } from "../../../../../modules/comunicacion/envios/acciones";
import {
  estadoCola,
  historialEnvios,
  sePuedeReintentar,
  textoEstadoEnvio,
  textoResultado,
  vistaPreviaRecordatorios,
  type Envio,
} from "../../../../../modules/comunicacion/envios/datos";
import { estadosEnvio, filtrandoEnvios, leerFiltrosEnvios, rutaEnvios, type FiltrosEnvios } from "../../../../../modules/comunicacion/envios/filtros";
import { exigirWhatsapp } from "../../../../../modules/whatsapp/activo";
import { exigirArea } from "../../../../../modules/areas/areas";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { esConsultaCanonica, TAMANO_PAGINA, totalPaginas } from "../../../../../shared/listados";
import { formatMxn } from "../../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Cola de envíos" };

const mes = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" });

function asunto(e: Envio) {
  if (e.tipo === "aviso") return e.aviso ?? "Aviso";
  return `Recordatorio de pago de ${e.periodo ? mes.format(new Date(`${e.periodo}T00:00:00Z`)) : "este mes"}`;
}

const textoPlural = { pendiente: "Pendientes", en_curso: "En curso", fallido: "Fallidos", enviado: "Enviados", omitido: "Omitidos" } as const;

function siguiente(e: Envio) {
  if (e.estado !== "pendiente") return null;
  return new Date(e.proximo_intento).getTime() > Date.now() ? `Próximo intento ${formatearFecha(e.proximo_intento)}` : "En espera del próximo lote";
}

export default async function EnviosPage({ searchParams }: PageProps<"/admin/avisos/envios">) {
  // El canal de envíos llega con WhatsApp.
  exigirWhatsapp();
  const { supabase, area, puedeGestionar } = await exigirArea("/admin/avisos/envios");
  const deportiva = area.modulos.includes("academia");
  // La cola, su pausa y el procesamiento pertenecen al área deportiva.
  const operaCola = deportiva && puedeGestionar;
  const parametros = await searchParams;
  const filtros = leerFiltrosEnvios(parametros);
  const actual = rutaEnvios(filtros);
  if (!esConsultaCanonica(parametros, actual)) redirect(actual);
  const [cola, historial, recordatorios] = await Promise.all([
    deportiva ? estadoCola(supabase) : Promise.resolve(null),
    historialEnvios(supabase, filtros, filtros.pagina, TAMANO_PAGINA),
    vistaPreviaRecordatorios(supabase, area.id),
  ]);
  if (historial.filas.length === 0 && historial.total > 0) redirect(rutaEnvios({ ...filtros, pagina: totalPaginas(historial.total) }));
  const cuenta = historial.cola;
  const ruta = (cambios: Partial<FiltrosEnvios>) => rutaEnvios({ ...filtros, ...cambios });
  const filtrando = filtrandoEnvios(filtros);
  const todos = estadosEnvio.reduce((t, e) => t + historial.porEstado[e], 0);
  const nuevos = recordatorios.filter((r) => !r.en_cola).length;

  return (
    <main className="shell admin-page">
      {deportiva ? (
        <Link className="back-link" href="/admin/avisos">
          Volver a avisos
        </Link>
      ) : null}
      <h1>Cola de envíos</h1>
      <p className="admin-lead">
        Aquí ves cada envío de avisos y recordatorios con su resultado. Por ahora el canal es simulado: ningún mensaje sale del portal.
      </p>

      <div className="admin-sections">
        {cola ? (
        <section className="admin-card" aria-labelledby="estado-cola">
          <h2 id="estado-cola">Estado</h2>
          {cola.pausada ? (
            <p className="cola-estado is-pausada" role="status">
              <strong>En pausa</strong>
              {cola.motivo ? ` · ${cola.motivo}` : ""}
              {cola.cambiado_en ? ` · desde ${formatearFecha(cola.cambiado_en)}` : ""}
            </p>
          ) : (
            <p className="cola-estado" role="status">
              <strong>Activa</strong>
            </p>
          )}
          <p className="admin-fact">
            {cuenta.pendiente} pendientes · {cuenta.en_curso} en curso · {cuenta.enviado} enviados · {cuenta.fallido} fallidos · {cuenta.omitido} omitidos
          </p>
          {!operaCola ? null : cola.pausada ? (
            <FormularioAccion accion={reanudarCola} boton="Reanudar cola" enviando="Reanudando…" etiqueta="Reanudar cola" />
          ) : (
            <FormularioAccion accion={pausarCola} boton="Pausar cola" enviando="Pausando…" etiqueta="Pausar cola" variante="secundario" limpiarAlGuardar>
              <div className="field">
                <label htmlFor="cola-motivo">Motivo de la pausa</label>
                <input id="cola-motivo" name="motivo" maxLength={200} required autoComplete="off" />
              </div>
            </FormularioAccion>
          )}
        </section>
        ) : null}

        {operaCola ? (
        <section className="admin-card" aria-labelledby="procesar-cola">
          <h2 id="procesar-cola">Procesar</h2>
          <p className="admin-fact">
            Entrega hasta 20 envíos pendientes. Si uno falla, se vuelve a intentar más tarde, hasta tres veces.
          </p>
          <FormularioAccion accion={procesarCola} boton="Procesar ahora" enviando="Procesando…" etiqueta="Procesar cola" limpiarAlGuardar>
            <label className="choice">
              <input type="checkbox" name="simular_fallo" value="si" /> Simular un fallo del canal en este lote
            </label>
          </FormularioAccion>
        </section>
        ) : null}

        <section className="admin-card admin-card-wide" aria-labelledby="recordatorios">
          <h2 id="recordatorios">Recordatorios de pago · {area.nombre}</h2>
          <p className="admin-fact">
            Se prepara un recordatorio al mes para cada cuenta con saldo pendiente. Antes de entregarlo se vuelve a calcular: si la cuenta ya pagó o envió un comprobante que está en revisión, no se le reclama ese importe.
          </p>
          {recordatorios.length === 0 ? (
            <p className="empty-note">Ninguna cuenta tiene saldo pendiente.</p>
          ) : (
            <table className="admin-table">
              <caption className="sr-only">Cuentas con saldo pendiente</caption>
              <thead>
                <tr>
                  <th scope="col">Cuenta</th>
                  <th scope="col">Pendiente</th>
                  <th scope="col">Cargos</th>
                  <th scope="col">Este mes</th>
                </tr>
              </thead>
              <tbody>
                {recordatorios.map((r) => (
                  <tr key={r.familia_id}>
                    <th scope="row">{r.familia}</th>
                    <td data-etiqueta="Pendiente">{formatMxn(r.pendiente_centavos)}</td>
                    <td data-etiqueta="Cargos">{r.cargos}</td>
                    <td data-etiqueta="Este mes">{r.en_cola ? "Ya en la cola" : "Sin recordatorio"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {puedeGestionar && recordatorios.length > 0 ? (
            <FormularioAccion
              accion={prepararRecordatorios}
              boton={nuevos === 1 ? "Poner en cola 1 recordatorio" : `Poner en cola ${nuevos} recordatorios`}
              enviando="Preparando…"
              etiqueta="Preparar recordatorios"
              deshabilitado={nuevos === 0}
            >
              <input type="hidden" name="area" value={area.id} />
              <input type="hidden" name="familias" value={recordatorios.map((r) => r.familia_id).join(",")} />
            </FormularioAccion>
          ) : null}
        </section>
      </div>

      <section className="admin-block" aria-labelledby="envios">
        <h2 id="envios">Historial de envíos</h2>
        <nav className="admin-tabs" aria-label="Estado de los envíos">
          <Link href={ruta({ estado: null, pagina: 1 })} aria-current={filtros.estado === null ? "page" : undefined}>
            Todos ({todos})
          </Link>
          {estadosEnvio.map((e) => (
            <Link key={e} href={ruta({ estado: e, pagina: 1 })} aria-current={filtros.estado === e ? "page" : undefined}>
              {textoPlural[e]} ({historial.porEstado[e]})
            </Link>
          ))}
        </nav>
        <FormularioBusqueda
          key={actual}
          ruta="/admin/avisos/envios"
          etiqueta="Buscar por cuenta o aviso"
          q={filtros.q}
          ocultos={filtros.estado ? { estado: filtros.estado } : {}}
          restablecer={filtrando ? rutaEnvios({ ...filtros, tipo: null, q: "", desde: null, hasta: null, pagina: 1 }) : null}
        >
          <div className="field">
            <label htmlFor="filtro-tipo">Tipo</label>
            <select id="filtro-tipo" name="tipo" defaultValue={filtros.tipo ?? ""}>
              <option value="">Todos</option>
              <option value="aviso">Avisos</option>
              <option value="recordatorio">Recordatorios</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filtro-desde">En cola desde</label>
            <input id="filtro-desde" name="desde" type="date" defaultValue={filtros.desde ?? ""} />
          </div>
          <div className="field">
            <label htmlFor="filtro-hasta">Hasta</label>
            <input id="filtro-hasta" name="hasta" type="date" defaultValue={filtros.hasta ?? ""} />
          </div>
        </FormularioBusqueda>
        <ResumenResultados total={historial.total} pagina={filtros.pagina} unidad={["envío", "envíos"]} />
        {historial.filas.length === 0 ? (
          <p className="empty-note">{filtrando || filtros.estado ? "Ningún envío coincide con la búsqueda." : "Todavía no hay envíos."}</p>
        ) : (
          <ul className="document-list envio-lista" aria-label="Envíos">
            {historial.filas.map((e) => (
              <li key={e.id} className="admin-card document-card envio">
                <div className="document-heading">
                  <h3>
                    {e.familia} · {asunto(e)}
                  </h3>
                  <span className={`status-tag envio-${e.estado}`}>{textoEstadoEnvio[e.estado]}</span>
                </div>
                <p className="document-file">
                  <span>
                    {e.tipo === "aviso" ? "Aviso" : "Recordatorio"} · intento {e.intentos} de {e.max_intentos} · en cola desde {formatearFecha(e.creado_en)}
                  </span>
                  {siguiente(e) ? <span>{siguiente(e)}</span> : null}
                  {e.ultimo_error && e.estado !== "enviado" ? <span className="aviso-alerta">Último error: {e.ultimo_error}</span> : null}
                </p>
                {e.historial.length > 0 ? (
                  <ol className="envio-intentos" aria-label={`Intentos de ${e.familia}`}>
                    {e.historial.map((i) => (
                      <li key={i.numero}>
                        Intento {i.numero}: {formatearFecha(i.iniciado_en)}
                        {i.resultado ? ` · ${textoResultado[i.resultado]}` : " · en curso"}
                        {i.terminado_en ? ` a las ${formatearFecha(i.terminado_en).split(" ").pop()}` : ""}
                        {i.detalle && i.resultado !== "enviado" ? ` · ${i.detalle}` : ""}
                      </li>
                    ))}
                  </ol>
                ) : null}
                {operaCola && sePuedeReintentar(e) ? (
                  <FormularioAccion
                    accion={reintentarEnvio.bind(null, e.id)}
                    boton="Reintentar ahora"
                    enviando="Preparando…"
                    etiqueta={`Reintentar envío a ${e.familia}`}
                    variante="secundario"
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <Paginacion pagina={filtros.pagina} total={historial.total} enlace={(p) => ruta({ pagina: p })} etiqueta="Páginas de envíos" />
      </section>
    </main>
  );
}
