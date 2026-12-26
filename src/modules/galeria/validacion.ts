import { esUuid, limpiarTexto, type Resultado } from "../academia/admin/validacion";
import { leerDestinatarios, leerVersion, limpiarCuerpo } from "../comunicacion/avisos/validacion";

// Validación de los formularios de la galería en el servidor. La base repite
// las mismas reglas; esta capa da mensajes claros antes de llamar a Supabase.

export const maximoTitulo = 120;
export const maximoDescripcion = 1000;
export const maximoMotivo = 300;

export type Audiencia = "academia" | "categoria" | "familias";

const recarga = "Recarga la página y vuelve a intentarlo.";

export type DatosAlbum = { id: string; version: number; titulo: string; fecha: string; descripcion: string | null };

export function esFecha(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function leerAlbum(form: FormData): Resultado<DatosAlbum> {
  const id = form.get("id");
  if (!esUuid(id)) return { error: recarga };
  const version = leerVersion(form);
  if ("error" in version) return version;
  const titulo = limpiarTexto(form.get("titulo"));
  if (titulo === "") return { error: "Escribe el título del álbum." };
  if (titulo.length > maximoTitulo) return { error: `Usa como máximo ${maximoTitulo} caracteres en el título.` };
  const fecha = String(form.get("fecha") ?? "");
  if (!esFecha(fecha)) return { error: "Elige la fecha del evento." };
  const descripcion = limpiarCuerpo(form.get("descripcion"));
  if (descripcion.length > maximoDescripcion) return { error: `Usa como máximo ${maximoDescripcion} caracteres en la descripción.` };
  return { datos: { id, version: version.datos, titulo, fecha, descripcion: descripcion || null } };
}

export type DatosAudiencia = { version: number; audiencia: Audiencia; categoria: string | null; familias: string[] };

export function leerAudienciaAlbum(form: FormData): Resultado<DatosAudiencia> {
  const version = leerVersion(form);
  if ("error" in version) return version;
  const audiencia = form.get("audiencia");
  if (audiencia === "academia") return { datos: { version: version.datos, audiencia, categoria: null, familias: [] } };
  if (audiencia === "categoria") {
    const categoria = form.get("categoria");
    if (!esUuid(categoria)) return { error: "Elige una categoría." };
    return { datos: { version: version.datos, audiencia, categoria, familias: [] } };
  }
  if (audiencia === "familias") {
    const familias = [...new Set(form.getAll("familias"))];
    if (familias.length === 0) return { error: "Elige al menos una cuenta." };
    if (!familias.every(esUuid)) return { error: recarga };
    return { datos: { version: version.datos, audiencia, categoria: null, familias } };
  }
  return { error: "Elige quién puede ver el álbum." };
}

export function leerPublicacionAlbum(form: FormData): Resultado<{ version: number; destinatarios: string[] }> {
  const version = leerVersion(form);
  if ("error" in version) return version;
  const destinatarios = leerDestinatarios(form.get("destinatarios"));
  if (destinatarios.length === 0) return { error: "El álbum no llega a ninguna cuenta. Elige otra audiencia." };
  if (form.get("revisado") !== "si") return { error: "Confirma que revisaste las fotos y las cuentas." };
  if (form.get("autorizacion") !== "si") return { error: "Confirma que las fotos cuentan con la autorización de uso de imagen." };
  return { datos: { version: version.datos, destinatarios } };
}

export function leerMotivo(form: FormData): Resultado<string> {
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo === "") return { error: "Escribe el motivo del retiro." };
  if (motivo.length > maximoMotivo) return { error: `Usa como máximo ${maximoMotivo} caracteres en el motivo.` };
  return { datos: motivo };
}
