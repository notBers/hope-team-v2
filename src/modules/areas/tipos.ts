export type Modulo = "academia" | "tienda" | "taller";
export type Area = { id: string; clave: string; nombre: string; responsable: string; nivel: "consulta" | "gestion"; modulos: Modulo[] };

export const COOKIE_AREA = "hope_area";

export function elegirArea(areas: Area[], preferida?: string, modulo?: Modulo): Area | null {
  const candidatas = modulo ? areas.filter((a) => a.modulos.includes(modulo)) : areas;
  return candidatas.find((a) => a.id === preferida) ?? candidatas[0] ?? null;
}
