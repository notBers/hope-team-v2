import { cookies } from "next/headers";
import { Suspense, type ReactNode } from "react";
import { cerrarSesion } from "../../modules/cuenta/acceso/acciones";
import { exigirSesionFamiliar } from "../../modules/cuenta/sesion";
import { whatsappActivo } from "../../modules/whatsapp/activo";
import { AvisoContrasena } from "../../shared/aviso-contrasena";
import { PanelRol, type Grupo } from "../../shared/navegacion";

const fijosMovil = ["/portal/inicio", "/portal/calendario", "/portal/pagos", "/portal/taller"];

export default async function PortalLayout({ children }: { children: ReactNode }) {
  const { supabase, user } = await exigirSesionFamiliar("/portal/inicio");
  const [{ count }, { data: cuentas }] = await Promise.all([
    supabase.from("voucher_presupuestos").select("id", { count: "exact", head: true }).eq("estado", "enviado"),
    supabase.from("familias").select("externa"),
  ]);
  // Un cliente externo usa lo mismo que los demás, menos lo que solo existe para alumnos.
  const externo = (cuentas ?? []).length > 0 && cuentas!.every((c) => c.externa);
  const grupos: Grupo[] = [
    {
      enlaces: [
        { href: "/portal/inicio", texto: "Inicio", icono: "montana" },
        ...(externo ? [] : [{ href: "/portal/calendario", texto: "Calendario", icono: "calendario" } as const]),
        { href: "/portal/pagos", texto: "Cuenta", icono: "tarjeta" },
        ...(externo ? [] : [{ href: "/portal/plan", texto: "Mi plan", icono: "lista" } as const]),
      ],
    },
    {
      titulo: "Tienda y taller",
      enlaces: [
        { href: "/portal/taller", texto: "Taller", icono: "llave", cuenta: count ?? 0 },
        { href: "/portal/bicicletas", texto: "Mis bicis", icono: "bici" },
        { href: "/portal/tienda", texto: "Tienda", icono: "bolsa" },
        { href: "/portal/servicios", texto: "Servicios", icono: "servicio" },
      ],
    },
    {
      titulo: "Equipo",
      enlaces: [
        { href: "/portal/alumnos", texto: "Perfil", icono: "usuario" },
        { href: "/portal/avisos", texto: "Avisos", icono: "campana" },
        { href: "/portal/documentos", texto: "Documentos", icono: "documento" },
        { href: "/portal/galeria", texto: "Galería", icono: "imagen" },
        ...(whatsappActivo() ? [{ href: "/portal/whatsapp", texto: "WhatsApp", icono: "mensaje" } as const] : []),
      ],
    },
  ];
  if (externo) grupos.pop();
  return (
    <PanelRol
      variante="movil"
      etiqueta="Mi cuenta"
      grupos={grupos}
      fijosMovil={externo ? ["/portal/inicio", "/portal/pagos", "/portal/taller", "/portal/tienda"] : fijosMovil}
      plegado={(await cookies()).get("hope_lateral")?.value === "1"}
      cuenta={{ rol: externo ? "Cliente" : "Rider", identificador: user.email, cerrarSesion }}
    >
      <Suspense fallback={null}>
        <AvisoContrasena />
      </Suspense>
      {children}
    </PanelRol>
  );
}
