import type { SupabaseClient } from "@supabase/supabase-js";
import { paginar, patronesBusqueda, type Pagina } from "../../../shared/listados";
import type { EstadoAlumno } from "../alumnos";
import type { FiltrosAlumnos } from "./listados";
import { esUuid } from "./validacion";
import { estaVigente } from "./vigencia";

// Lecturas administrativas con la sesión de la persona: RLS solo devuelve
// filas si la base reconoce su permiso.

export type Categoria = { id: string; nombre: string; orden: number; descripcion: string | null; archivado_en: string | null };
export type Familia = { id: string; nombre: string; archivado_en: string | null };

export type ResumenAlumno = {
  id: string;
  nombres: string;
  apellidos: string;
  matricula: string;
  estado: EstadoAlumno;
  categoria: string;
  cuentas: string[];
  archivado: boolean;
  fotoId: string | null;
};

type VinculoFila = { familia_id: string; vigente_desde: string; revocado_en: string | null; familia: { nombre: string } | null };
type AlumnoFila = {
  id: string;
  nombres: string;
  apellidos: string;
  matricula: string;
  estado: EstadoAlumno;
  categoria_id: string;
  archivado_en: string | null;
  categoria: { nombre: string } | null;
  familia_alumnos: VinculoFila[];
  fotos_perfil?: { id: string; estado: string }[];
};

const columnasAlumno = `id, nombres, apellidos, matricula, estado, categoria_id, archivado_en,
  categoria:categorias(nombre),
  familia_alumnos(familia_id, vigente_desde, revocado_en, familia:familias(nombre))`;

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

function vinculosVigentes(alumno: AlumnoFila) {
  return alumno.familia_alumnos.filter((v) => estaVigente(v.vigente_desde, v.revocado_en));
}

// Una página de alumnos filtrada en la base: estado, nombres o apellidos sin
// tildes ni mayúsculas y categoría. Orden por apellidos y nombres con desempate por id.
export async function buscarAlumnos(supabase: SupabaseClient, filtros: FiltrosAlumnos): Promise<Pagina<ResumenAlumno>> {
  const consulta = () => {
    let c = supabase.from("alumnos").select(`${columnasAlumno}, fotos_perfil(id, estado)`, { count: "exact" });
    c = filtros.estado === "archivados" ? c.not("archivado_en", "is", null) : c.is("archivado_en", null);
    if (filtros.estado !== "archivados" && filtros.estado !== "todos") c = c.eq("estado", filtros.estado);
    for (const patron of patronesBusqueda(filtros.q)) c = c.ilike("busqueda", patron);
    if (filtros.categoria) c = c.eq("categoria_id", filtros.categoria);
    return c.order("apellidos").order("nombres").order("id");
  };
  const pagina = await paginar<AlumnoFila>(consulta, filtros.pagina, "los alumnos");
  return {
    total: pagina.total,
    filas: pagina.filas.map((a) => ({
      id: a.id,
      nombres: a.nombres,
      apellidos: a.apellidos,
      matricula: a.matricula,
      estado: a.estado,
      categoria: a.categoria?.nombre ?? "",
      cuentas: vinculosVigentes(a).map((v) => v.familia?.nombre ?? ""),
      archivado: a.archivado_en !== null,
      fotoId: a.fotos_perfil?.find((f) => f.estado === "vigente")?.id ?? null,
    })),
  };
}

export type DetalleAlumno = {
  id: string;
  nombres: string;
  apellidos: string;
  matricula: string;
  estado: EstadoAlumno;
  categoriaId: string;
  categoria: string;
  archivadoEn: string | null;
  familias: { id: string; nombre: string; desde: string }[];
  // Matrícula abierta: sin ella (baja) no se asignan planes.
  inscripcion: { desde: string } | null;
  registro: { id: number; accion: string; detalle: Record<string, unknown>; creado_en: string }[];
};

