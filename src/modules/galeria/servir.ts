import "server-only";
import { esUuid } from "../academia/admin/validacion";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import { bucketGaleria } from "./reglas";

// Entrega una foto de la galería con la sesión de quien la pide. La base
// decide con `galeria_ruta_foto` si esa sesión puede verla hoy; solo entonces
// se lee Storage. Sin sesión, sin permiso, retirada o inexistente: 404 igual.
// Sin caché compartida y sin descarga: la imagen se muestra en línea.
export async function servirFoto(id: string, miniatura: boolean): Promise<Response> {
  if (!esUuid(id)) return noDisponible();
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return noDisponible();
  const { data: ruta } = await supabase.rpc("galeria_ruta_foto", { p_foto: id, p_miniatura: miniatura });
  if (typeof ruta !== "string") return noDisponible();
  const { data: archivo } = await createPrivilegedSupabaseClient().storage.from(bucketGaleria).download(ruta);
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
