import type { Metadata } from "next";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { cambiarModo, guardarConfiguracion, pausarCanal, planificarYProcesar, reanudarCanal } from "../../../../modules/whatsapp/acciones";
import { leerResumen, type Presupuesto } from "../../../../modules/whatsapp/datos";
import { formatoMicros } from "../../../../modules/whatsapp/simulacion";
import { estadosEnvio, textoEstadoEnvio } from "../../../../modules/whatsapp/tipos";
import { SeccionesWhatsApp } from "../../../../modules/whatsapp/ui/secciones";
import { formatUsd } from "../../../../shared/format-usd";

export const metadata: Metadata = { title: "WhatsApp | Administración Leones FC" };

const mesLargo = new Intl.DateTimeFormat("es-EC", { month: "long", year: "numeric", timeZone: "UTC" });

function Consumo({ p, alerta, tope, titulo }: { p: Presupuesto; alerta: number; tope: number; titulo: string }) {
  const usado = p.reservado_micros + p.consumido_micros;
  const topeMicros = tope * 10_000;
  const porcentaje = Math.min(100, Math.round((usado / topeMicros) * 100));
  const nivel = usado >= topeMicros ? "tope" : usado >= alerta * 10_000 ? "alerta" : "normal";
  return (
    <div className="wa-consumo">
      <h3>{titulo}</h3>
      <p className="admin-fact">
        Consumido {formatoMicros(p.consumido_micros)} · reservado {formatoMicros(p.reservado_micros)} · tope {formatUsd(tope)}
      </p>
      <div className={`wa-barra wa-barra-${nivel}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={porcentaje} aria-label={`${titulo}: ${porcentaje} % del tope`}>
        <span style={{ width: `${porcentaje}%` }} />
      </div>
      {nivel === "tope" ? <p className="form-alert">Tope alcanzado: los envíos con costo quedan detenidos hasta el próximo mes o hasta subir el tope.</p> : null}
      {nivel === "alerta" ? <p className="aviso-alerta">Se superó la alerta de {formatUsd(alerta)}{p.alerta_en ? ` el ${formatearFecha(p.alerta_en)}` : ""}.</p> : null}
    </div>
  );
}

export default async function WhatsAppPage() {
  const { supabase } = await exigirAdministrador("/admin/whatsapp");
  const r = await leerResumen(supabase);
  const c = r.config;
  const total = estadosEnvio.reduce((t, e) => t + (r.cola[e] ?? 0), 0);

  return (
    <main className="shell admin-page">
      <h1>WhatsApp</h1>
      <p className="admin-lead">Aquí se configuran los recordatorios y las respuestas automáticas por WhatsApp. Solo se escribe a números que la familia confirmó y para lo que autorizó.</p>
      <SeccionesWhatsApp actual="/admin/whatsapp" modo={c.modo} pausada={c.pausada} />

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="wa-estado">
          <h2 id="wa-estado">Estado del canal</h2>
          {c.pausada ? (
            <p className="cola-estado is-pausada">
              <strong>En pausa</strong> · {c.pausa_motivo}
            </p>
          ) : (
            <p className="cola-estado">
              <strong>Activo</strong>
            </p>
          )}
          <p className="admin-fact">
            {r.reglas.activa ?? 0} reglas activas · {r.reglas.borrador ?? 0} en borrador · {r.reglas.pausada ?? 0} en pausa · {r.contactos.verificado ?? 0} números confirmados · {r.contactos.baja ?? 0} bajas
          </p>
          {c.pausada ? (
            <FormularioAccion accion={reanudarCanal} boton="Reanudar canal" enviando="Reanudando…" etiqueta="Reanudar canal" />
          ) : (
            <FormularioAccion accion={pausarCanal} boton="Pausar todo" enviando="Pausando…" etiqueta="Pausar canal" variante="secundario" limpiarAlGuardar>
              <div className="field">
                <label htmlFor="wa-motivo">Motivo de la pausa</label>
                <input id="wa-motivo" name="motivo" maxLength={200} required autoComplete="off" />
              </div>
            </FormularioAccion>
          )}
        </section>

        <section className="admin-card" aria-labelledby="wa-modo">
          <h2 id="wa-modo">Modo</h2>
          <p className="admin-fact">
            En simulación todo funciona igual, pero ningún mensaje sale. En pruebas se usa la cuenta de prueba de Meta y solo se escribe a los números autorizados en el servidor, con <code>WA_ALLOW_TEST_SEND=true</code>.
          </p>
          <FormularioAccion accion={cambiarModo} boton="Cambiar modo" enviando="Cambiando…" etiqueta="Cambiar modo">
            <fieldset className="choice-group">
              <legend>Modo del canal</legend>
              <label className="choice">
                <input type="radio" name="modo" value="simulacion" defaultChecked={c.modo === "simulacion"} /> Simulación
              </label>
              <label className="choice">
                <input type="radio" name="modo" value="pruebas" defaultChecked={c.modo === "pruebas"} /> Pruebas con Meta
              </label>
              <label className="choice">
                <input type="radio" name="modo" value="produccion" disabled /> Producción (no disponible)
              </label>
            </fieldset>
          </FormularioAccion>
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="wa-presupuesto">
          <h2 id="wa-presupuesto">Presupuesto de {mesLargo.format(new Date(`${r.mes}T00:00:00Z`))}</h2>
          <p className="admin-fact">
            Cada mensaje con costo descuenta su tarifa del tope del mes antes de salir; si falta la tarifa o se llegó al tope, el mensaje espera. Es un control del club: la factura de Meta puede diferir un poco.
          </p>
          <div className="wa-consumos">
            <Consumo p={r.real} alerta={c.alerta_centavos} tope={c.tope_centavos} titulo="Envíos reales (pruebas)" />
            <Consumo p={r.simulado} alerta={c.alerta_centavos} tope={c.tope_centavos} titulo="Envíos simulados" />
          </div>
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="wa-cola">
          <h2 id="wa-cola">Cola</h2>
          <p className="admin-fact">
            {total === 0 ? "Todavía no hay envíos." : estadosEnvio.filter((e) => r.cola[e]).map((e) => `${r.cola[e]} ${textoEstadoEnvio[e].toLowerCase()}`).join(" · ")}
          </p>
          <FormularioAccion accion={planificarYProcesar} boton="Planificar y procesar ahora" enviando="Procesando…" etiqueta="Planificar y procesar" variante="secundario" />
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="wa-config">
          <h2 id="wa-config">Configuración</h2>
          <FormularioAccion accion={guardarConfiguracion} boton="Guardar configuración" enviando="Guardando…" etiqueta="Configuración de WhatsApp" className="wa-config">
            <input type="hidden" name="version" value={c.version} />
            <div className="field">
              <label htmlFor="wa-alerta">Alerta mensual (USD)</label>
              <input id="wa-alerta" name="alerta" inputMode="decimal" defaultValue={(c.alerta_centavos / 100).toFixed(2)} required />
            </div>
            <div className="field">
              <label htmlFor="wa-tope">Tope preventivo mensual (USD)</label>
              <input id="wa-tope" name="tope" inputMode="decimal" defaultValue={(c.tope_centavos / 100).toFixed(2)} required />
            </div>
            <div className="field">
              <label htmlFor="wa-retencion">Conservar historial (días)</label>
              <input id="wa-retencion" name="retencion" type="number" min={7} max={730} defaultValue={c.retencion_dias} required />
            </div>
            <div className="field">
              <label htmlFor="wa-sesion">Sesión del bot (minutos)</label>
              <input id="wa-sesion" name="sesion" type="number" min={2} max={60} defaultValue={c.sesion_minutos} required />
            </div>
            <div className="field">
              <label htmlFor="wa-numero">Número del club que ven las familias</label>
              <input id="wa-numero" name="numero" type="tel" defaultValue={c.numero_visible ?? ""} placeholder="+593…" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="wa-portal">Enlace del portal</label>
              <input id="wa-portal" name="portal" type="url" defaultValue={c.portal_url ?? ""} placeholder="https://" autoComplete="off" />
            </div>
            <div className="field field-wide">
              <label htmlFor="wa-metodos">Métodos de pago que responde el bot</label>
              <textarea id="wa-metodos" name="metodos" rows={3} maxLength={600} defaultValue={c.metodos_pago} required />
            </div>
          </FormularioAccion>
          <p className="admin-fact">Los 15 y 25 dólares iniciales son ejemplos para simular; el club decide los importes.</p>
        </section>
      </div>
    </main>
  );
}
