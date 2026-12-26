import type { SupabaseClient } from "@supabase/supabase-js";

// La sesión debe venir del enlace de recuperación de la última hora: una
// sesión normal abierta en un equipo compartido no basta para cambiar la
// contraseña sin conocer la actual. Supabase marca en el token (amr) el
// enlace del correo como «otp»; la aplicación no ofrece otros accesos por código.
export async function sesionDeRecuperacion(supabase: SupabaseClient): Promise<boolean> {
  const { data } = await supabase.auth.getClaims();
  const amr = (data?.claims as { amr?: { method?: string; timestamp?: number }[] } | undefined)?.amr ?? [];
  const ahora = Math.floor(Date.now() / 1000);
  return amr.some((m) => (m.method === "recovery" || m.method === "otp") && typeof m.timestamp === "number" && ahora - m.timestamp < 3600);
}
