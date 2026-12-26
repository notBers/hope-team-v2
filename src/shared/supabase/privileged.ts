import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readSupabaseConfig } from "./config";

export function createPrivilegedSupabaseClient() {
  const { url } = readSupabaseConfig();
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) throw new Error("Falta SUPABASE_SECRET_KEY para el almacenamiento privado.");
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
