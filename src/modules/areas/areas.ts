import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { exigirAdministrador } from "../cuenta/sesion";
import { COOKIE_AREA, elegirArea, type Area, type Modulo } from "./tipos";

export type { Area, Modulo } from "./tipos";

// Áreas que esta cuenta puede consultar, según la base. La cookie solo recuerda
// cuál estaba viendo: nunca concede acceso.
export const obtenerAreas = cache(async (supabase: SupabaseClient): Promise<Area[]> => {
  const { data, error } = await supabase.rpc("mis_areas");
  if (error) throw new Error(`No se pudieron leer las áreas: ${error.message}`);
  return (data ?? []) as Area[];
});

// Contexto de una página administrativa: sesión, permisos y área activa.
// Con `modulo`, el área es la que responde por ese módulo y la página no existe para las demás cuentas.
export async function exigirArea(rutaActual: string, modulo?: Modulo) {
  const { supabase, user } = await exigirAdministrador(rutaActual);
  const areas = await obtenerAreas(supabase);
  const preferida = (await cookies()).get(COOKIE_AREA)?.value;
  const area = elegirArea(areas, preferida, modulo);
  if (!area) notFound();
  return { supabase, user, area, areas, puedeGestionar: area.nivel === "gestion" };
}
