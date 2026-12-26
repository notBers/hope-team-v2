import type { SupabaseClient } from "@supabase/supabase-js";
import { construirRuta, leerPagina, paginar, valor, type Pagina, type ParametrosUrl } from "../../../shared/listados";
import { esUuid } from "../../academia/admin/validacion";
import type { Audiencia, EstadoAviso } from "./validacion";

// Lecturas de avisos con la sesión de la persona. RLS deja a la administración
// leer todos y a cada familia solo los publicados para su cuenta familiar.

export type Aviso = {
  id: string;
  titulo: string;
  cuerpo: string;
  audiencia: Audiencia;
  audiencia_id: string | null;
  audiencia_nombre: string | null;
  estado: EstadoAviso;
  version: number;
  creado_en: string;
  actualizado_en: string | null;
  publicado_en: string | null;
  archivado_en: string | null;
};

export type Destinatario = {
  familia_id: string;
  familia: string;
  alumnos: string;
  representantes: number;
  visto_en: string | null;
};

export type EstadoEnvio = "pendiente" | "en_curso" | "enviado" | "fallido" | "omitido";

export type EnvioDeAviso = { familia_id: string; estado: EstadoEnvio; intentos: number; ultimo_error: string | null };

export type AvisoFamiliar = { id: string; titulo: string; cuerpo: string; publicado_en: string; visto: boolean };

const columnas = "id, titulo, cuerpo, audiencia, audiencia_id, audiencia_nombre, estado, version, creado_en, actualizado_en, publicado_en, archivado_en";

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export type FiltrosAvisos = { estado: EstadoAviso; pagina: number };

const estadosAviso: readonly EstadoAviso[] = ["borrador", "publicado", "archivado"];

export function leerFiltrosAvisos(p: ParametrosUrl): FiltrosAvisos {
  const estado = valor(p, "estado");
  return { estado: estadosAviso.find((e) => e === estado) ?? "borrador", pagina: leerPagina(valor(p, "pagina")) };
}

export function rutaAvisos(f: FiltrosAvisos): string {
  return construirRuta("/admin/avisos", { estado: f.estado === "borrador" ? null : f.estado, pagina: f.pagina });
}

// Una página de la bandeja: el estado se filtra en la base antes de limitar, así
// un borrador antiguo no queda fuera por los avisos más recientes de otras bandejas.
// Del más reciente al más antiguo, con desempate por id.
export async function listarAvisos(supabase: SupabaseClient, filtros: FiltrosAvisos): Promise<Pagina<Aviso>> {
  const consulta = () =>
    supabase.from("avisos").select(columnas, { count: "exact" }).eq("estado", filtros.estado).order("creado_en", { ascending: false }).order("id", { ascending: false });
  return paginar<Aviso>(consulta, filtros.pagina, "los avisos");
}

export async function avisoAdmin(supabase: SupabaseClient, id: string): Promise<Aviso | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase.from("avisos").select(columnas).eq("id", id).maybeSingle();
  if (error) fallo("el aviso", error);
  return data as Aviso | null;
}

// Vista previa (borrador) o audiencia guardada (publicado).
export async function destinatariosDeAviso(supabase: SupabaseClient, id: string): Promise<Destinatario[]> {
  const { data, error } = await supabase.rpc("admin_destinatarios_aviso", { p_aviso: id });
  if (error) fallo("los destinatarios", error);
  return data as Destinatario[];
}

export async function enviosDeAviso(supabase: SupabaseClient, id: string): Promise<EnvioDeAviso[]> {
  const { data, error } = await supabase.from("envios").select("familia_id, estado, intentos, ultimo_error").eq("aviso_id", id);
  if (error) fallo("los envíos", error);
  return data as EnvioDeAviso[];
}

type FilaFamiliar = { id: string; titulo: string; cuerpo: string; publicado_en: string; aviso_destinatarios: { visto_en: string | null }[] };

const columnasFamiliares = "id, titulo, cuerpo, publicado_en, aviso_destinatarios(visto_en)";

function familiar(a: FilaFamiliar): AvisoFamiliar {
  return { id: a.id, titulo: a.titulo, cuerpo: a.cuerpo, publicado_en: a.publicado_en, visto: a.aviso_destinatarios.some((d) => d.visto_en !== null) };
}

// Bandeja familiar: avisos publicados para alguna de sus cuentas familiares.
export async function avisosFamiliares(supabase: SupabaseClient): Promise<AvisoFamiliar[]> {
  const { data, error } = await supabase
    .from("avisos")
    .select(columnasFamiliares)
    .eq("estado", "publicado")
    .order("publicado_en", { ascending: false })
    .limit(100)
    .overrideTypes<FilaFamiliar[], { merge: false }>();
  if (error) fallo("los avisos", error);
  return data.map(familiar);
}

export async function avisoFamiliar(supabase: SupabaseClient, id: string): Promise<AvisoFamiliar | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase
    .from("avisos")
    .select(columnasFamiliares)
    .eq("id", id)
    .eq("estado", "publicado")
    .overrideTypes<FilaFamiliar[], { merge: false }>();
  if (error) fallo("el aviso", error);
  return data.length === 1 ? familiar(data[0]) : null;
}

// Primer párrafo del texto, para la lista.
export function resumen(cuerpo: string, maximo = 160): string {
  const primero = cuerpo.split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
  return primero.length > maximo ? `${primero.slice(0, maximo - 1).trimEnd()}…` : primero;
}

// ─── Bandeja familiar con «Cargar más» (T022, D034) ──────────────────────

// Clave de la última fila mostrada: hora de publicación (UTC, microsegundos) e id.
export type CursorAviso = { hora: string; id: string };

export function leerCursorAviso(texto: string | undefined): CursorAviso | null {
  if (typeof texto !== "string") return null;
  const [hora, id, ...resto] = texto.split("_");
  if (resto.length > 0 || !esUuid(id) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(hora ?? "")) return null;
  return Number.isNaN(Date.parse(hora)) ? null : { hora, id: id.toLowerCase() };
}

export function textoCursorAviso(c: CursorAviso): string {
  return `${c.hora}_${c.id}`;
}

export type TramoAvisos = { filas: (AvisoFamiliar & { clave: string })[]; total: number; sin_leer: number; mas: boolean; tope: boolean };

// Avisos publicados para las cuentas de quien entra, del más reciente al más
// antiguo: todos hasta el cursor, inclusive, y `extra` más (RLS decide la audiencia).
export async function tramoAvisosFamiliares(supabase: SupabaseClient, hasta: CursorAviso | null, extra = 20): Promise<TramoAvisos> {
  const { data, error } = await supabase.rpc("avisos_familiares", { p_hasta: hasta?.hora ?? null, p_hasta_id: hasta?.id ?? null, p_extra: extra });
  if (error) fallo("los avisos", error);
  return data as TramoAvisos;
}
