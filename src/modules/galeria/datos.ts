import type { SupabaseClient } from "@supabase/supabase-js";
import { esUuid } from "../academia/admin/validacion";
import type { Audiencia } from "./validacion";
import type { EstadoAlbum, FiltroAlbum } from "./reglas";

// Lecturas de la galería. La administración lee las tablas con RLS; las
// cuentas solo usan las funciones `familia_*`, que aplican la audiencia
// aprobada y el acceso vigente.

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export type FilaAlbumAdmin = {
  id: string;
  titulo: string;
  fecha_evento: string;
  estado: EstadoAlbum;
  archivado_en: string | null;
  portada_id: string | null;
  fotos: number;
  pendientes: number;
  audiencia_nombre: string | null;
  cambios_sin_publicar: boolean;
  total: number;
};

export async function listarAlbumesAdmin(supabase: SupabaseClient, filtro: FiltroAlbum, limite: number): Promise<FilaAlbumAdmin[]> {
  const { data, error } = await supabase.rpc("admin_albumes", { p_filtro: filtro, p_desde_fecha: null, p_desde_id: null, p_limite: limite });
  if (error) fallo("los álbumes", error);
  return data as FilaAlbumAdmin[];
}

export type AlbumAdmin = {
  id: string;
  titulo: string;
  fecha_evento: string;
  descripcion: string | null;
  portada_id: string | null;
  audiencia: Audiencia | null;
  audiencia_categoria_id: string | null;
  estado: EstadoAlbum;
  publicacion_id: string | null;
  archivado_en: string | null;
  version: number;
  familias: string[];
};

export async function albumAdmin(supabase: SupabaseClient, id: string): Promise<AlbumAdmin | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase
    .from("albumes")
    .select("id, titulo, fecha_evento, descripcion, portada_id, audiencia, audiencia_categoria_id, estado, publicacion_id, archivado_en, version, album_familias(familia_id)")
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<(Omit<AlbumAdmin, "familias"> & { album_familias: { familia_id: string }[] }) | null, { merge: false }>();
  if (error) fallo("el álbum", error);
  if (!data) return null;
  const { album_familias, ...album } = data;
  return { ...album, familias: album_familias.map((f) => f.familia_id) };
}

export type FotoAdmin = { id: string; orden: number; ancho: number; alto: number; publicada: boolean; nombre_original: string | null };

// Primeras fotos activas del álbum por orden de carga.
export async function fotosAdmin(
  supabase: SupabaseClient,
  albumId: string,
  limite: number,
): Promise<{ fotos: FotoAdmin[]; total: number; pendientes: number }> {
  const consulta = supabase
    .from("galeria_fotos")
    .select("id, orden, ancho, alto, publicada, nombre_original")
    .eq("album_id", albumId)
    .eq("estado", "activa")
    .order("orden")
    .limit(limite);
  const [fotos, total, pendientes] = await Promise.all([
    consulta,
    supabase.from("galeria_fotos").select("id", { count: "exact", head: true }).eq("album_id", albumId).eq("estado", "activa"),
    supabase.from("galeria_fotos").select("id", { count: "exact", head: true }).eq("album_id", albumId).eq("estado", "activa").eq("publicada", false),
  ]);
  if (fotos.error) fallo("las fotos", fotos.error);
  if (total.error) fallo("las fotos", total.error);
  if (pendientes.error) fallo("las fotos", pendientes.error);
  return { fotos: fotos.data as FotoAdmin[], total: total.count ?? 0, pendientes: pendientes.count ?? 0 };
}

export type FotoRetirada = { id: string; nombre_original: string | null; retirada_en: string; motivo: string };

export async function fotosRetiradas(supabase: SupabaseClient, albumId: string): Promise<FotoRetirada[]> {
  const { data, error } = await supabase
    .from("galeria_fotos")
    .select("id, nombre_original, retirada_en, motivo")
    .eq("album_id", albumId)
    .eq("estado", "retirada")
    .order("retirada_en", { ascending: false })
    .limit(50);
  if (error) fallo("las fotos retiradas", error);
  return data as FotoRetirada[];
}

export type Publicacion = {
  id: string;
  accion: "publicar" | "retirar";
  album_version: number;
  titulo: string | null;
  audiencia_nombre: string | null;
  familias: number | null;
  fotos: number | null;
  motivo: string | null;
  creada_en: string;
};

export async function publicaciones(supabase: SupabaseClient, albumId: string): Promise<Publicacion[]> {
  const { data, error } = await supabase
    .from("album_publicaciones")
    .select("id, accion, album_version, titulo, audiencia_nombre, familias, fotos, motivo, creada_en")
    .eq("album_id", albumId)
    .order("album_version", { ascending: false })
    .limit(50);
  if (error) fallo("las publicaciones", error);
  return data as Publicacion[];
}

