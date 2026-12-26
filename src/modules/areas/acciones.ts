"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import { obtenerAreas } from "./areas";
import { COOKIE_AREA } from "./tipos";

export async function cambiarArea(form: FormData) {
  const supabase = await createSupabaseServerClient();
  const area = (await obtenerAreas(supabase)).find((a) => a.id === form.get("area"));
  if (area) (await cookies()).set(COOKIE_AREA, area.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/admin", maxAge: 60 * 60 * 24 * 180 });
  redirect("/admin");
}
