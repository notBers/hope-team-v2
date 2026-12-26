import { esUuid } from "../../../modules/academia/admin/validacion";
import { bucketDocumentos } from "../../../modules/documentos/archivo";
import { createPrivilegedSupabaseClient } from "../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

// Entrega un documento privado con la sesión de quien lo pide. La base decide
// si la versión existe para esa persona mediante RLS antes de acceder a Storage. Un
// archivo ajeno, inexistente o sin sesión responde igual: 404.
export async function GET(_request: Request, { params }: RouteContext<"/archivos/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) return noDisponible();

  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();

  const { data: version } = await supabase
    .from("documento_versiones")
    .select("ruta, tipo_mime, nombre_original")
    .eq("id", id)
    .maybeSingle();
  if (!version) return noDisponible();

  const { data: archivo } = await createPrivilegedSupabaseClient().storage.from(bucketDocumentos).download(version.ruta);
  if (!archivo) return noDisponible();

  return new Response(archivo, {
    headers: {
      "Content-Type": version.tipo_mime,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(version.nombre_original)}`,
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