export type Destinatario = { familia_id: string; familia: string; alumnos: string; representantes: number; acceso_vigente: boolean };

export async function destinatariosAlbum(supabase: SupabaseClient, albumId: string, vigentes: boolean): Promise<Destinatario[]> {
  const { data, error } = await supabase.rpc("admin_destinatarios_album", { p_album: albumId, p_vigentes: vigentes });
  if (error) fallo("las cuentas del álbum", error);
  return data as Destinatario[];
}

export type Cambio = { id: number; accion: string; detalle: Record<string, unknown>; creado_en: string; veces?: number };

// Las cargas seguidas se muestran en una sola línea con el número de fotos.
export function agruparCargas(cambios: Cambio[]): Cambio[] {
  const agrupados: Cambio[] = [];
  for (const cambio of cambios) {
    const previo = agrupados[agrupados.length - 1];
    if (previo && previo.accion === "subir_foto" && cambio.accion === "subir_foto") previo.veces = (previo.veces ?? 1) + 1;
    else agrupados.push({ ...cambio });
  }
  return agrupados;
}

export async function historialAlbum(supabase: SupabaseClient, albumId: string): Promise<Cambio[]> {
  const { data, error } = await supabase
    .from("registro_cambios")
    .select("id, accion, detalle, creado_en")
    .eq("entidad", "album")
    .eq("entidad_id", albumId)
    .order("id", { ascending: false })
    .limit(400);
  if (error) fallo("el historial", error);
  return agruparCargas(data as Cambio[]).slice(0, 30);
}

const textoAccion: Record<string, string> = {
  crear_album: "Álbum creado",
  editar_album: "Datos editados",
  elegir_audiencia: "Audiencia elegida",
  subir_foto: "Foto añadida",
  elegir_portada: "Portada elegida",
  retirar_foto: "Foto retirada",
  publicar_album: "Álbum publicado",
  publicar_cambios: "Cambios publicados",
  retirar_album: "Álbum retirado",
  archivar_album: "Álbum archivado",
  restaurar_album: "Álbum restaurado",
};

export function textoCambio(cambio: Cambio): string {
  const base = textoAccion[cambio.accion] ?? cambio.accion;
  const d = cambio.detalle;
  if (cambio.accion === "subir_foto" && (cambio.veces ?? 1) > 1) return `${cambio.veces} fotos añadidas`;
  if (cambio.accion === "subir_foto" && typeof d.nombre === "string") return `${base}: ${d.nombre}`;
  if ((cambio.accion === "retirar_foto" || cambio.accion === "retirar_album") && typeof d.motivo === "string") return `${base}. Motivo: ${d.motivo}`;
  if ((cambio.accion === "publicar_album" || cambio.accion === "publicar_cambios") && typeof d.familias === "number") {
    return `${base} para ${d.familias} ${d.familias === 1 ? "cuenta" : "cuentas"} con ${d.fotos} ${d.fotos === 1 ? "foto" : "fotos"}`;
  }
  return base;
}

// ─── Familias ──────────────────────────────────────────────────────────────

export type AlbumFamilia = { id: string; titulo: string; fecha_evento: string; descripcion: string | null; portada_id: string | null; fotos: number; total: number };

export async function albumesFamilia(supabase: SupabaseClient, limite: number): Promise<AlbumFamilia[]> {
  const { data, error } = await supabase.rpc("familia_albumes", { p_desde_fecha: null, p_desde_id: null, p_limite: limite });
  if (error) fallo("los álbumes", error);
  return data as AlbumFamilia[];
}

export async function albumFamilia(supabase: SupabaseClient, id: string): Promise<AlbumFamilia | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase.rpc("familia_album", { p_album: id }).maybeSingle<AlbumFamilia>();
  if (error) fallo("el álbum", error);
  return data;
}

export type FotoFamilia = { id: string; orden: number; ancho: number; alto: number; total: number };

export async function fotosFamilia(supabase: SupabaseClient, albumId: string, limite: number): Promise<FotoFamilia[]> {
  const { data, error } = await supabase.rpc("familia_fotos_album", { p_album: albumId, p_desde: null, p_limite: limite });
  if (error) fallo("las fotos", error);
  return data as FotoFamilia[];
}

export type FotoAbierta = { id: string; album_id: string; ancho: number; alto: number; posicion: number; total: number; anterior: string | null; siguiente: string | null };

export async function fotoFamilia(supabase: SupabaseClient, fotoId: string): Promise<FotoAbierta | null> {
  if (!esUuid(fotoId)) return null;
  const { data, error } = await supabase.rpc("familia_foto_album", { p_foto: fotoId }).maybeSingle<FotoAbierta>();
  if (error) fallo("la foto", error);
  return data;
}
