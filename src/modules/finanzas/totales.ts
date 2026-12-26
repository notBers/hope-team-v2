import type { SupabaseClient } from "@supabase/supabase-js";

// Totales financieros agregados en PostgreSQL (T020). La API corta cada lista
// en 1.000 filas, así que un saldo nunca se suma a partir de filas recibidas.
// Las funciones usan la sesión de quien consulta: RLS decide qué entra en la
// suma. Con corte aplican las mismas reglas que el reporte financiero.

export type SaldoCargos = { cargos: number; aplicado: number; pendiente: number; cantidad: number };
export type SaldoFamilia = { familia_id: string; pagado: number; aplicado: number; a_favor: number; pendiente_alumnos: number; pagos: number };
export type SaldoCuenta = { cuenta_id: string; saldo: number; movimientos: number };

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo calcular ${que}: ${error.message}`);
}

const argumentos = (corte?: string) => (corte ? { p_corte: corte } : {});

export async function saldoCargos(supabase: SupabaseClient, corte?: string): Promise<SaldoCargos> {
  const { data, error } = await supabase.rpc("saldo_cargos", argumentos(corte)).single<SaldoCargos>();
  if (error) fallo("la deuda", error);
  return data;
}

export async function saldosFamilias(supabase: SupabaseClient, corte?: string): Promise<Map<string, SaldoFamilia>> {
  const { data, error } = await supabase.rpc("saldos_familias", argumentos(corte));
  if (error) fallo("los saldos de las cuentas", error);
  return new Map((data as SaldoFamilia[]).map((f) => [f.familia_id, f]));
}

export async function saldosCuentas(supabase: SupabaseClient, corte?: string, areaId?: string): Promise<Map<string, SaldoCuenta>> {
  const { data, error } = await supabase.rpc("saldos_cuentas", { ...argumentos(corte), ...(areaId ? { p_area: areaId } : {}) });
  if (error) fallo("los saldos de las cuentas", error);
  return new Map((data as SaldoCuenta[]).map((c) => [c.cuenta_id, c]));
}
