import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";

// Validación de los formularios de avisos en el servidor. La base repite las
// mismas reglas; esta capa da mensajes claros antes de llamar a Supabase.

export const maximoTitulo = 120;
export const maximoCuerpo = 4000;

export type Audiencia = "academia" | "categoria" | "grupo" | "familia";
export type EstadoAviso = "borrador" | "publicado" | "archivado";

export const textoEstadoAviso: Record<EstadoAviso, string> = {
  borrador: "Borrador",
  publicado: "Publicado",
  archivado: "Archivado",
};

export type DatosAviso = {
  id: string;
  version: number;
  titulo: string;
  cuerpo: string;
  audiencia: Audiencia;
  audienciaId: string | null;
};

const recarga = "Recarga la página y vuelve a intentarlo.";

// El selector de audiencia usa un solo valor: «academia» o «tipo:id».
export function valorAudiencia(audiencia: Audiencia, id: string | null): string {
  return audiencia === "academia" ? "academia" : `${audiencia}:${id}`;
}

export function leerAudiencia(valor: FormDataEntryValue | null): Resultado<{ audiencia: Audiencia; audienciaId: string | null }> {
  const texto = String(valor ?? "");
  if (texto === "academia") return { datos: { audiencia: "academia", audienciaId: null } };
  const [tipo, id, ...resto] = texto.split(":");
  if (resto.length === 0 && (tipo === "categoria" || tipo === "grupo" || tipo === "familia") && esUuid(id)) {
    return { datos: { audiencia: tipo, audienciaId: id } };
  }
  return { error: "Elige a quién va dirigido el aviso." };
}

// Conserva los saltos de línea del texto y quita los espacios sobrantes al final.
export function limpiarCuerpo(valor: FormDataEntryValue | null): string {
  return String(valor ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+(\n|$)/g, "$1")
    .replace(/^[\s]+|[\s]+$/g, "");
}

export function leerVersion(form: FormData): Resultado<number> {
  const version = Number(form.get("version"));
  return Number.isInteger(version) && version >= 0 ? { datos: version } : { error: recarga };
}

export function leerAviso(form: FormData): Resultado<DatosAviso> {
  const id = form.get("id");
  if (!esUuid(id)) return { error: recarga };
  const version = leerVersion(form);
  if ("error" in version) return version;
  const titulo = limpiarTexto(form.get("titulo"));
  if (titulo === "") return { error: "Escribe el título del aviso." };
  if (titulo.length > maximoTitulo) return { error: `Usa como máximo ${maximoTitulo} caracteres en el título.` };
  const cuerpo = limpiarCuerpo(form.get("cuerpo"));
  if (cuerpo === "") return { error: "Escribe el texto del aviso." };
  if (cuerpo.length > maximoCuerpo) return { error: `Usa como máximo ${maximoCuerpo} caracteres en el texto del aviso.` };
  const audiencia = leerAudiencia(form.get("audiencia"));
  if ("error" in audiencia) return audiencia;
  return { datos: { id, version: version.datos, titulo, cuerpo, ...audiencia.datos } };
}

export function leerDestinatarios(valor: FormDataEntryValue | null): string[] {
  const ids = typeof valor === "string" ? valor.split(",") : [];
  return ids.every(esUuid) ? ids : [];
}

export function leerPublicacion(form: FormData): Resultado<{ version: number; destinatarios: string[] }> {
  const version = leerVersion(form);
  if ("error" in version) return version;
  const destinatarios = leerDestinatarios(form.get("destinatarios"));
  if (destinatarios.length === 0) return { error: "Este aviso no llega a ninguna familia. Elige otra audiencia." };
  if (form.get("confirmar") !== "si") return { error: "Confirma que revisaste el texto y los destinatarios." };
  return { datos: { version: version.datos, destinatarios } };
}
