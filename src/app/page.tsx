import { redirect } from "next/navigation";
import { inicioDe } from "../modules/cuenta/acceso/credenciales";
import { espaciosDe } from "../modules/cuenta/acceso/espacios";
import { createSupabaseServerClient } from "../shared/supabase/server";

export default async function Raiz() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  redirect(data.user ? inicioDe[(await espaciosDe(supabase))[0]] : "/acceso");
}
