import type { SupabaseClient } from "@supabase/supabase-js";
import { paginar, patronesBusqueda, type Pagina } from "../../shared/listados";
import type { FiltrosDocumentos } from "../academia/admin/listados";
import type { EstadoVersion } from "./estado";

// Lecturas con la sesión de quien consulta: RLS devuelve a la familia solo los
// documentos de sus alumnos vigentes y a la administración todos.

export type TipoDocumento = { id: string; nombre: string };

export type Version = {
  id: string;
  numero: number;
  nombre_original: string;
  tipo_mime: string;
  tamano_bytes: number;
  subido_en: string;
  estado: EstadoVersion;
  observacion: string | null;
  revisado_en: string | null;
};

type DocumentoFila = { id: string; alumno_id: string; tipo_id: string; documento_versiones: Version[] };

export type FichaDocumento = { tipo: TipoDocumento; vigente: Version | null; anteriores: Version[] };

const columnasVersion = "id, numero, nombre_original, tipo_mime, tamano_bytes, subido_en, estado, observacion, revisado_en";

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function listarTiposDocumento(supabase: SupabaseClient): Promise<TipoDocumento[]> {
  const { data, error } = await supabase.from("tipos_documento").select("id, nombre").is("archivado_en", null).order("orden").order("nombre");
  if (error) fallo("los tipos de documento", error);
  return data;
}

// Documentos y versiones de un alumno: el filtro se aplica en la base antes de
// traer las versiones (D034). RLS limita a los alumnos con vínculo vigente.
// Sin alumno, todos los accesibles (resumen de Inicio).
export async function listarDocumentosFamilia(supabase: SupabaseClient, alumnoId?: string): Promise<DocumentoFila[]> {
  let consulta = supabase.from("documentos").select(`id, alumno_id, tipo_id, documento_versiones(${columnasVersion})`);
  if (alumnoId) consulta = consulta.eq("alumno_id", alumnoId);
  const { data, error } = await consulta.overrideTypes<DocumentoFila[], { merge: false }>();
  if (error) fallo("los documentos", error);
  return data;
}

// Una ficha por tipo de documento para el alumno: versión vigente e historial.
export function fichasDelAlumno(tipos: TipoDocumento[], documentos: DocumentoFila[], alumnoId: string): FichaDocumento[] {
  return tipos.map((tipo) => {
    const documento = documentos.find((d) => d.alumno_id === alumnoId && d.tipo_id === tipo.id);
    const versiones = [...(documento?.documento_versiones ?? [])].sort((a, b) => b.numero - a.numero);
    return {
      tipo,
      vigente: versiones.find((v) => v.estado !== "sustituida") ?? null,
      anteriores: versiones.filter((v) => v.estado === "sustituida"),
    };
  });
}

export type VersionEnBandeja = Version & {
  alumno: { id: string; nombres: string; apellidos: string };
  tipo: string;
};

type BandejaFila = Version & {
  documento: {
    alumno: { id: string; nombres: string; apellidos: string } | null;
    tipo: { nombre: string } | null;
  } | null;
};

// Una página de la bandeja filtrada en la base: estado, alumno (nombres o
// apellidos sin tildes ni mayúsculas) y tipo. Pendientes primero por antigüedad
// de envío; revisados del más reciente al más antiguo. Desempate por id.
export async function buscarEnBandeja(supabase: SupabaseClient, filtros: FiltrosDocumentos): Promise<Pagina<VersionEnBandeja>> {
  const patrones = patronesBusqueda(filtros.q);
  const consulta = () => {
    let c = supabase
      .from("documento_versiones")
      .select(`${columnasVersion}, documento:documentos!inner(tipo_id, alumno:alumnos!inner(id, nombres, apellidos), tipo:tipos_documento(nombre))`, {
        count: "exact",
      })
      .eq("estado", filtros.estado);
    if (filtros.tipo) c = c.eq("documento.tipo_id", filtros.tipo);
    for (const patron of patrones) c = c.ilike("documento.alumno.busqueda", patron);
    const pendientes = filtros.estado === "pendiente";
    return c.order(pendientes ? "subido_en" : "revisado_en", { ascending: pendientes }).order("id");
  };
  const pagina = await paginar<BandejaFila>(consulta, filtros.pagina, "la bandeja de documentos");
  return {
    total: pagina.total,
    filas: pagina.filas.map(({ documento, ...version }) => ({
      ...version,
      alumno: documento?.alumno ?? { id: "", nombres: "", apellidos: "" },
      tipo: documento?.tipo?.nombre ?? "",
    })),
  };
}
