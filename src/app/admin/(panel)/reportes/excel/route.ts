import { leerCorte } from "../../../../../modules/finanzas/caja/validacion";
import { obtenerReporte } from "../../../../../modules/finanzas/caja/datos";
import { construirLibro, nombreArchivo } from "../../../../../modules/finanzas/caja/excel";
import { hoyEnQuito } from "../../../../../modules/finanzas/planes/vigencia";
import { createSupabaseServerClient } from "../../../../../shared/supabase/server";

export const runtime = "nodejs";

// Descarga del reporte en Excel con la sesión de quien lo pide. La base
// rechaza a cualquier cuenta que no sea de administración; aquí responde 404
// igual que las páginas administrativas.
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();
  const { data: esAdministrador } = await supabase.rpc("es_administrador");
  if (esAdministrador !== true) return noDisponible();

  const corte = leerCorte(new URL(request.url).searchParams.get("corte") ?? undefined, hoyEnQuito());
  if ("error" in corte) {
    return new Response(corte.error, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
  }
  const libro = await construirLibro(await obtenerReporte(supabase, corte.datos));
  return new Response(new Uint8Array(libro), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nombreArchivo(corte.datos)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function noDisponible() {
  return new Response("No disponible.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
}
