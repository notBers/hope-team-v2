export type SupabaseConfig = { url: string; publishableKey: string };

// Configuración del cliente de sesión. La clave publicable depende de RLS.
export function readSupabaseConfig(env: Record<string, string | undefined> = process.env): SupabaseConfig {
  const url = env.SUPABASE_URL;
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error("Faltan SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY. Ejecuta `npm run db:env` con Supabase local iniciado.");
  }
  return { url, publishableKey };
}
