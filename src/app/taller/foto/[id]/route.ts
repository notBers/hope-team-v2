import { esUuid } from "../../../../modules/academia/admin/validacion";
import { bucketTaller } from "../../../../modules/taller/validacion";
import { createPrivilegedSupabaseClient } from "../../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../../shared/supabase/server";

// Foto de un trabajo. `voucher_ruta_foto` decide con la sesión si puede verla;
// solo entonces se lee Storage. Sin sesión, sin acceso o inexistente: 404 igual.
export async function GET(_request: Request, { params }: RouteContext<"/taller/foto/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) return noDisponible();
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();
  const { data: ruta } = await supabase.rpc("voucher_ruta_foto", { p_foto: id });
  if (typeof ruta !== "string") return noDisponible();
  const { data: archivo } = await createPrivilegedSupabaseClient().storage.from(bucketTaller).download(ruta);
  if (!archivo) return noDisponible();
  return new Response(archivo, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

function noDisponible() {
  return new Response("Foto no disponible.", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
