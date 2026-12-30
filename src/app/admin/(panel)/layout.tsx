import { cookies } from "next/headers";
import { Suspense, type ReactNode } from "react";
import { obtenerAreas } from "../../../modules/areas/areas";
import { gruposAdministracion, type Pendientes } from "../../../modules/areas/navegacion";
import { SelectorArea } from "../../../modules/areas/selector-area";
import { COOKIE_AREA, elegirArea } from "../../../modules/areas/tipos";
import { cerrarSesion } from "../../../modules/cuenta/acceso/acciones";
import { exigirAdministrador } from "../../../modules/cuenta/sesion";
import { whatsappActivo } from "../../../modules/whatsapp/activo";
import { AvisoContrasena } from "../../../shared/aviso-contrasena";
import { PanelRol } from "../../../shared/navegacion";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const { supabase, user } = await exigirAdministrador("/admin");
  const [areas, general, jarra] = await Promise.all([obtenerAreas(supabase), supabase.rpc("es_general"), cookies()]);
  const area = elegirArea(areas, jarra.get(COOKIE_AREA)?.value);
  const contar = async (consulta: PromiseLike<{ count: number | null }>) => (await consulta).count ?? 0;
  const solo = { count: "exact" as const, head: true };
  const pendientes: Pendientes = {};
  if (area) {
    const academia = area.modulos.includes("academia");
    const [comprobantes, solicitudes, documentos, vouchers, pedidos] = await Promise.all([
      contar(supabase.from("pagos").select("id", solo).eq("area_id", area.id).eq("estado", "en_revision")),
      contar(supabase.from("solicitudes_servicio").select("id", solo).eq("area_id", area.id).eq("estado", "solicitada")),
      academia ? contar(supabase.from("documento_versiones").select("id", solo).eq("estado", "pendiente")) : 0,
      academia ? 0 : contar(supabase.from("vouchers").select("id", solo).eq("area_id", area.id).eq("estado", "solicitado")),
      academia ? 0 : contar(supabase.from("pedidos").select("id", solo).eq("area_id", area.id).eq("estado", "confirmado")),
    ]);
    Object.assign(pendientes, { comprobantes, solicitudes, documentos, vouchers, pedidos });
  }
  return (
    <PanelRol
      variante="admin"
      etiqueta="Administración"
      grupos={gruposAdministracion(area, general.data === true, pendientes, whatsappActivo())}
      encabezado={<SelectorArea areas={areas} activa={area} />}
      plegado={jarra.get("hope_lateral")?.value === "1"}
      cuenta={{ rol: general.data === true ? "Administración general" : (area?.responsable ?? "Administración"), identificador: user.email, cerrarSesion }}
    >
      <Suspense fallback={null}>
        <AvisoContrasena />
      </Suspense>
      {children}
    </PanelRol>
  );
}
