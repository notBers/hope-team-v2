"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { esUuid, mensajeDeError } from "../academia/admin/validacion";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { exigirAdministrador } from "../cuenta/sesion";
import { bucketGaleria } from "./reglas";
import { leerAlbum, leerAudienciaAlbum, leerMotivo, leerPublicacionAlbum } from "./validacion";

// Las acciones llaman a funciones `admin_*` con la sesión de quien las usa. La
// base comprueba el rol, bloquea el álbum, compara versiones y registra el cambio.

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function ok(mensaje: string): EstadoFormulario {
  return { ok: mensaje, vez: Date.now() };
}

function revalidar(id: string) {
  revalidatePath("/admin/galeria");
  revalidatePath(`/admin/galeria/${id}`);
  revalidatePath("/portal/galeria");
  revalidatePath(`/portal/galeria/${id}`);
}

export async function guardarAlbum(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerAlbum(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const { error: fallo } = await supabase.rpc("admin_guardar_album", {
    p_album: d.id,
    p_version: d.version,
    p_titulo: d.titulo,
    p_fecha: d.fecha,
    p_descripcion: d.descripcion,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(d.id);
  if (d.version === 0) redirect(`/admin/galeria/${d.id}`);
  return ok("Datos guardados. Revisa la vista previa antes de publicar.");
}

export async function guardarAudiencia(albumId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(albumId)) return error("No existe ese álbum.");
  const leido = leerAudienciaAlbum(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const { error: fallo } = await supabase.rpc("admin_guardar_audiencia_album", {
    p_album: albumId,
    p_version: d.version,
    p_audiencia: d.audiencia,
    p_categoria: d.categoria,
    p_familias: d.familias,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(albumId);
  return ok("Audiencia guardada. Revisa las cuentas en la vista previa.");
}

export async function elegirPortada(albumId: string, fotoId: string): Promise<EstadoFormulario> {
  if (!esUuid(albumId) || !esUuid(fotoId)) return error("No existe esa foto.");
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const { error: fallo } = await supabase.rpc("admin_elegir_portada_album", { p_album: albumId, p_foto: fotoId });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(albumId);
  return ok("Portada elegida.");
}

// La base marca la foto como retirada; después se eliminan sus objetos. Si la
// eliminación falla, el objeto queda sin acceso posible y se registra el error.
export async function retirarFoto(albumId: string, fotoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(albumId) || !esUuid(fotoId)) return error("No existe esa foto.");
  const motivo = leerMotivo(form);
  if ("error" in motivo) return error(motivo.error);
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const { data: rutas, error: fallo } = await supabase.rpc("admin_retirar_foto_album", { p_foto: fotoId, p_motivo: motivo.datos });
  if (fallo) return error(mensajeDeError(fallo));
  if (Array.isArray(rutas) && rutas.length > 0) {
    const { error: borrado } = await createPrivilegedSupabaseClient().storage.from(bucketGaleria).remove(rutas as string[]);
    if (borrado) console.error(`No se pudieron eliminar los objetos de la foto ${fotoId}: ${borrado.message}`);
  }
  revalidar(albumId);
  return ok(rutas ? "Foto retirada." : "La foto ya estaba retirada.");
}

export async function publicarAlbum(albumId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(albumId)) return error("No existe ese álbum.");
  const leido = leerPublicacionAlbum(form);
  if ("error" in leido) return error(leido.error);
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const { data, error: fallo } = await supabase.rpc("admin_publicar_album", {
    p_album: albumId,
    p_version: leido.datos.version,
    p_destinatarios: leido.datos.destinatarios,
    p_autorizacion: true,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(albumId);
  const n = Number(data);
  return ok(`Álbum publicado para ${n} ${n === 1 ? "cuenta" : "cuentas"}.`);
}

export async function retirarAlbum(albumId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(albumId)) return error("No existe ese álbum.");
  const motivo = leerMotivo(form);
  if ("error" in motivo) return error(motivo.error);
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const { error: fallo } = await supabase.rpc("admin_retirar_album", { p_album: albumId, p_motivo: motivo.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(albumId);
  return ok("Álbum retirado. Las cuentas ya no lo ven.");
}

async function archivar(albumId: string, archivar: boolean): Promise<EstadoFormulario> {
  if (!esUuid(albumId)) return error("No existe ese álbum.");
  const { supabase } = await exigirAdministrador("/admin/galeria");
  const { error: fallo } = await supabase.rpc("admin_archivar_album", { p_album: albumId, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(albumId);
  return ok(archivar ? "Álbum archivado." : "Álbum restaurado.");
}

export async function archivarAlbum(albumId: string): Promise<EstadoFormulario> {
  return archivar(albumId, true);
}

export async function restaurarAlbum(albumId: string): Promise<EstadoFormulario> {
  return archivar(albumId, false);
}
