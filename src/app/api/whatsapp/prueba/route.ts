import { leerEntornoMeta } from "../../../../modules/whatsapp/meta";
import { autorizadoProgramador } from "../../../../modules/whatsapp/secreto";
import { planDePrueba } from "../../../../modules/whatsapp/prueba";

// Envío externo de prueba con la plantilla aprobada `hello_world` (sin datos
// personales) al destinatario autorizado. Sin `enviar: true` solo devuelve el
// plan; con él, exige además WA_ALLOW_TEST_SEND=true y el destinatario en la lista.

export const dynamic = "force-dynamic";

export async function POST(peticion: Request) {
  const permiso = autorizadoProgramador(peticion.headers.get("authorization"));
  if (permiso === null) return Response.json({ error: "WA_PROGRAMADOR_SECRETO no está configurado." }, { status: 503 });
  if (!permiso) return Response.json({ error: "No autorizado." }, { status: 401 });
  const cuerpo = (await peticion.json().catch(() => ({}))) as { enviar?: boolean; destinatario?: string };
  return Response.json(await planDePrueba(leerEntornoMeta(), cuerpo.destinatario ?? null, cuerpo.enviar === true, fetch));
}
