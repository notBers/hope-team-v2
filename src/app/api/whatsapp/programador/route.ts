import { autorizadoProgramador } from "../../../../modules/whatsapp/secreto";
import { despacharAhora, planificarAhora } from "../../../../modules/whatsapp/servidor";
import { createPrivilegedSupabaseClient } from "../../../../shared/supabase/privileged";

// Planifica las reglas activas, despacha lo que toca y aplica la retención.
// Pensado para una tarea programada del servidor; en este entorno solo se
// llama a mano (`npm run whatsapp:programador`). No hay tarea alojada.

export const dynamic = "force-dynamic";

export async function POST(peticion: Request) {
  const permiso = autorizadoProgramador(peticion.headers.get("authorization"));
  if (permiso === null) return Response.json({ error: "El programador de WhatsApp no está configurado." }, { status: 503 });
  if (!permiso) return Response.json({ error: "No autorizado." }, { status: 401 });
  const supabase = createPrivilegedSupabaseClient();
  try {
    const plan = await planificarAhora(supabase);
    const despacho = await despacharAhora(supabase);
    const { data: depuracion, error } = await supabase.rpc("servicio_wa_depurar", {});
    if (error) console.error("Programador de WhatsApp: no se aplicó la retención", error.code);
    return Response.json({ plan, despacho, depuracion: error ? null : depuracion });
  } catch (e) {
    console.error("Programador de WhatsApp: falló", e instanceof Error ? e.message : "error");
    return Response.json({ error: "La ejecución falló." }, { status: 500 });
  }
}
