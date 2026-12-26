import { leerEntornoMeta } from "../../../../modules/whatsapp/meta";
import { procesarWebhook } from "../../../../modules/whatsapp/servidor";
import { firmaValida, leerWebhook, verificarSuscripcion } from "../../../../modules/whatsapp/webhook";
import { createPrivilegedSupabaseClient } from "../../../../shared/supabase/privileged";

// Webhook de WhatsApp Cloud API.
// GET: verificación de la suscripción con WA_VERIFY_TOKEN.
// POST: la firma X-Hub-Signature-256 se comprueba sobre el cuerpo crudo con
// WA_APP_SECRET antes de leer el JSON. Las entradas y estados repetidos se
// descartan en la base; un fallo devuelve 500 para que Meta reintente.

export const dynamic = "force-dynamic";

const maximoCuerpo = 256 * 1024;

export async function GET(peticion: Request) {
  const entorno = leerEntornoMeta();
  const desafio = verificarSuscripcion(new URL(peticion.url).searchParams, entorno.verifyToken);
  if (desafio === null) return new Response("Prohibido", { status: 403 });
  return new Response(desafio, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export async function POST(peticion: Request) {
  const entorno = leerEntornoMeta();
  if (!entorno.appSecret || !entorno.phoneNumberId) return Response.json({ error: "Webhook no configurado." }, { status: 503 });
  const largo = Number(peticion.headers.get("content-length") ?? "0");
  if (largo > maximoCuerpo) return Response.json({ error: "Cuerpo demasiado grande." }, { status: 413 });
  const crudo = await peticion.text();
  if (crudo.length > maximoCuerpo) return Response.json({ error: "Cuerpo demasiado grande." }, { status: 413 });
  if (!firmaValida(entorno.appSecret, crudo, peticion.headers.get("x-hub-signature-256"))) {
    return Response.json({ error: "Firma no válida." }, { status: 401 });
  }
  let cuerpo: unknown;
  try {
    cuerpo = JSON.parse(crudo);
  } catch {
    return Response.json({ error: "JSON no válido." }, { status: 400 });
  }
  const lectura = leerWebhook(cuerpo, entorno.phoneNumberId);
  try {
    const resumen = await procesarWebhook(createPrivilegedSupabaseClient(), lectura);
    return Response.json({ ok: true, ...resumen, ignorados: lectura.ignorados });
  } catch (e) {
    console.error("Webhook de WhatsApp: no se pudo procesar", e instanceof Error ? e.message : "error");
    return Response.json({ error: "No se pudo procesar." }, { status: 500 });
  }
}
