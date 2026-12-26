import type { SupabaseClient } from "@supabase/supabase-js";
import { paginar, patronesBusqueda, type Pagina } from "../../../shared/listados";
import type { FiltrosAlumnos } from "./listados";
import { esUuid } from "./validacion";
import { estaVigente } from "./vigencia";

// Lecturas administrativas con la sesión de la persona: RLS solo devuelve
// filas si la base la reconoce como administradora vigente.

export type Categoria = { id: string; nombre: string; orden: number; archivado_en: string | null };
export type Grupo = { id: string; nombre: string; categoria_id: string; archivado_en: string | null; sede: string };
export type Familia = { id: string; nombre: string; archivado_en: string | null };

export type ResumenAlumno = {
  id: string;
  nombres: string;
  apellidos: string;
  categoria: string;
  grupo: string | null;
  familias: string[];
  archivado: boolean;
};

type VinculoFila = { familia_id: string; vigente_desde: string; revocado_en: string | null; familia: { nombre: string } | null };
type AsignacionFila = {
  id: string;
  grupo_id: string;
  principal: boolean;
  vigente_desde: string;
  vigente_hasta: string | null;
  grupo: { nombre: string } | null;
};
type MatriculaFila = {
  id: string;
  fecha_alta: string;
  fecha_baja: string | null;
  sede: { nombre: string } | null;
  asignaciones_grupo: AsignacionFila[];
};
type AlumnoFila = {
  id: string;
  nombres: string;
  apellidos: string;
  categoria_id: string;
  archivado_en: string | null;
  creado_en: string;
  categoria: { nombre: string } | null;
  familia_alumnos: VinculoFila[];
  matriculas: MatriculaFila[];
};

const columnasAlumno = `id, nombres, apellidos, categoria_id, archivado_en, creado_en,
  categoria:categorias(nombre),
  familia_alumnos(familia_id, vigente_desde, revocado_en, familia:familias(nombre)),
  matriculas(id, fecha_alta, fecha_baja, sede:sedes(nombre),
    asignaciones_grupo(id, grupo_id, principal, vigente_desde, vigente_hasta, grupo:grupos(nombre)))`;

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

function matriculaAbierta(alumno: AlumnoFila) {
  return alumno.matriculas.find((m) => m.fecha_baja === null) ?? null;
}

function grupoVigente(matricula: MatriculaFila | null) {
  return matricula?.asignaciones_grupo.find((a) => a.principal && a.vigente_hasta === null) ?? null;
}

function vinculosVigentes(alumno: AlumnoFila) {
  return alumno.familia_alumnos.filter((v) => estaVigente(v.vigente_desde, v.revocado_en));
}

function resumenAlumno(alumno: AlumnoFila): ResumenAlumno {
  return {
    id: alumno.id,
    nombres: alumno.nombres,
    apellidos: alumno.apellidos,
    categoria: alumno.categoria?.nombre ?? "",
    grupo: grupoVigente(matriculaAbierta(alumno))?.grupo?.nombre ?? null,
    familias: vinculosVigentes(alumno).map((v) => v.familia?.nombre ?? ""),
    archivado: alumno.archivado_en !== null,
  };
}

// Una página de alumnos filtrada en la base: estado, nombres o apellidos sin
// tildes ni mayúsculas y categoría. Orden por apellidos y nombres con desempate por id.
export async function buscarAlumnos(supabase: SupabaseClient, filtros: FiltrosAlumnos): Promise<Pagina<ResumenAlumno>> {
  const consulta = () => {
    let c = supabase.from("alumnos").select(columnasAlumno, { count: "exact" });
    c = filtros.estado === "archivados" ? c.not("archivado_en", "is", null) : c.is("archivado_en", null);
    for (const patron of patronesBusqueda(filtros.q)) c = c.ilike("busqueda", patron);
    if (filtros.categoria) c = c.eq("categoria_id", filtros.categoria);
    return c.order("apellidos").order("nombres").order("id");
  };
  const pagina = await paginar<AlumnoFila>(consulta, filtros.pagina, "los alumnos");
  return { filas: pagina.filas.map(resumenAlumno), total: pagina.total };
}

