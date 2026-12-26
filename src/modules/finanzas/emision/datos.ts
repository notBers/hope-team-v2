import type { SupabaseClient } from "@supabase/supabase-js";
import { paginar, patronesBusqueda, type Pagina } from "../../../shared/listados";
import type { EstadoEmision, EstadoPrevisto, OrigenLote } from "./textos";
import type { ReglaParciales } from "./validacion";

// Lecturas con la sesión de la administración: la RLS no devuelve nada a
// otros perfiles.

export type Programador = {
  pausado: boolean;
  lote_maximo: number;
  ultima_ejecucion_en: string | null;
  ultima_fecha_referencia: string | null;
  actualizado_en: string;
};

export type ConfiguracionEmision = {
  id: string;
  plan_id: string;
  vigente_desde: string;
  activa: boolean;
  inicio: string;
  dias_anticipacion: number;
  dias_vencimiento: number;
  parciales: ReglaParciales;
  creado_en: string;
};

export type ResumenLote = {
  id: string;
  origen: OrigenLote;
  fecha_referencia: string;
  plan_id: string | null;
  plan: string | null;
  periodo_desde: string | null;
  candidatos: number;
  creado_en: string;
  pendientes: number;
  emitidos: number;
  cubiertos: number;
  becas: number;
  omitidos: number;
  revisiones: number;
  fallidos: number;
  importe_centavos: number;
  aplicado_centavos: number;
  pendiente_centavos: number;
};

export type Emision = {
  id: string;
  alumno_id: string;
  plan_id: string;
  periodo_desde: string;
  periodo_hasta: string;
  estado: EstadoEmision;
  motivo: string | null;
  cargo_id: string | null;
  importe_centavos: number | null;
  aplicado_centavos: number | null;
  pendiente_centavos: number | null;
  intentos: number;
  alumnos: { nombres: string; apellidos: string };
  planes: { nombre: string };
};

export type FilaVista = {
  plan_id: string;
  plan: string;
  alumno_id: string;
  alumno: string;
  periodo_desde: string;
  periodo_hasta: string;
  estado: EstadoPrevisto;
  estado_anterior: EstadoEmision | null;
  motivo: string | null;
  importe_centavos: number | null;
  vence: string | null;
  saldo_aplicado_centavos: number;
  cuenta_ambigua: boolean;
};

export type VistaEmision = {
  fecha: string;
  candidatos: FilaVista[];
  totales: {
    candidatos: number;
    emitir: number;
    importe_centavos: number;
    saldo_aplicado_centavos: number;
    cubierto: number;
    beca: number;
    omitido: number;
    revision: number;
    ya_procesado: number;
    cuenta_ambigua: number;
  };
};

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function leerProgramador(supabase: SupabaseClient): Promise<Programador | null> {
  const { data, error } = await supabase
    .from("programador_emision")
    .select("pausado, lote_maximo, ultima_ejecucion_en, ultima_fecha_referencia, actualizado_en")
    .maybeSingle<Programador>();
  if (error) fallo("el programador", error);
  return data;
}

export async function listarConfiguraciones(supabase: SupabaseClient): Promise<ConfiguracionEmision[]> {
  const { data, error } = await supabase
    .from("configuraciones_emision")
    .select("id, plan_id, vigente_desde, activa, inicio, dias_anticipacion, dias_vencimiento, parciales, creado_en")
    .order("vigente_desde", { ascending: false })
    .order("creado_en", { ascending: false })
    .order("id", { ascending: false })
    .overrideTypes<ConfiguracionEmision[], { merge: false }>();
  if (error) fallo("la configuración de emisión", error);
  return data;
}

// Versión que rige un período que empieza en `dia`, como privado.configuracion_en.
// Espera la lista ordenada por vigencia y creación descendentes.
export function configuracionEn(configuraciones: ConfiguracionEmision[], planId: string, dia: string): ConfiguracionEmision | null {
  return configuraciones.find((c) => c.plan_id === planId && c.vigente_desde <= dia) ?? null;
}

export async function vistaEmision(
  supabase: SupabaseClient,
  pedido: { fecha: string; plan: string | null; periodo: string | null; area: string },
): Promise<{ vista: VistaEmision } | { error: string }> {
  const { data, error } = await supabase.rpc("admin_vista_emision", { p_fecha: pedido.fecha, p_plan: pedido.plan, p_periodo: pedido.periodo, p_area: pedido.area });
  if (error) return { error: error.code === "P0001" ? error.message : `No se pudo preparar la vista previa: ${error.message}` };
  return { vista: data as VistaEmision };
}

const columnasLote =
  "id, origen, fecha_referencia, plan_id, plan, periodo_desde, candidatos, creado_en, pendientes, emitidos, cubiertos, becas, omitidos, revisiones, fallidos, importe_centavos, aplicado_centavos, pendiente_centavos";

// La vista de resumen no trae el área: la página se arma sobre los lotes del
// área y el resumen se lee para esos.
export async function listarLotes(supabase: SupabaseClient, pagina: number, areaId: string): Promise<Pagina<ResumenLote>> {
  const lotes = await paginar<{ id: string }>(
    () => supabase.from("lotes_emision").select("id", { count: "exact" }).eq("area_id", areaId).order("creado_en", { ascending: false }).order("id", { ascending: false }),
    pagina,
    "los lotes de emisión",
  );
  if (lotes.filas.length === 0) return { filas: [], total: lotes.total };
  const { data, error } = await supabase
    .from("resumen_lotes_emision")
    .select(columnasLote)
    .in("id", lotes.filas.map((l) => l.id))
    .order("creado_en", { ascending: false })
    .order("id", { ascending: false })
    .overrideTypes<ResumenLote[], { merge: false }>();
  if (error) fallo("los lotes de emisión", error);
  return { filas: data, total: lotes.total };
}

export async function areaDeLote(supabase: SupabaseClient, id: string): Promise<string | null> {
  const { data, error } = await supabase.from("lotes_emision").select("area_id").eq("id", id).maybeSingle();
  if (error) fallo("el lote", error);
  return (data?.area_id as string | undefined) ?? null;
}

export async function leerLote(supabase: SupabaseClient, id: string): Promise<ResumenLote | null> {
  const { data, error } = await supabase.from("resumen_lotes_emision").select(columnasLote).eq("id", id).maybeSingle<ResumenLote>();
  if (error) fallo("el lote", error);
  return data;
}

// Candidatos de un lote filtrados y paginados en la base, por apellido.
export async function listarEmisiones(
  supabase: SupabaseClient,
  loteId: string,
  filtro: { estado: EstadoEmision | null; q: string },
  pagina: number,
): Promise<Pagina<Emision>> {
  return paginar<Emision>(() => {
    let consulta = supabase
      .from("emisiones")
      .select(
        "id, alumno_id, plan_id, periodo_desde, periodo_hasta, estado, motivo, cargo_id, importe_centavos, aplicado_centavos, pendiente_centavos, intentos, alumnos!inner(nombres, apellidos), planes(nombre)",
        { count: "exact" },
      )
      .eq("lote_id", loteId);
    if (filtro.estado) consulta = consulta.eq("estado", filtro.estado);
    // Misma búsqueda sin tildes que el listado de alumnos.
    for (const patron of patronesBusqueda(filtro.q)) consulta = consulta.ilike("alumnos.busqueda", patron);
    return consulta.order("alumnos(apellidos)").order("alumnos(nombres)").order("id");
  }, pagina, "los candidatos del lote");
}
