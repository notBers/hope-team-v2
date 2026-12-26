import type { SupabaseClient } from "@supabase/supabase-js";

export type Alumno = { id: string; nombres: string; apellidos: string; categoria: string; matricula: string; estado: EstadoAlumno };
export type EstadoAlumno = "activo" | "suspendido" | "baja";

export const textoEstadoAlumno: Record<EstadoAlumno, string> = { activo: "Activo", suspendido: "Suspendido", baja: "Baja" };
export const tonoEstadoAlumno: Record<EstadoAlumno, "ok" | "alerta" | "peligro"> = { activo: "ok", suspendido: "alerta", baja: "peligro" };

// La categoría es una referencia estable; la cuenta ve su nombre vigente.
const columnas = "id, nombres, apellidos, matricula, estado, categoria:categorias(nombre)";
type Fila = Omit<Alumno, "categoria"> & { categoria: { nombre: string } | null };

function aAlumno({ categoria, ...alumno }: Fila): Alumno {
  return { ...alumno, categoria: categoria?.nombre ?? "" };
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esIdValido(id: string): boolean {
  return uuid.test(id);
}

// Las consultas usan la sesión de la cuenta: RLS decide qué filas existen para ella.
export async function listarAlumnosVinculados(supabase: SupabaseClient): Promise<Alumno[]> {
  const { data, error } = await supabase.from("alumnos").select(columnas).order("nombres").overrideTypes<Fila[], { merge: false }>();
  if (error) throw new Error(`No se pudieron cargar los alumnos: ${error.message}`);
  return data.map(aAlumno);
}

export async function obtenerAlumnoVinculado(supabase: SupabaseClient, id: string): Promise<Alumno | null> {
  if (!esIdValido(id)) return null;
  const { data, error } = await supabase.from("alumnos").select(columnas).eq("id", id).maybeSingle().overrideTypes<Fila, { merge: false }>();
  if (error) throw new Error(`No se pudo cargar el alumno: ${error.message}`);
  return data ? aAlumno(data) : null;
}

export async function obtenerNombreFamilia(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.from("familias").select("nombre").order("nombre").limit(1).maybeSingle();
  if (error) throw new Error(`No se pudo cargar la cuenta: ${error.message}`);
  return data?.nombre ?? null;
}

export type ResumenAlumnoCuenta = { categoria: string; matricula: string; estado: EstadoAlumno; planes: string[] };

// Categoría, matrícula y nombres de los planes, sin importes. La función comprueba el vínculo vigente.
export async function obtenerResumenAlumno(supabase: SupabaseClient, id: string): Promise<ResumenAlumnoCuenta | null> {
  if (!esIdValido(id)) return null;
  const { data, error } = await supabase
    .rpc("familia_ficha_alumno", { p_alumno: id })
    .maybeSingle()
    .overrideTypes<Omit<ResumenAlumnoCuenta, "planes"> & { planes: string[] | null }, { merge: false }>();
  if (error) throw new Error(`No se pudo cargar la ficha del alumno: ${error.message}`);
  return data ? { ...data, planes: data.planes ?? [] } : null;
}
