import { obtenerAreas } from "../../../../../modules/areas/areas";
import { COOKIE_AREA, elegirArea } from "../../../../../modules/areas/tipos";
import { leerCorte } from "../../../../../modules/finanzas/caja/validacion";
import { areasDelReporte, obtenerReporte } from "../../../../../modules/finanzas/caja/datos";
import { construirLibro, nombreArchivo } from "../../../../../modules/finanzas/caja/excel";
import { hoyEnMexicoIso } from "../../../../../modules/finanzas/planes/vigencia";
import { createSupabaseServerClient } from "../../../../../shared/supabase/server";
import { cookies } from "next/headers";

export const runtime = "nodejs";

// Descarga del reporte en Excel con la sesión de quien lo pide. Solo incluye las
// áreas que puede consultar; lo demás responde 404 como las páginas.
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();
  const { data: esAdministrador } = await supabase.rpc("es_administrador");
  if (esAdministrador !== true) return noDisponible();

  const parametros = new URL(request.url).searchParams;
  const areas = await obtenerAreas(supabase);
  const activa = elegirArea(areas, (await cookies()).get(COOKIE_AREA)?.value);
  const elegidas = activa ? areasDelReporte(areas, activa, parametros.get("area") ?? undefined) : null;
  if (!elegidas) return noDisponible();

  const corte = leerCorte(parametros.get("corte") ?? undefined, hoyEnMexicoIso());
  if ("error" in corte) {
    return new Response(corte.error, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
  }
  const libro = await construirLibro(await Promise.all(elegidas.map((a) => obtenerReporte(supabase, corte.datos, a.id))));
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