export type DetalleAlumno = {
  id: string;
  nombres: string;
  apellidos: string;
  categoriaId: string;
  categoria: string;
  archivadoEn: string | null;
  familias: { id: string; nombre: string; desde: string }[];
  matricula: { sede: string; desde: string } | null;
  grupoActual: { id: string; nombre: string; desde: string } | null;
  historialGrupos: { id: string; nombre: string; desde: string; hasta: string | null }[];
  registro: { id: number; accion: string; detalle: Record<string, unknown>; creado_en: string }[];
};

export async function obtenerAlumno(supabase: SupabaseClient, id: string): Promise<DetalleAlumno | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase
    .from("alumnos")
    .select(columnasAlumno)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<AlumnoFila, { merge: false }>();
  if (error) fallo("el alumno", error);
  if (!data) return null;

  const registro = await supabase
    .from("registro_cambios")
    .select("id, accion, detalle, creado_en")
    .eq("alumno_id", id)
    .order("id", { ascending: false });
  if (registro.error) fallo("el historial", registro.error);

  const matricula = matriculaAbierta(data);
  const actual = grupoVigente(matricula);
  const asignaciones = data.matriculas.flatMap((m) => m.asignaciones_grupo);
  asignaciones.sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));

  return {
    id: data.id,
    nombres: data.nombres,
    apellidos: data.apellidos,
    categoriaId: data.categoria_id,
    categoria: data.categoria?.nombre ?? "",
    archivadoEn: data.archivado_en,
    familias: vinculosVigentes(data).map((v) => ({ id: v.familia_id, nombre: v.familia?.nombre ?? "", desde: v.vigente_desde })),
    matricula: matricula ? { sede: matricula.sede?.nombre ?? "", desde: matricula.fecha_alta } : null,
    grupoActual: actual ? { id: actual.grupo_id, nombre: actual.grupo?.nombre ?? "", desde: actual.vigente_desde } : null,
    historialGrupos: asignaciones.map((a) => ({ id: a.id, nombre: a.grupo?.nombre ?? "", desde: a.vigente_desde, hasta: a.vigente_hasta })),
    registro: registro.data,
  };
}

export async function listarCategorias(supabase: SupabaseClient): Promise<Categoria[]> {
  const { data, error } = await supabase.from("categorias").select("id, nombre, orden, archivado_en").order("orden").order("nombre");
  if (error) fallo("las categorías", error);
  return data;
}

export async function listarGrupos(supabase: SupabaseClient): Promise<Grupo[]> {
  const { data, error } = await supabase
    .from("grupos")
    .select("id, nombre, categoria_id, archivado_en, sede:sedes(nombre)")
    .order("nombre")
    .overrideTypes<(Omit<Grupo, "sede"> & { sede: { nombre: string } | null })[], { merge: false }>();
  if (error) fallo("los grupos", error);
  return data.map(({ sede, ...grupo }) => ({ ...grupo, sede: sede?.nombre ?? "" }));
}

export async function listarFamilias(supabase: SupabaseClient): Promise<Familia[]> {
  const { data, error } = await supabase.from("familias").select("id, nombre, archivado_en").order("nombre");
  if (error) fallo("las familias", error);
  return data;
}

// Grupos activos agrupados por categoría activa, en el orden del catálogo.
export function gruposPorCategoria(categorias: Categoria[], grupos: Grupo[]) {
  return categorias
    .filter((c) => c.archivado_en === null)
    .map((c) => ({ categoria: c, grupos: grupos.filter((g) => g.categoria_id === c.id && g.archivado_en === null) }))
    .filter((bloque) => bloque.grupos.length > 0);
}
