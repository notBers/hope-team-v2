import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { esUuid, mensajeDeError } from "../../../../../modules/academia/admin/validacion";
import { procesarFotoGaleria } from "../../../../../modules/galeria/imagen";
import { bucketGaleria, rutasFoto, tamanoMaximoEntrada } from "../../../../../modules/galeria/reglas";
import { createPrivilegedSupabaseClient } from "../../../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../../../shared/supabase/server";

// Carga de una foto de la galería. El cargador envía cada archivo por
// separado para informar el resultado de cada uno. Solo la administración
// puede usarla; el servidor reexporta la imagen sin metadatos, guarda la
// imagen grande y la miniatura y la base las registra.
export async function POST(request: Request, { params }: RouteContext<"/api/galeria/[album]/fotos">) {
  const { album } = await params;
  if (!esUuid(album)) return respuesta(404, { error: "No existe ese álbum." });
  const longitud = Number(request.headers.get("content-length") ?? "0");
  if (longitud > tamanoMaximoEntrada + 64 * 1024) return respuesta(413, { error: "La foto pesa más de 10 MB." });

  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return respuesta(401, { error: "Tu sesión terminó. Vuelve a ingresar." });
  const { data: esAdministrador } = await supabase.rpc("es_administrador");
  if (esAdministrador !== true) return respuesta(404, { error: "No existe ese álbum." });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return respuesta(400, { error: "No pudimos leer el archivo." });
  }
  const archivo = form.get("foto");
  const procesada = await procesarFotoGaleria(archivo);
  if ("error" in procesada) return respuesta(422, { error: procesada.error });

  const fotoId = randomUUID();
  const rutas = rutasFoto(album, fotoId);
  const bucket = createPrivilegedSupabaseClient().storage.from(bucketGaleria);
  const opciones = { contentType: "image/jpeg", upsert: false };
  const [grande, miniatura] = await Promise.all([
    bucket.upload(rutas.grande, procesada.foto.grande, opciones),
    bucket.upload(rutas.miniatura, procesada.foto.miniatura, opciones),
  ]);
  if (grande.error || miniatura.error) {
    await bucket.remove([rutas.grande, rutas.miniatura]);
    return respuesta(500, { error: "No se pudo guardar la foto. Inténtalo de nuevo." });
  }

  const nombre = archivo instanceof File ? archivo.name.slice(0, 200) : null;
  const { error: fallo } = await supabase.rpc("admin_registrar_foto_album", {
    p_album: album,
    p_foto: fotoId,
    p_ruta: rutas.grande,
    p_ruta_miniatura: rutas.miniatura,
    p_ancho: procesada.foto.ancho,
    p_alto: procesada.foto.alto,
    p_nombre: nombre,
  });
  if (fallo) {
    // Solo se limpia ante un rechazo confirmado de la base.
    if (["P0001", "42501", "23514", "23505"].includes(fallo.code)) await bucket.remove([rutas.grande, rutas.miniatura]);
    return respuesta(fallo.code === "42501" ? 403 : 422, { error: mensajeDeError(fallo) });
  }
  revalidatePath(`/admin/galeria/${album}`);
  revalidatePath("/admin/galeria");
  return respuesta(201, { id: fotoId });
}

function respuesta(status: number, cuerpo: { error: string } | { id: string }) {
  return Response.json(cuerpo, { status, headers: { "Cache-Control": "private, no-store" } });
}