export async function obtenerAlumno(supabase: SupabaseClient, id: string): Promise<DetalleAlumno | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase.from("alumnos").select(columnasAlumno).eq("id", id).maybeSingle().overrideTypes<AlumnoFila, { merge: false }>();
  if (error) fallo("el alumno", error);
  if (!data) return null;

  const [registro, inscripcion] = await Promise.all([
    supabase.from("registro_cambios").select("id, accion, detalle, creado_en").eq("alumno_id", id).order("id", { ascending: false }).limit(100),
    supabase.from("matriculas").select("fecha_alta").eq("alumno_id", id).is("fecha_baja", null).maybeSingle<{ fecha_alta: string }>(),
  ]);
  if (registro.error) fallo("el historial", registro.error);
  if (inscripcion.error) fallo("la inscripción", inscripcion.error);

  return {
    id: data.id,
    nombres: data.nombres,
    apellidos: data.apellidos,
    matricula: data.matricula,
    estado: data.estado,
    categoriaId: data.categoria_id,
    categoria: data.categoria?.nombre ?? "",
    archivadoEn: data.archivado_en,
    familias: vinculosVigentes(data).map((v) => ({ id: v.familia_id, nombre: v.familia?.nombre ?? "", desde: v.vigente_desde })),
    inscripcion: inscripcion.data ? { desde: inscripcion.data.fecha_alta } : null,
    registro: registro.data,
  };
}

export async function listarCategorias(supabase: SupabaseClient): Promise<Categoria[]> {
  const { data, error } = await supabase.from("categorias").select("id, nombre, orden, descripcion, archivado_en").order("orden").order("nombre");
  if (error) fallo("las categorías", error);
  return data;
}

// Alumnos no archivados ni dados de baja por categoría.
export async function contarPorCategoria(supabase: SupabaseClient, categorias: Categoria[]): Promise<Map<string, number>> {
  const conteos = await Promise.all(
    categorias.map(async (c) => {
      const { count, error } = await supabase
        .from("alumnos")
        .select("id", { count: "exact", head: true })
        .eq("categoria_id", c.id)
        .eq("estado", "activo")
        .is("archivado_en", null);
      if (error) fallo("los alumnos por categoría", error);
      return [c.id, count ?? 0] as const;
    }),
  );
  return new Map(conteos);
}

export async function listarFamilias(supabase: SupabaseClient): Promise<Familia[]> {
  const { data, error } = await supabase.from("familias").select("id, nombre, archivado_en").order("nombre");
  if (error) fallo("las cuentas", error);
  return data;
}

export type PausaPlan = { id: string; asignacion_id: string; desde: string; hasta: string; motivo: string; anulada_en: string | null };

export async function listarPausas(supabase: SupabaseClient, asignaciones: string[]): Promise<PausaPlan[]> {
  if (asignaciones.length === 0) return [];
  const { data, error } = await supabase
    .from("pausas_plan")
    .select("id, asignacion_id, desde, hasta, motivo, anulada_en")
    .in("asignacion_id", asignaciones)
    .order("desde", { ascending: false });
  if (error) fallo("las pausas", error);
  return data as PausaPlan[];
}

export type Bicicleta = {
  id: string;
  alumno_id: string | null;
  marca: string;
  modelo: string;
  tipo: string;
  anio: number | null;
  talla: string | null;
  rodada: string | null;
  color: string | null;
  serie: string | null;
  archivada_en: string | null;
};

// De un alumno (las suyas) o de una cuenta completa.
export async function listarBicicletas(supabase: SupabaseClient, filtro: { alumno: string } | { familia: string }): Promise<Bicicleta[]> {
  const consulta = supabase.from("bicicletas").select("id, alumno_id, marca, modelo, tipo, anio, talla, rodada, color, serie, archivada_en").is("archivada_en", null);
  const { data, error } = await ("alumno" in filtro ? consulta.eq("alumno_id", filtro.alumno) : consulta.eq("familia_id", filtro.familia)).order("marca");
  if (error) fallo("las bicicletas", error);
  return data as Bicicleta[];
}

export type VoucherCuenta = { id: string; numero: number; titulo: string; estado: string; prometido_para: string | null };

// Vouchers de una cuenta; RLS limita al área que consulta.
export async function listarVouchersCuenta(supabase: SupabaseClient, familiaId: string): Promise<VoucherCuenta[]> {
  const { data, error } = await supabase
    .from("vouchers")
    .select("id, numero, titulo, estado, prometido_para")
    .eq("familia_id", familiaId)
    .order("numero", { ascending: false })
    .limit(20);
  if (error) fallo("los vouchers", error);
  return data as VoucherCuenta[];
}
