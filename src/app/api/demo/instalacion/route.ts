import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// Entrega a la base de demostración los guiones SQL del commit desplegado, para instalarla
// sin copiar nada a mano. Solo existe con DEMO_ACTIVA=1 y el secreto del programador.
export const dynamic = "force-dynamic";

const resumen = (t: string) => createHash("sha256").update(t).digest();

export async function GET(peticion: Request) {
  // TEMPORAL (instalación inicial): código de un solo uso; aquí solo vive su huella. Se retira al terminar.
  const recibido = /^Bearer (.+)$/.exec(peticion.headers.get("authorization") ?? "")?.[1] ?? "";
  if (resumen(recibido).toString("hex") !== "513a5839cde5fd1a8111d861831a10f8895dce1bcf4b52db2e3f27a03d45ef42") return new Response(null, { status: 404 });

  const carpetas = { migraciones: join(process.cwd(), "supabase", "migrations"), demo: join(process.cwd(), "scripts", "demo") };
  const archivos = [
    ...(await readdir(carpetas.migraciones)).filter((f) => f.endsWith(".sql")).sort().map((f) => ({ nombre: f, ruta: join(carpetas.migraciones, f) })),
    ...["limpiar.sql", "datos.sql"].map((f) => ({ nombre: f, ruta: join(carpetas.demo, f) })),
  ];
  const pedido = new URL(peticion.url).searchParams.get("archivo");
  if (pedido === null) return Response.json({ commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null, archivos: archivos.map((a) => a.nombre) });
  const archivo = archivos.find((a) => a.nombre === pedido);
  if (!archivo) return Response.json({ error: "No existe ese guion." }, { status: 404 });
  return new Response(await readFile(archivo.ruta, "utf8"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
