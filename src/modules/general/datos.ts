import type { SupabaseClient } from "@supabase/supabase-js";
import type { Area } from "../areas/tipos";
import type { PermisoArea, FiltrosAuditoria } from "./validacion";

// Lecturas de la administración general. El dinero solo se pide para las áreas
// que la cuenta puede consultar; la base lo vuelve a comprobar.

export type Tablero = {
  por_cobrar_centavos: number;
  vencido_centavos: number;
  vencidos: number;
  por_revisar: number;
  por_revisar_centavos: number;
  cobrado_mes_centavos: number;
  a_favor_centavos: number;
  saldo_cuentas_centavos: number;
  meses: { mes: string; emitido: number; cobrado: number; gastado: number }[];
  // Equipo
  alumnos_activos?: number;
  alumnos_suspendidos?: number;
  altas_mes?: number;
  sin_plan?: number;
  documentos_pendientes?: number;
  // Tienda y taller
  vouchers?: Record<string, number>;
  atrasados?: number;
  sin_mecanico?: number;
  pedidos_por_entregar?: number;
  inventario_bajo?: unknown[];
  // Ambas
  solicitudes?: number;
};

export async function tableroDeArea(supabase: SupabaseClient, area: Area): Promise<Tablero | null> {
  const funcion = area.modulos.includes("academia") ? "tablero_equipo" : area.modulos.includes("taller") ? "tablero_comercial" : null;
  if (!funcion) return null;
  const { data, error } = await supabase.rpc(funcion);
  if (error) throw new Error(`No se pudo leer el tablero de ${area.nombre}: ${error.message}`);
  return data as Tablero;
}

export type Administrador = { user_id: string; nombre: string; email: string; general: boolean; activo: boolean; areas: PermisoArea[] };
export type Entrenador = { id: string; user_id: string | null; nombre: string; email: string | null; activo: boolean };
export type Mecanico = Entrenador & { puede_cotizar: boolean };
export type Personal = { administradores: Administrador[]; entrenadores: Entrenador[]; mecanicos: Mecanico[] };

export async function leerPersonal(supabase: SupabaseClient): Promise<Personal> {
  const { data, error } = await supabase.rpc("general_personal");
  if (error) throw new Error(`No se pudo leer el personal: ${error.message}`);
  return data as Personal;
}

export type AreaFinanciera = {
  id: string;
  clave: string;
  nombre: string;
  responsable: string;
  instrucciones_pago: string | null;
  bloquea_vencidos: boolean;
  modulos: string[];
};

export async function listarAreas(supabase: SupabaseClient): Promise<AreaFinanciera[]> {
  const [areas, modulos] = await Promise.all([
    supabase.from("areas_financieras").select("id, clave, nombre, responsable, instrucciones_pago, bloquea_vencidos").order("orden").order("nombre"),
    supabase.from("modulos_area").select("modulo, area_id").order("modulo"),
  ]);
  if (areas.error) throw new Error(`No se pudieron leer las áreas: ${areas.error.message}`);
  if (modulos.error) throw new Error(`No se pudieron leer los módulos: ${modulos.error.message}`);
  return areas.data.map((a) => ({ ...(a as Omit<AreaFinanciera, "modulos">), modulos: modulos.data.filter((m) => m.area_id === a.id).map((m) => m.modulo as string) }));
}

export type Cambio = { id: number; entidad: string; accion: string; detalle: Record<string, unknown>; actor: string; area_id: string | null; creado_en: string };

export async function leerCambios(supabase: SupabaseClient, f: FiltrosAuditoria, tamano: number): Promise<{ filas: Cambio[]; total: number }> {
  let consulta = supabase.from("registro_cambios").select("id, entidad, accion, detalle, actor, area_id, creado_en", { count: "exact" });
  if (f.entidad) consulta = consulta.eq("entidad", f.entidad);
  if (f.area === "general") consulta = consulta.is("area_id", null);
  else if (f.area) consulta = consulta.eq("area_id", f.area);
  // Días del centro de México (UTC−6, sin horario de verano).
  if (f.desde) consulta = consulta.gte("creado_en", `${f.desde}T00:00:00-06:00`);
  if (f.hasta) consulta = consulta.lte("creado_en", `${f.hasta}T23:59:59.999-06:00`);
  const desde = (f.pagina - 1) * tamano;
  const { data, error, count, status } = await consulta.order("creado_en", { ascending: false }).order("id", { ascending: false }).range(desde, desde + tamano - 1);
  // Una página más allá del final no es un fallo: se muestra vacía.
  if (error && status !== 416) throw new Error(`No se pudo leer el registro: ${error.message}`);
  return { filas: (data ?? []) as Cambio[], total: count ?? 0 };
}
