import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { bajaContacto } from "../../../../../modules/whatsapp/acciones";
import { listarContactos } from "../../../../../modules/whatsapp/datos";
import { leerConfiguracion } from "../../../../../modules/whatsapp/servidor";
import { enmascarar } from "../../../../../modules/whatsapp/telefono";
import { finalidades, textoFinalidad } from "../../../../../modules/whatsapp/tipos";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { TAMANO_PAGINA, totalPaginas } from "../../../../../shared/listados";

export const metadata: Metadata = { title: "Contactos de WhatsApp | Administración Leones FC" };

const origen = { familia: "por la familia", whatsapp: "por WhatsApp", administracion: "por administración" } as Record<string, string>;

export default async function ContactosPage({ searchParams }: PageProps<"/admin/whatsapp/contactos">) {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/contactos");
  const p = await searchParams;
  const q = typeof p.q === "string" ? p.q.trim().slice(0, 80) : "";
  const pagina = Math.max(1, Number(typeof p.pagina === "string" ? p.pagina : 1) || 1);
  const [config, lista] = await Promise.all([leerConfiguracion(supabase), listarContactos(supabase, q, pagina, TAMANO_PAGINA)]);
  const ruta = (n: number) => {
    const consulta = new URLSearchParams({ ...(q ? { q } : {}), ...(n > 1 ? { pagina: String(n) } : {}) }).toString();
    return `/admin/whatsapp/contactos${consulta ? `?${consulta}` : ""}`;
  };
  if (lista.filas.length === 0 && lista.total > 0) redirect(ruta(totalPaginas(lista.total)));

  return (
    <main className="shell admin-page">
      <h1>Contactos</h1>
      <p className="admin-lead">Estos son los números que cada familia confirmó desde su portal. Puedes dar de baja un número, pero solo la familia puede autorizar qué mensajes recibe.</p>
      <SeccionesWhatsApp actual="/admin/whatsapp/contactos" modo={config.modo} pausada={config.pausada} />
      <FormularioBusqueda key={q} ruta="/admin/whatsapp/contactos" etiqueta="Buscar por familia o número" q={q} ocultos={{}} restablecer={q ? "/admin/whatsapp/contactos" : null} />
      <ResumenResultados total={lista.total} pagina={pagina} unidad={["número", "números"]} />
      {lista.filas.length === 0 ? (
        <p className="empty-note">{q ? "Ningún número coincide con la búsqueda." : "Ninguna familia ha confirmado un número todavía."}</p>
      ) : (
        <ul className="document-list">
          {lista.filas.map((c) => (
            <li key={c.id} className="admin-card document-card">
              <div className="document-heading">
                <h3>
                  {c.familia} · {enmascarar(c.telefono)}
                </h3>
                <span className={`status-tag wa-contacto-${c.estado}`}>{c.estado === "verificado" ? "Confirmado" : "Baja"}</span>
              </div>
              <p className="document-file">
                <span>Confirmado {formatearFecha(c.verificado_en)}</span>
                {c.baja_en ? <span>Baja {formatearFecha(c.baja_en)} {origen[c.baja_origen ?? ""] ?? ""}</span> : null}
                <span>
                  Autoriza:{" "}
                  {finalidades.filter((f) => c.finalidades[f]).map((f) => textoFinalidad[f].split(" (")[0].toLowerCase()).join(", ") || "nada"}
                </span>
              </p>
              {c.estado === "verificado" ? (
                <details>
                  <summary>Dar de baja</summary>
                  <FormularioAccion accion={bajaContacto.bind(null, c.id)} boton="Dar de baja" enviando="Guardando…" etiqueta={`Dar de baja ${c.familia}`} variante="secundario">
                    <div className="field">
                      <label htmlFor={`baja-${c.id}`}>Motivo</label>
                      <input id={`baja-${c.id}`} name="motivo" maxLength={200} required autoComplete="off" />
                    </div>
                  </FormularioAccion>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Paginacion pagina={pagina} total={lista.total} enlace={ruta} etiqueta="Páginas de contactos" />
    </main>
  );
}
