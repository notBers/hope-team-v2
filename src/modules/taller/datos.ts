import type { SupabaseClient } from "@supabase/supabase-js";
import { esUuid } from "../academia/admin/validacion";
import type { Grupo } from "./estados";
import type { Bicicleta, Detalle, Lista, Mecanico } from "./tipos";

// Lecturas del taller con la sesión de quien consulta: la base decide qué ve.

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export async function listarVouchers(
  supabase: SupabaseClient,
  { grupo = "activos", texto, mecanico, familia, limite = 50, desplazamiento = 0 }: { grupo?: Grupo | "todos"; texto?: string; mecanico?: string | null; familia?: string | null; limite?: number; desplazamiento?: number } = {},
): Promise<Lista> {
  const { data, error } = await supabase.rpc("vouchers_visibles", {
    p_grupo: grupo,
    p_texto: texto || null,
    p_mecanico: mecanico ?? null,
    p_familia: familia ?? null,
    p_limite: limite,
    p_desplazamiento: desplazamiento,
  });
  if (error) fallo("los trabajos", error);
  return data as Lista;
}

// Nulo si no existe o no hay acceso: quien llama responde 404.
export async function detalleVoucher(supabase: SupabaseClient, id: string): Promise<Detalle | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase.rpc("voucher_detalle", { p_voucher: id });
  if (error) fallo("el trabajo", error);
  return (data as Detalle | null) ?? null;
}

export async function listarMecanicos(supabase: SupabaseClient, { archivados = false } = {}): Promise<Mecanico[]> {
  let consulta = supabase.from("mecanicos").select("id, nombre, user_id, puede_cotizar, archivado_en").order("nombre");
  if (!archivados) consulta = consulta.is("archivado_en", null);
  const { data, error } = await consulta;
  if (error) fallo("los mecánicos", error);
  return data as Mecanico[];
}

export type BicicletaPropia = Bicicleta & { familia_id: string; alumno_id: string | null; archivada_en: string | null };

export async function listarBicicletas(supabase: SupabaseClient, familias: string[]): Promise<BicicletaPropia[]> {
  if (familias.length === 0) return [];
  const { data, error } = await supabase
    .from("bicicletas")
    .select("id, familia_id, alumno_id, marca, modelo, tipo, anio, talla, rodada, color, serie, notas, archivada_en")
    .in("familia_id", familias)
    .order("creado_en", { ascending: false });
  if (error) fallo("las bicicletas", error);
  return data as BicicletaPropia[];
}

export type Cuenta = { id: string; nombre: string };

export async function listarCuentasPropias(supabase: SupabaseClient): Promise<Cuenta[]> {
  // RLS deja ver más a la administración: aquí solo cuentan las membresías propias.
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return [];
  const { data, error } = await supabase.from("familia_miembros").select("familia_id").eq("user_id", sesion.user.id);
  if (error) fallo("tus cuentas", error);
  const ids = [...new Set(data.map((m) => m.familia_id as string))];
  if (ids.length === 0) return [];
  const cuentas = await supabase.from("familias").select("id, nombre").in("id", ids).is("archivado_en", null).order("nombre");
  if (cuentas.error) fallo("tus cuentas", cuentas.error);
  return cuentas.data as Cuenta[];
}

export type Rider = { id: string; nombre: string; familia_id: string };

export async function listarRiders(supabase: SupabaseClient, familias: string[]): Promise<Rider[]> {
  if (familias.length === 0) return [];
  const vinculos = await supabase.from("familia_alumnos").select("familia_id, alumno_id").in("familia_id", familias).is("revocado_en", null);
  if (vinculos.error) fallo("los riders", vinculos.error);
  if (vinculos.data.length === 0) return [];
  const alumnos = await supabase.from("alumnos").select("id, nombres, apellidos").in("id", vinculos.data.map((v) => v.alumno_id as string));
  // Un cliente sin permiso sobre alumnos (área sin academia) sigue pudiendo recibir la bici.
  if (alumnos.error) return [];
  const nombres = new Map(alumnos.data.map((a) => [a.id as string, `${a.nombres} ${a.apellidos}`]));
  return vinculos.data
    .filter((v) => nombres.has(v.alumno_id as string))
    .map((v) => ({ id: v.alumno_id as string, nombre: nombres.get(v.alumno_id as string)!, familia_id: v.familia_id as string }));
}

// Qué trabajos son de clientes externos (gente que no está en el equipo).
export async function vouchersDeExternos(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase.from("vouchers").select("id, familias!vouchers_familia_id_fkey!inner(externa)").in("id", ids).eq("familias.externa", true);
  if (error) throw new Error(`No se pudieron cargar los clientes: ${error.message}`);
  return new Set(data.map((v) => v.id as string));
}
