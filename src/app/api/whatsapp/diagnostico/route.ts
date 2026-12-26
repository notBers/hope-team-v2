import { diagnosticar, leerEntornoMeta } from "../../../../modules/whatsapp/meta";
import { autorizadoProgramador } from "../../../../modules/whatsapp/secreto";

// Diagnóstico de solo lectura de la configuración de Meta, para el script
// `npm run whatsapp:diagnostico`. Solo hace lecturas GET y nunca devuelve valores secretos.

export const dynamic = "force-dynamic";

export async function POST(peticion: Request) {
  const permiso = autorizadoProgramador(peticion.headers.get("authorization"));
  if (permiso === null) return Response.json({ error: "WA_PROGRAMADOR_SECRETO no está configurado." }, { status: 503 });
  if (!permiso) return Response.json({ error: "No autorizado." }, { status: 401 });
  return Response.json(await diagnosticar(leerEntornoMeta(), process.env, fetch));
}
