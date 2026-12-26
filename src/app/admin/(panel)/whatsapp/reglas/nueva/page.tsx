import type { Metadata } from "next";
import Link from "next/link";
import { exigirAdministrador } from "../../../../../../modules/cuenta/sesion";
import { guardarRegla, simularDefinicion } from "../../../../../../modules/whatsapp/acciones";
import { listarPlantillas, opcionesAudiencia, plantillasVigentes } from "../../../../../../modules/whatsapp/datos";
import { EditorRegla } from "../../../../../../modules/whatsapp/ui/editor-regla";

export const metadata: Metadata = { title: "Nueva regla de WhatsApp | Administración Leones FC" };

export default async function NuevaReglaPage() {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/reglas/nueva");
  const [plantillas, opciones] = await Promise.all([listarPlantillas(supabase), opcionesAudiencia(supabase)]);
  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/whatsapp/reglas">
        Volver a reglas
      </Link>
      <h1>Nueva regla</h1>
      <p className="admin-lead">La regla se guarda como borrador. Solo podrás activarla cuando su plantilla esté aprobada por Meta.</p>
      <EditorRegla
        id={null}
        version={null}
        nombre=""
        proposito="cobros"
        definicion={null}
        plantillas={plantillasVigentes(plantillas)}
        opciones={opciones}
        editable
        guardar={guardarRegla.bind(null, null)}
        simular={simularDefinicion.bind(null, null)}
      />
    </main>
  );
}
