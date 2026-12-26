import type { Metadata } from "next";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { ejecutarDiagnostico, ejecutarPrueba } from "../../../../../modules/whatsapp/acciones";
import { presencia, variablesMeta } from "../../../../../modules/whatsapp/meta";
import { leerConfiguracion } from "../../../../../modules/whatsapp/servidor";
import { PanelDiagnostico } from "../../../../../modules/whatsapp/ui/diagnostico";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";

export const metadata: Metadata = { title: "Diagnóstico de WhatsApp | Administración Leones FC" };
export const dynamic = "force-dynamic";

export default async function DiagnosticoPage() {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/diagnostico");
  const config = await leerConfiguracion(supabase);
  const variables: Record<string, boolean> = { ...presencia(), WA_PROGRAMADOR_SECRETO: Boolean(process.env.WA_PROGRAMADOR_SECRETO?.trim()) };
  return (
    <main className="shell admin-page">
      <h1>Diagnóstico</h1>
      <p className="admin-lead">Comprueba si la conexión con Meta está lista. Solo se muestra si cada clave está configurada, nunca su valor.</p>
      <SeccionesWhatsApp actual="/admin/whatsapp/diagnostico" modo={config.modo} pausada={config.pausada} />
      <section className="admin-card admin-card-wide" aria-labelledby="variables">
        <h2 id="variables">Variables del servidor</h2>
        <ul className="wa-variables">
          {[...variablesMeta, "WA_PROGRAMADOR_SECRETO"].map((v) => (
            <li key={v}>
              <span className={`status-tag wa-diag-${variables[v] ? "ok" : "pendiente"}`}>{variables[v] ? "Presente" : "Ausente"}</span> <code>{v}</code>
            </li>
          ))}
        </ul>
      </section>
      <PanelDiagnostico diagnosticar={ejecutarDiagnostico} probar={ejecutarPrueba} />
    </main>
  );
}
