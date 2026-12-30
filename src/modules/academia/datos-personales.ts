import type { SupabaseClient } from "@supabase/supabase-js";

// Datos personales, contacto de emergencia y expediente médico. RLS los entrega
// solo al área deportiva y a la cuenta del alumno.

export const clavesPersonales = [
  "apodo",
  "fecha_nacimiento",
  "fecha_ingreso",
  "telefono",
  "padre",
  "madre",
  "emergencia_nombre",
  "emergencia_telefono",
  "emergencia_parentesco",
] as const;
export const clavesMedicas = ["tipo_sangre", "alergias", "condiciones", "medicamentos", "seguro", "poliza", "hospital"] as const;
export type ClaveDato = (typeof clavesPersonales)[number] | (typeof clavesMedicas)[number];
export type DatosPersonales = Record<ClaveDato, string>;

export async function obtenerDatosPersonales(supabase: SupabaseClient, alumnoId: string): Promise<DatosPersonales> {
  const [datos, medico] = await Promise.all([
    supabase.from("alumno_datos").select(clavesPersonales.join(", ")).eq("alumno_id", alumnoId).maybeSingle<Record<string, string | null>>(),
    supabase.from("alumno_medico").select(clavesMedicas.join(", ")).eq("alumno_id", alumnoId).maybeSingle<Record<string, string | null>>(),
  ]);
  const error = datos.error ?? medico.error;
  if (error) throw new Error(`No se pudieron cargar los datos del alumno: ${error.message}`);
  return Object.fromEntries(
    [...clavesPersonales, ...clavesMedicas].map((clave) => [clave, datos.data?.[clave] ?? medico.data?.[clave] ?? ""]),
  ) as DatosPersonales;
}

export function edad(nacimiento: string, hoy: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nacimiento)) return null;
  const anios = Number(hoy.slice(0, 4)) - Number(nacimiento.slice(0, 4));
  return hoy.slice(5) < nacimiento.slice(5) ? anios - 1 : anios;
}
