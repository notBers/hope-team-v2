import type { Metadata } from "next";
import { FormularioAccion } from "../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { listarFamiliasPropias } from "../../../modules/finanzas/cobros/datos";
import { cambiarConsentimiento, darDeBaja, pedirCodigo } from "../../../modules/whatsapp/acciones";
import { finalidades, textoFinalidad } from "../../../modules/whatsapp/tipos";
import { VincularNumero } from "../../../modules/whatsapp/ui/vincular";
import { createPrivilegedSupabaseClient } from "../../../shared/supabase/privileged";

export const metadata: Metadata = { title: "WhatsApp" };

type Contacto = { id: string; telefono: string; estado: "verificado" | "baja"; verificado_en: string; baja_en: string | null; user_id: string; familia_id: string };
type Consentimiento = { id: number; contacto_id: string; finalidad: string; otorgado: boolean; origen: string; registrado_en: string };

const origen = { portal: "desde el portal", whatsapp: "por WhatsApp", administracion: "por la administración" } as Record<string, string>;

export default async function WhatsAppFamiliaPage() {
  const { supabase, user } = await exigirSesionFamiliar("/portal/whatsapp");
  const [familias, contactos, consentimientos, publico] = await Promise.all([
    listarFamiliasPropias(supabase),
    supabase.from("wa_contactos").select("id, telefono, estado, verificado_en, baja_en, user_id, familia_id").order("verificado_en", { ascending: false }),
    supabase.from("wa_consentimientos").select("id, contacto_id, finalidad, otorgado, origen, registrado_en").order("registrado_en", { ascending: false }).order("id", { ascending: false }).limit(200),
    // Solo el número público; la configuración completa es de la administración.
    createPrivilegedSupabaseClient().from("wa_configuracion").select("numero_visible").single(),
  ]);
  if (contactos.error || consentimientos.error) throw new Error("No se pudieron leer tus números de WhatsApp.");
  const lista = contactos.data as Contacto[];
  const historial = consentimientos.data as Consentimiento[];
  const vigente = (c: string, f: string) => historial.find((x) => x.contacto_id === c && x.finalidad === f)?.otorgado ?? false;
  const nombreFamilia = new Map(familias.map((f) => [f.id, f.nombre]));

  return (
    <main className="shell admin-page">
      <h1>WhatsApp</h1>
      <p className="admin-lead">
        Recibe por WhatsApp recordatorios de pago y cambios de horario, y consulta tu saldo escribiendo al número del equipo. Solo usamos el número que confirmes aquí y para lo que autorices; escribe «BAJA» en el chat cuando quieras dejar de recibir mensajes.
      </p>

      {!process.env.WA_TEST_TOKEN || !process.env.WA_TEST_PHONE_NUMBER_ID ? (
        <p className="aviso-alerta">WhatsApp todavía no está conectado: puedes revisar tus autorizaciones, pero por ahora no se envían ni se reciben mensajes.</p>
      ) : null}

      <section className="admin-card" aria-labelledby="vincular">
        <h2 id="vincular">Confirmar un número</h2>
        {familias.length === 0 ? (
          <p className="empty-note">Tu usuario no tiene una cuenta vinculada.</p>
        ) : (
          <VincularNumero familias={familias} numeroEquipo={(publico.data as { numero_visible: string | null } | null)?.numero_visible ?? null} accion={pedirCodigo} />
        )}
      </section>

      <section className="admin-block" aria-labelledby="numeros">
        <h2 id="numeros">Tus números</h2>
        {lista.length === 0 ? <p className="empty-note">Todavía no confirmaste ningún número.</p> : null}
        <ul className="document-list">
          {lista.map((c) => (
            <li key={c.id} className="admin-card document-card">
              <div className="document-heading">
                <h3>{c.telefono}</h3>
                <span className={`status-tag wa-contacto-${c.estado}`}>{c.estado === "verificado" ? "Confirmado" : "Baja"}</span>
              </div>
              <p className="document-file">
                <span>
                  {nombreFamilia.get(c.familia_id) ?? "Cuenta"} · confirmado {formatearFecha(c.verificado_en)}
                </span>
                {c.baja_en ? <span>Baja {formatearFecha(c.baja_en)}</span> : null}
              </p>
              {c.estado === "verificado" ? (
                <>
                  <ul className="wa-autorizaciones" aria-label={`Autorizaciones de ${c.telefono}`}>
                    {finalidades.map((f) => {
                      const si = vigente(c.id, f);
                      const propia = c.user_id === user.id;
                      return (
                        <li key={f}>
                          <span>
                            <span className={`status-tag wa-autoriza-${si ? "si" : "no"}`}>{si ? "Autorizado" : "No autorizado"}</span> {textoFinalidad[f]}
                          </span>
                          {si ? (
                            <FormularioAccion accion={cambiarConsentimiento.bind(null, c.id, f, false)} boton="Retirar" enviando="Guardando…" etiqueta={`Retirar ${textoFinalidad[f]}`} variante="secundario" className="admin-inline" />
                          ) : propia ? (
                            <FormularioAccion accion={cambiarConsentimiento.bind(null, c.id, f, true)} boton="Autorizar" enviando="Guardando…" etiqueta={`Autorizar ${textoFinalidad[f]}`} variante="secundario" className="admin-inline" />
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <FormularioAccion accion={darDeBaja.bind(null, c.id)} boton="Dar de baja este número" enviando="Guardando…" etiqueta={`Dar de baja ${c.telefono}`} variante="secundario" />
                </>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {historial.length > 0 ? (
        <section className="admin-block" aria-labelledby="registro">
          <h2 id="registro">Registro de autorizaciones</h2>
          <ol className="wa-registro">
            {historial.slice(0, 30).map((h) => (
              <li key={h.id}>
                {formatearFecha(h.registrado_en)} · {lista.find((c) => c.id === h.contacto_id)?.telefono} · {h.otorgado ? "autorizó" : "retiró"} {textoFinalidad[h.finalidad as (typeof finalidades)[number]].toLowerCase()} {origen[h.origen]}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </main>
  );
}
