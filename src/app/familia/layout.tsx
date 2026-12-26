import { Suspense } from "react";
import type { ReactNode } from "react";
import { cerrarSesion } from "../../modules/cuenta/acceso/acciones";
import { PanelRol, type Grupo } from "../../shared/navegacion";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import { AvisoContrasena } from "../../shared/aviso-contrasena";

const grupos: Grupo[] = [
  {
    enlaces: [
      { href: "/familia/inicio", texto: "Inicio", icono: "casa", tambien: ["/familia/alumnos"] },
      { href: "/familia/avisos", texto: "Avisos", icono: "campana" },
      { href: "/familia/calendario", texto: "Calendario", icono: "calendario" },
      { href: "/familia/asistencia", texto: "Asistencia", icono: "lista" },
      { href: "/familia/documentos", texto: "Documentos", icono: "documento" },
      { href: "/familia/pagos", texto: "Pagos", icono: "tarjeta" },
      { href: "/familia/galeria", texto: "Galería", icono: "imagen" },
      { href: "/familia/tienda", texto: "Tienda", icono: "bolsa" },
      { href: "/familia/whatsapp", texto: "WhatsApp", icono: "mensaje" },
    ],
  },
];

// Accesos fijos en móvil (D020). Se revisan con la prueba guiada.
const fijosMovil = ["/familia/inicio", "/familia/calendario", "/familia/pagos"];

export default async function FamiliaLayout({ children }: { children: ReactNode }) {
  // Cada página exige la sesión; aquí solo se lee el correo para la cuenta.
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return (
    <PanelRol
      variante="familia"
      etiqueta="Familia"
      grupos={grupos}
      fijosMovil={fijosMovil}
      cuenta={{ rol: "Familia", identificador: data.user?.email, cerrarSesion }}
    >
      <Suspense fallback={null}>
        <AvisoContrasena />
      </Suspense>
      {children}
    </PanelRol>
  );
}
