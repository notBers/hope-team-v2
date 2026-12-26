import { esUuid } from "../../../modules/academia/admin/validacion";
import { bucketComprobantes } from "../../../modules/finanzas/cobros/comprobantes";
import { createPrivilegedSupabaseClient } from "../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

// Entrega el comprobante privado de un pago con la sesión de quien lo pide.
// RLS decide si el pago existe para esa persona antes de acceder a Storage.
// Un pago ajeno, inexistente o sin sesión responde igual: 404.
export async function GET(request: Request, { params }: RouteContext<"/comprobantes/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) return noDisponible();

  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();

  const { data: pago } = await supabase.from("pagos").select("ruta, tipo_mime, nombre_original").eq("id", id).maybeSingle();
  if (!pago?.ruta) return noDisponible();

  const { data: archivo } = await createPrivilegedSupabaseClient().storage.from(bucketComprobantes).download(pago.ruta);
  if (!archivo) return noDisponible();

  return new Response(archivo, {
    headers: {
      "Content-Type": pago.tipo_mime,
      // ?ver=1 lo muestra dentro de la revisión (T027). Solo PDF, JPG o PNG
      // comprobados al subir; nunca se incrusta en otro sitio.
      "Content-Disposition": `${new URL(request.url).searchParams.get("ver") === "1" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(pago.nombre_original.toWellFormed())}`,
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "frame-ancestors 'self'",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function noDisponible() {
  return new Response("Archivo no disponible.", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
