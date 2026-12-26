import type { SupabaseClient } from "@supabase/supabase-js";

export type Alumno = { id: string; nombres: string; apellidos: string; categoria: string };

// La categoría es una referencia estable; la familia ve su nombre vigente.
const columnas = "id, nombres, apellidos, categoria:categorias(nombre)";
type Fila = { id: string; nombres: string; apellidos: string; categoria: { nombre: string } | null };

function aAlumno({ categoria, ...alumno }: Fila): Alumno {
  return { ...alumno, categoria: categoria?.nombre ?? "" };
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esIdValido(id: string): boolean {
  return uuid.test(id);
}

// Las consultas usan la sesión de la familia: RLS decide qué filas existen para ella.
export async function listarAlumnosVinculados(supabase: SupabaseClient): Promise<Alumno[]> {
  const { data, error } = await supabase.from("alumnos").select(columnas).order("nombres").overrideTypes<Fila[], { merge: false }>();
  if (error) throw new Error(`No se pudieron cargar los alumnos: ${error.message}`);
  return data.map(aAlumno);
}

export async function obtenerAlumnoVinculado(supabase: SupabaseClient, id: string): Promise<Alumno | null> {
  if (!esIdValido(id)) return null;
  const { data, error } = await supabase
    .from("alumnos")
    .select(columnas)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<Fila, { merge: false }>();
  if (error) throw new Error(`No se pudo cargar el alumno: ${error.message}`);
  return data ? aAlumno(data) : null;
}

export async function obtenerNombreFamilia(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.from("familias").select("nombre").order("nombre").limit(1).maybeSingle();
  if (error) throw new Error(`No se pudo cargar la familia: ${error.message}`);
  return data?.nombre ?? null;
}

export type ResumenAlumno = { grupo: string | null; planes: string[] };

// Grupo actual y nombres de los planes del alumno, sin importes. La función
// comprueba el vínculo vigente con la sesión de la familia.
export async function obtenerResumenAlumno(supabase: SupabaseClient, id: string): Promise<ResumenAlumno | null> {
  if (!esIdValido(id)) return null;
  const { data, error } = await supabase
    .rpc("familia_ficha_alumno", { p_alumno: id })
    .maybeSingle()
    .overrideTypes<{ grupo: string | null; planes: string[] | null }, { merge: false }>();
  if (error) throw new Error(`No se pudo cargar la ficha del alumno: ${error.message}`);
  return data ? { grupo: data.grupo, planes: data.planes ?? [] } : null;
}
