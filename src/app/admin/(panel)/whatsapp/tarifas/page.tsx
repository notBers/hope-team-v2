import type { Metadata } from "next";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { cerrarTarifa, guardarTarifa } from "../../../../../modules/whatsapp/acciones";
import { listarTarifas } from "../../../../../modules/whatsapp/datos";
import { leerConfiguracion } from "../../../../../modules/whatsapp/servidor";
import { formatoMicros } from "../../../../../modules/whatsapp/simulacion";
import { categoriasPlantilla, textoCategoria } from "../../../../../modules/whatsapp/tipos";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";

export const metadata: Metadata = { title: "Tarifas de WhatsApp | Administración Leones FC" };

export default async function TarifasPage() {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/tarifas");
  const [config, tarifas] = await Promise.all([leerConfiguracion(supabase), listarTarifas(supabase)]);
  const hoy = new Date().toISOString().slice(0, 10);

  return (
    <main className="shell admin-page">
      <h1>Tarifas</h1>
      <p className="admin-lead">
        Anota el precio por mensaje que publica Meta para cada país y tipo de mensaje, con el enlace y la fecha en que lo comprobaste. Si falta la tarifa, los mensajes con costo esperan: nunca se supone que son gratis.
      </p>
      <SeccionesWhatsApp actual="/admin/whatsapp/tarifas" modo={config.modo} pausada={config.pausada} />

      <section className="admin-card admin-card-wide" aria-labelledby="nueva-tarifa">
        <h2 id="nueva-tarifa">Registrar tarifa</h2>
        <FormularioAccion accion={guardarTarifa} boton="Guardar tarifa" enviando="Guardando…" etiqueta="Registrar tarifa" limpiarAlGuardar className="wa-config">
          <div className="field">
            <label htmlFor="ta-mercado">Mercado (como lo nombra Meta)</label>
            <input id="ta-mercado" name="mercado" maxLength={80} required autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="ta-prefijo">Prefijo</label>
            <input id="ta-prefijo" name="prefijo" defaultValue="+593" maxLength={5} required />
          </div>
          <div className="field">
            <label htmlFor="ta-categoria">Categoría</label>
            <select id="ta-categoria" name="categoria" defaultValue="utility">
              {[...categoriasPlantilla, "service" as const].map((c) => (
                <option key={c} value={c}>
                  {textoCategoria[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ta-precio">Precio por mensaje (USD)</label>
            <input id="ta-precio" name="precio" inputMode="decimal" required placeholder="0.000000" />
          </div>
          <div className="field">
            <label htmlFor="ta-franquicia">Mensajes sin costo al mes</label>
            <input id="ta-franquicia" name="franquicia" type="number" min={0} defaultValue={0} />
          </div>
          <div className="field">
            <label htmlFor="ta-desde">Vigente desde</label>
            <input id="ta-desde" name="desde" type="date" required defaultValue={hoy} />
          </div>
          <div className="field">
            <label htmlFor="ta-hasta">Hasta (opcional)</label>
            <input id="ta-hasta" name="hasta" type="date" />
          </div>
          <div className="field">
            <label htmlFor="ta-verificada">Verificada el</label>
            <input id="ta-verificada" name="verificada" type="date" required defaultValue={hoy} />
          </div>
          <div className="field field-wide">
            <label htmlFor="ta-fuente">Enlace oficial de Meta</label>
            <input id="ta-fuente" name="fuente" type="url" required placeholder="https://business.whatsapp.com/products/platform-pricing" />
          </div>
          <label className="choice field-wide">
            <input type="checkbox" name="gratis_en_ventana" value="si" /> Meta indica que esta categoría no cuesta dentro de la ventana de atención
          </label>
          <div className="field field-wide">
            <label htmlFor="ta-nota">Nota</label>
            <input id="ta-nota" name="nota" maxLength={300} autoComplete="off" />
          </div>
        </FormularioAccion>
      </section>

      <section className="admin-block" aria-labelledby="lista-tarifas">
        <h2 id="lista-tarifas">Tarifas registradas</h2>
        {tarifas.length === 0 ? (
          <p className="empty-note">Todavía no hay tarifas. Los mensajes con costo esperarán hasta que registres una.</p>
        ) : (
          <table className="admin-table">
            <caption className="sr-only">Tarifas</caption>
            <thead>
              <tr>
                <th scope="col">Mercado</th>
                <th scope="col">Categoría</th>
                <th scope="col">Precio</th>
                <th scope="col">Vigencia</th>
                <th scope="col">Fuente</th>
                <th scope="col">Cerrar</th>
              </tr>
            </thead>
            <tbody>
              {tarifas.map((t) => (
                <tr key={t.id}>
                  <th scope="row">
                    {t.mercado} ({t.prefijo})
                  </th>
                  <td data-etiqueta="Categoría">{textoCategoria[t.categoria]}</td>
                  <td data-etiqueta="Precio">
                    {formatoMicros(t.micros)}
                    {t.franquicia_mensual > 0 ? ` · ${t.franquicia_mensual} sin costo al mes` : ""}
                    {t.gratis_en_ventana ? " · sin costo en ventana" : ""}
                  </td>
                  <td data-etiqueta="Vigencia">
                    {t.vigente_desde} → {t.vigente_hasta ?? "sin fin"}
                  </td>
                  <td data-etiqueta="Fuente">
                    <a href={t.fuente_url} rel="noreferrer noopener" target="_blank">
                      Verificada {t.verificada_en}
                    </a>
                  </td>
                  <td data-etiqueta="Cerrar">
                    {t.vigente_hasta === null ? (
                      <FormularioAccion accion={cerrarTarifa.bind(null, t.id)} boton="Cerrar" enviando="Cerrando…" etiqueta={`Cerrar tarifa ${t.mercado} ${t.categoria}`} variante="secundario" className="admin-inline">
                        <div className="field">
                          <label htmlFor={`ta-${t.id}-hasta`}>Último día</label>
                          <input id={`ta-${t.id}-hasta`} name="hasta" type="date" required defaultValue={hoy} />
                        </div>
                      </FormularioAccion>
                    ) : (
                      "Cerrada"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
