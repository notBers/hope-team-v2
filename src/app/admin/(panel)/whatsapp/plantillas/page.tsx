import type { Metadata } from "next";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { archivarPlantilla, estadoPlantilla, guardarPlantilla } from "../../../../../modules/whatsapp/acciones";
import { leerConfiguracion } from "../../../../../modules/whatsapp/servidor";
import { listarPlantillas, type Plantilla } from "../../../../../modules/whatsapp/datos";
import { categoriasPlantilla, estadosMeta, propositos, textoCategoria, textoEstadoMeta, textoProposito, textoVariable, variablesPorProposito } from "../../../../../modules/whatsapp/tipos";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";

export const metadata: Metadata = { title: "Plantillas de WhatsApp | Administración Leones FC" };

function vistaPrevia(p: Plantilla) {
  return p.cuerpo.replace(/\{\{(\d+)\}\}/g, (_, n: string) => `[${textoVariable[p.variables[Number(n) - 1]] ?? `variable ${n}`}]`);
}

export default async function PlantillasPage() {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/plantillas");
  const [config, plantillas] = await Promise.all([leerConfiguracion(supabase), listarPlantillas(supabase)]);
  const claves = [...new Set(plantillas.map((p) => p.clave))];

  return (
    <main className="shell admin-page">
      <h1>Plantillas</h1>
      <p className="admin-lead">
        Para escribir primero a una familia, Meta exige una plantilla aprobada. Escribe aquí el texto, regístralo en Meta con el mismo nombre e idioma y anota el estado que te indique. Si cambias el texto, vuelve a quedar en borrador hasta que Meta lo apruebe.
      </p>
      <SeccionesWhatsApp actual="/admin/whatsapp/plantillas" modo={config.modo} pausada={config.pausada} />

      <section className="admin-card admin-card-wide" aria-labelledby="nueva-plantilla">
        <h2 id="nueva-plantilla">Nueva plantilla o nueva versión</h2>
        <FormularioAccion accion={guardarPlantilla} boton="Guardar en borrador" enviando="Guardando…" etiqueta="Guardar plantilla" limpiarAlGuardar className="wa-config">
          <div className="field">
            <label htmlFor="pl-clave">Nombre en Meta</label>
            <input id="pl-clave" name="clave" pattern="[a-z0-9_]+" maxLength={250} required autoComplete="off" placeholder="leones_saldo_pendiente" list="pl-claves" />
            <datalist id="pl-claves">
              {claves.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor="pl-idioma">Idioma</label>
            <input id="pl-idioma" name="idioma" defaultValue="es" maxLength={5} required />
          </div>
          <div className="field">
            <label htmlFor="pl-categoria">Categoría de Meta</label>
            <select id="pl-categoria" name="categoria" defaultValue="utility">
              {categoriasPlantilla.map((c) => (
                <option key={c} value={c}>
                  {textoCategoria[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pl-proposito">Propósito</label>
            <select id="pl-proposito" name="proposito" defaultValue="cobros">
              {propositos.map((p) => (
                <option key={p} value={p}>
                  {textoProposito[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-wide">
            <label htmlFor="pl-cuerpo">Texto con variables {"{{1}}"}, {"{{2}}"}…</label>
            <textarea id="pl-cuerpo" name="cuerpo" rows={4} maxLength={1024} required />
          </div>
          <fieldset className="field-wide">
            <legend>Variables en orden (solo las permitidas para el propósito)</legend>
            {[1, 2, 3, 4].map((n) => (
              <div className="field" key={n}>
                <label htmlFor={`pl-var-${n}`}>{`{{${n}}}`}</label>
                <select id={`pl-var-${n}`} name="variables" defaultValue="">
                  <option value="">Sin variable</option>
                  {[...new Set(propositos.flatMap((p) => variablesPorProposito[p]))].map((v) => (
                    <option key={v} value={v}>
                      {textoVariable[v]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </fieldset>
        </FormularioAccion>
        <p className="admin-fact">Se admiten solo datos mínimos: nombres de pila, importes y fechas. El enlace al portal lleva al detalle con sesión.</p>
      </section>

      <section className="admin-block" aria-labelledby="lista-plantillas">
        <h2 id="lista-plantillas">Plantillas registradas</h2>
        {plantillas.length === 0 ? <p className="empty-note">Todavía no hay plantillas.</p> : null}
        <ul className="document-list">
          {plantillas.map((p) => (
            <li key={p.id} className={`admin-card document-card${p.archivada_en ? " is-archivada" : ""}`}>
              <div className="document-heading">
                <h3>
                  {p.clave} · v{p.version}
                </h3>
                <span className={`status-tag wa-meta-${p.estado_meta}`}>{p.archivada_en ? "Archivada" : textoEstadoMeta[p.estado_meta]}</span>
              </div>
              <p className="wa-vista-previa">{vistaPrevia(p)}</p>
              <p className="document-file">
                <span>
                  {textoProposito[p.proposito]} · {textoCategoria[p.categoria]} · {p.idioma} · creada {formatearFecha(p.creado_en)}
                </span>
                {p.estado_nota ? <span>Nota: {p.estado_nota}</span> : null}
              </p>
              {!p.archivada_en ? (
                <details>
                  <summary>Registrar estado en Meta</summary>
                  <FormularioAccion accion={estadoPlantilla.bind(null, p.id)} boton="Registrar estado" enviando="Guardando…" etiqueta={`Estado de ${p.clave} versión ${p.version}`} className="wa-config">
                    <div className="field">
                      <label htmlFor={`pl-${p.id}-estado`}>Estado</label>
                      <select id={`pl-${p.id}-estado`} name="estado" defaultValue={p.estado_meta}>
                        {estadosMeta.map((e) => (
                          <option key={e} value={e}>
                            {textoEstadoMeta[e]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor={`pl-${p.id}-nota`}>Nota</label>
                      <input id={`pl-${p.id}-nota`} name="nota" maxLength={200} autoComplete="off" />
                    </div>
                  </FormularioAccion>
                </details>
              ) : null}
              <FormularioAccion
                accion={archivarPlantilla.bind(null, p.id, !p.archivada_en)}
                boton={p.archivada_en ? "Restaurar" : "Archivar"}
                enviando="Guardando…"
                etiqueta={`${p.archivada_en ? "Restaurar" : "Archivar"} ${p.clave} versión ${p.version}`}
                variante="secundario"
              />
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
