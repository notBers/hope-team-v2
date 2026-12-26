import { esUuid } from "../../../../modules/academia/admin/validacion";
import { bucketTienda } from "../../../../modules/tienda/validacion";
import { createPrivilegedSupabaseClient } from "../../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../../shared/supabase/server";

// Imagen de un producto. La base confirma con RLS que quien la pide puede ver
// la tienda y ese producto antes de leer Storage. Sin sesión, sin permiso o
// sin imagen responde igual: 404.
export async function GET(_request: Request, { params }: RouteContext<"/tienda/imagen/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) return noDisponible();
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();
  const { data: producto } = await supabase.from("productos").select("imagen_ruta").eq("id", id).maybeSingle();
  if (!producto?.imagen_ruta) return noDisponible();
  const { data: archivo } = await createPrivilegedSupabaseClient().storage.from(bucketTienda).download(producto.imagen_ruta);
  if (!archivo) return noDisponible();
  return new Response(archivo, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=600",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

function noDisponible() {
  return new Response("Imagen no disponible.", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
