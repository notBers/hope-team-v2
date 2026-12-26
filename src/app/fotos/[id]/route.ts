import { esUuid } from "../../../modules/academia/admin/validacion";
import { bucketFotos } from "../../../modules/fotos/reglas";
import { createPrivilegedSupabaseClient } from "../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

// Entrega una foto de perfil con la sesión de quien la pide. La URL lleva la
// versión: la base confirma con RLS el vínculo vigente y que esa versión sigue
// siendo la actual antes de leer Storage. Una versión sustituida o retirada,
// ajena, inexistente o sin sesión responde igual: 404.
export async function GET(_request: Request, { params }: RouteContext<"/fotos/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) return noDisponible();

  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();

  const { data: foto } = await supabase.from("fotos_perfil").select("ruta").eq("id", id).eq("estado", "vigente").maybeSingle();
  if (!foto) return noDisponible();

  const { data: archivo } = await createPrivilegedSupabaseClient().storage.from(bucketFotos).download(foto.ruta);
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
