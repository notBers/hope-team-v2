import type { SupabaseClient } from "@supabase/supabase-js";
import type { Modalidad, Periodicidad, ReglaCobro, TipoBeneficio, TipoPlan } from "./validacion";
import type { TarifaFila } from "./vigencia";

// Lecturas con la sesión de la persona: RLS solo devuelve filas a la
// administración vigente.

export type Tarifa = TarifaFila & { creado_en: string; motivo_anulacion: string | null };
export type Plan = {
  id: string;
  nombre: string;
  tipo: TipoPlan;
  periodicidad: Periodicidad;
  archivado_en: string | null;
  area_id: string;
  descripcion: string | null;
  solicitable: boolean;
  modo_solicitud: "directo" | "aprobacion" | "voucher";
  tarifas: Tarifa[];
};

export type PlanAlumno = {
  id: string;
  plan_id: string;
  vigente_desde: string;
  vigente_hasta: string | null;
  anulado_en: string | null;
  motivo_anulacion: string | null;
};

export type Beneficio = PlanAlumno & {
  asignacion_id: string;
  tipo: TipoBeneficio;
  modalidad: Modalidad;
  porcentaje: number | null;
  importe_centavos: number | null;
  motivo: string;
};

export type Regla = { clave: ReglaCobro; porcentaje: number | null; opcion: "no_acumula" | "acumula" | null; actualizado_en: string | null };

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function listarPlanes(supabase: SupabaseClient, areaId?: string): Promise<Plan[]> {
  let consulta = supabase
    .from("planes")
    .select(
      "id, nombre, tipo, periodicidad, archivado_en, area_id, descripcion, solicitable, modo_solicitud, tarifas(id, importe_centavos, vigente_desde, anulada_en, creado_en, motivo_anulacion)",
    );
  if (areaId) consulta = consulta.eq("area_id", areaId);
  const { data, error } = await consulta
    .order("tipo")
    .order("nombre")
    .overrideTypes<Plan[], { merge: false }>();
  if (error) fallo("los planes", error);
  for (const plan of data) plan.tarifas.sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde) || b.creado_en.localeCompare(a.creado_en));
  return data;
}

export async function listarReglas(supabase: SupabaseClient): Promise<Regla[]> {
  const { data, error } = await supabase.from("reglas_cobro").select("clave, porcentaje, opcion, actualizado_en").overrideTypes<Regla[], { merge: false }>();
  if (error) fallo("las reglas de cobro", error);
  return data;
}

// Planes y beneficios de todas las matrículas del alumno, del más reciente al más antiguo.
export async function obtenerAcuerdos(supabase: SupabaseClient, alumnoId: string) {
  const columnas = "id, plan_id, vigente_desde, vigente_hasta, anulado_en, motivo_anulacion, matricula:matriculas!inner(alumno_id)";
  const [planes, beneficios] = await Promise.all([
    supabase
      .from("matricula_planes")
      .select(columnas)
      .eq("matricula.alumno_id", alumnoId)
      .order("vigente_desde", { ascending: false })
      .order("creado_en", { ascending: false })
      .overrideTypes<PlanAlumno[], { merge: false }>(),
    supabase
      .from("beneficios")
      .select("id, plan_id, vigente_desde, vigente_hasta, anulado_en, motivo_anulacion, asignacion_id, tipo, modalidad, porcentaje, importe_centavos, motivo, asignacion:matricula_planes!inner(matricula:matriculas!inner(alumno_id))")
      .eq("asignacion.matricula.alumno_id", alumnoId)
      .order("vigente_desde", { ascending: false })
      .order("creado_en", { ascending: false })
      .overrideTypes<Beneficio[], { merge: false }>(),
  ]);
  if (planes.error) fallo("los planes del alumno", planes.error);
  if (beneficios.error) fallo("los beneficios del alumno", beneficios.error);
  return { planes: planes.data, beneficios: beneficios.data };
}
