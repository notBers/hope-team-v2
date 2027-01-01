import { createHash, timingSafeEqual } from "node:crypto";
import { vaciarCola } from "../../../../modules/correo/cola";

// Repaso diario de la cola (vercel.json). Vercel manda `Authorization: Bearer <CRON_SECRET>`.
export const dynamic = "force-dynamic";

const resumen = (v: string) => createHash("sha256").update(v).digest();

export async function GET(peticion: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || secreto.length < 32) return Response.json({ error: "Tarea sin configurar." }, { status: 503 });
  if (!timingSafeEqual(resumen(peticion.headers.get("authorization") ?? ""), resumen(`Bearer ${secreto}`))) return Response.json({ error: "No autorizado." }, { status: 401 });
  return Response.json({ enviados: await vaciarCola() });
}
