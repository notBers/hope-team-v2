import type { SupabaseClient } from "@supabase/supabase-js";
import type { EstadoSolicitud } from "./reglas";

export type Servicio = {
  id: string;
  area_id: string;
  area: string;
  nombre: string;
  descripcion: string | null;
  periodicidad: string;
  modo: "directo" | "aprobacion" | "voucher";
  tarifa_centavos: number | null;
};

export type Solicitud = {
  id: string;
  area_id: string;
  familia_id: string;
  alumno_id: string | null;
  plan_id: string;
  servicio: string;
  cantidad: number;
  importe_centavos: number | null;
  fecha_deseada: string | null;
  nota: string | null;
  estado: EstadoSolicitud;
  motivo: string | null;
  cargo_id: string | null;
  voucher_id: string | null;
  creado_en: string;
};

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function catalogo(supabase: SupabaseClient): Promise<Servicio[]> {
  const { data, error } = await supabase.rpc("catalogo_servicios");
  if (error) fallo("el catálogo", error);
  return (data ?? []) as Servicio[];
}

const columnas = "id, area_id, familia_id, alumno_id, plan_id, servicio, cantidad, importe_centavos, fecha_deseada, nota, estado, motivo, cargo_id, voucher_id, creado_en";

export async function solicitudesDeCuentas(supabase: SupabaseClient, familias: string[]): Promise<Solicitud[]> {
  if (familias.length === 0) return [];
  const { data, error } = await supabase.from("solicitudes_servicio").select(columnas).in("familia_id", familias).order("creado_en", { ascending: false }).limit(50);
  if (error) fallo("tus solicitudes", error);
  return data as Solicitud[];
}

export type SolicitudDeArea = Solicitud & { cuenta: string; alumno: string | null; periodicidad: string };

export async function solicitudesDeArea(supabase: SupabaseClient, area: string, estados: readonly EstadoSolicitud[]): Promise<SolicitudDeArea[]> {
  const { data, error } = await supabase
    .from("solicitudes_servicio")
    .select(columnas)
    .eq("area_id", area)
    .in("estado", [...estados])
    .order("creado_en", { ascending: estados.includes("solicitada") })
    .limit(100);
  if (error) fallo("las solicitudes", error);
  const filas = data as Solicitud[];
  if (filas.length === 0) return [];
  const unicos = (ids: (string | null)[]) => [...new Set(ids.filter((x): x is string => x !== null))];
  const [familias, alumnos, planes] = await Promise.all([
    supabase.from("familias").select("id, nombre").in("id", unicos(filas.map((f) => f.familia_id))),
    supabase.from("alumnos").select("id, nombres, apellidos").in("id", unicos(filas.map((f) => f.alumno_id))),
    supabase.from("planes").select("id, periodicidad").in("id", unicos(filas.map((f) => f.plan_id))),
  ]);
  if (familias.error) fallo("las cuentas", familias.error);
  if (planes.error) fallo("los servicios", planes.error);
  const cuenta = new Map(familias.data.map((f) => [f.id as string, f.nombre as string]));
  const rider = new Map((alumnos.data ?? []).map((a) => [a.id as string, `${a.nombres} ${a.apellidos}`]));
  const periodo = new Map(planes.data.map((p) => [p.id as string, p.periodicidad as string]));
  return filas.map((f) => ({ ...f, cuenta: cuenta.get(f.familia_id) ?? "Cuenta", alumno: (f.alumno_id && rider.get(f.alumno_id)) || null, periodicidad: periodo.get(f.plan_id) ?? "unica" }));
}
