"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { esUuid, mensajeDeError } from "../../academia/admin/validacion";
import { exigirAdministrador } from "../../cuenta/sesion";
import { leerAviso, leerPublicacion, leerVersion } from "./validacion";

// Las acciones llaman a funciones `admin_*` con la sesión de quien las usa. La
// base comprueba el rol, bloquea el aviso, compara versiones y reconoce los
// reintentos.

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function revalidar(id: string) {
  revalidatePath("/admin/avisos");
  revalidatePath(`/admin/avisos/${id}`);
  revalidatePath("/admin/avisos/envios");
  revalidatePath("/portal/avisos");
  revalidatePath("/portal/inicio");
}

export async function guardarAviso(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerAviso(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const { supabase } = await exigirAdministrador("/admin/avisos");
  const { error: fallo } = await supabase.rpc("admin_guardar_aviso", {
    p_aviso: d.id,
    p_version: d.version,
    p_titulo: d.titulo,
    p_cuerpo: d.cuerpo,
    p_audiencia: d.audiencia,
    p_audiencia_id: d.audienciaId,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(d.id);
  if (d.version === 0) redirect(`/admin/avisos/${d.id}`);
  return { ok: "Borrador guardado. Revisa la vista previa antes de publicar.", vez: Date.now() };
}

export async function publicarAviso(id: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(id)) return error("No existe ese aviso.");
  const leido = leerPublicacion(form);
  if ("error" in leido) return error(leido.error);
  const { supabase } = await exigirAdministrador("/admin/avisos");
  const { data, error: fallo } = await supabase.rpc("admin_publicar_aviso", {
    p_aviso: id,
    p_version: leido.datos.version,
    p_destinatarios: leido.datos.destinatarios,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(id);
  const n = Number(data);
  return { ok: `Aviso publicado para ${n} ${n === 1 ? "cuenta" : "cuentas"}.`, vez: Date.now() };
}

async function archivar(id: string, form: FormData, archivar: boolean): Promise<EstadoFormulario> {
  if (!esUuid(id)) return error("No existe ese aviso.");
  const version = leerVersion(form);
  if ("error" in version) return error(version.error);
  const { supabase } = await exigirAdministrador("/admin/avisos");
  const { error: fallo } = await supabase.rpc("admin_archivar_aviso", { p_aviso: id, p_version: version.datos, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidar(id);
  return { ok: archivar ? "Borrador archivado." : "Borrador restaurado.", vez: Date.now() };
}

export async function archivarAviso(id: string, _previo: EstadoFormulario, form: FormData) {
  return archivar(id, form, true);
}

export async function restaurarAviso(id: string, _previo: EstadoFormulario, form: FormData) {
  return archivar(id, form, false);
}
