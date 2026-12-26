import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { cancelarEnvio, planificarYProcesar, reintentarEnvio } from "../../../../../modules/whatsapp/acciones";
import { leerHistorial, listarReglas, type FiltrosHistorial } from "../../../../../modules/whatsapp/datos";
import { filtrandoHistorial, leerFiltrosHistorial, rutaHistorial } from "../../../../../modules/whatsapp/filtros";
import { leerConfiguracion } from "../../../../../modules/whatsapp/servidor";
import { formatoMicros } from "../../../../../modules/whatsapp/simulacion";
import { enmascarar } from "../../../../../modules/whatsapp/telefono";
import { estadosEnvio, textoDeMotivo, textoEstadoEnvio, textoProposito } from "../../../../../modules/whatsapp/tipos";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { esConsultaCanonica, TAMANO_PAGINA, totalPaginas } from "../../../../../shared/listados";

export const metadata: Metadata = { title: "Historial de WhatsApp | Administración Leones FC" };

const textoResultado = { aceptado: "aceptado por el canal", transitorio: "error temporal", permanente: "error permanente", ambiguo: "sin respuesta clara", vencido: "sin respuesta (plazo vencido)" } as Record<string, string>;
const textoEstadoMeta = { sent: "enviado", delivered: "entregado", read: "leído", failed: "fallido" } as Record<string, string>;

export default async function HistorialPage({ searchParams }: PageProps<"/admin/whatsapp/historial">) {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/historial");
  const parametros = await searchParams;
  const filtros = leerFiltrosHistorial(parametros);
  const actual = rutaHistorial(filtros);
  if (!esConsultaCanonica(parametros, actual)) redirect(actual);
  const [config, historial, reglas] = await Promise.all([leerConfiguracion(supabase), leerHistorial(supabase, filtros, TAMANO_PAGINA), listarReglas(supabase, false)]);
  if (historial.filas.length === 0 && historial.total > 0) redirect(rutaHistorial({ ...filtros, pagina: totalPaginas(historial.total) }));
  const ruta = (c: Partial<FiltrosHistorial>) => rutaHistorial({ ...filtros, ...c });
  const filtrando = filtrandoHistorial(filtros);
  const todos = estadosEnvio.reduce((t, e) => t + (historial.por_estado[e] ?? 0), 0);

  return (
    <main className="shell admin-page">
      <h1>Historial de envíos</h1>
      <p className="admin-lead">Busca un mensaje para ver si salió, si llegó, cuánto costó o por qué no se envió.</p>
      <SeccionesWhatsApp actual="/admin/whatsapp/historial" modo={config.modo} pausada={config.pausada} />
      <div className="wa-toolbar">
        <FormularioAccion accion={planificarYProcesar} boton="Planificar y procesar ahora" enviando="Procesando…" etiqueta="Planificar y procesar" variante="secundario" />
      </div>
      <nav className="admin-tabs" aria-label="Estado de los envíos">
        <Link href={ruta({ estado: null, pagina: 1 })} aria-current={filtros.estado === null ? "page" : undefined}>
          Todos ({todos})
        </Link>
        {estadosEnvio
          .filter((e) => historial.por_estado[e] || filtros.estado === e)
          .map((e) => (
            <Link key={e} href={ruta({ estado: e, pagina: 1 })} aria-current={filtros.estado === e ? "page" : undefined}>
              {textoEstadoEnvio[e]} ({historial.por_estado[e] ?? 0})
            </Link>
          ))}
      </nav>
      <FormularioBusqueda
        key={actual}
        ruta="/admin/whatsapp/historial"
        etiqueta="Buscar por familia, número o regla"
        q={filtros.q}
        ocultos={filtros.estado ? { estado: filtros.estado } : {}}
        restablecer={filtrando ? rutaHistorial({ ...filtros, proposito: null, regla: null, q: "", desde: null, hasta: null, pagina: 1 }) : null}
      >
        <div className="field">
          <label htmlFor="h-proposito">Propósito</label>
          <select id="h-proposito" name="proposito" defaultValue={filtros.proposito ?? ""}>
            <option value="">Todos</option>
            {(["cobros", "pagos", "agenda", "tienda", "consultas", "prueba"] as const).map((p) => (
              <option key={p} value={p}>
                {textoProposito[p]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="h-regla">Regla</label>
          <select id="h-regla" name="regla" defaultValue={filtros.regla ?? ""}>
            <option value="">Todas</option>
            {reglas.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nombre}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="h-desde">Creado desde</label>
          <input id="h-desde" name="desde" type="date" defaultValue={filtros.desde ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="h-hasta">Hasta</label>
          <input id="h-hasta" name="hasta" type="date" defaultValue={filtros.hasta ?? ""} />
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
                  {e.familia ?? "Número sin familia"} · {e.regla ?? textoProposito[e.proposito]}
                </h3>
                <span className={`status-tag wa-envio-${e.estado}`}>{textoEstadoEnvio[e.estado]}</span>
              </div>
              <p className="document-file">
                <span>
                  {enmascarar(e.telefono)} · {textoProposito[e.proposito]} · {e.simulado ? "simulado" : "real (pruebas)"} · programado {formatearFecha(e.programado_para)}
                </span>
                <span>
                  {e.intentos} {e.intentos === 1 ? "intento" : "intentos"}
                  {e.costo_micros !== null ? ` · costo ${formatoMicros(e.costo_micros)} (${e.reserva_estado === "consumida" ? "consumido" : e.reserva_estado === "liberada" ? "liberado" : "reservado"})` : ""}
                </span>
                {e.motivo ? <span className="aviso-alerta">{textoDeMotivo(e.motivo)}</span> : null}
              </p>
              {e.detalle_intentos.length > 0 || e.estados.length > 0 ? (
                <ol className="envio-intentos" aria-label={`Intentos y estados de ${e.familia ?? "este envío"}`}>
                  {e.detalle_intentos.map((i) => (
                    <li key={`i${i.numero}`}>
                      Intento {i.numero}: {formatearFecha(i.iniciado_en)} · {i.resultado ? textoResultado[i.resultado] : "en curso"}
                      {i.codigo ? ` · ${i.codigo}` : ""}
                      {i.detalle ? ` · ${i.detalle}` : ""}
                    </li>
                  ))}
                  {e.estados.map((s) => (
                    <li key={`s${s.estado}`}>
                      Meta: {textoEstadoMeta[s.estado] ?? s.estado} {formatearFecha(s.en)}
                      {s.codigo ? ` · error ${s.codigo}` : ""}
                    </li>
                  ))}
                </ol>
              ) : null}
              {e.estado === "pendiente" ? (
                <FormularioAccion accion={cancelarEnvio.bind(null, e.id)} boton="Cancelar envío" enviando="Cancelando…" etiqueta={`Cancelar envío a ${e.familia ?? "número"}`} variante="secundario" />
              ) : null}
              {e.estado === "fallido" || (e.estado === "omitido" && ["tarifa_desconocida", "presupuesto_insuficiente", "plantilla_no_aprobada"].includes(e.motivo ?? "")) ? (
                <FormularioAccion accion={reintentarEnvio.bind(null, e.id)} boton="Reintentar" enviando="Preparando…" etiqueta={`Reintentar envío a ${e.familia ?? "número"}`} variante="secundario" />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Paginacion pagina={filtros.pagina} total={historial.total} enlace={(p) => ruta({ pagina: p })} etiqueta="Páginas de envíos" />
    </main>
  );
}
