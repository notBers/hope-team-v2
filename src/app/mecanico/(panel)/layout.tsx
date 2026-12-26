import type { ReactNode } from "react";
import { cerrarSesion } from "../../../modules/cuenta/acceso/acciones";
import { exigirMecanico } from "../../../modules/cuenta/sesion";
import { PanelRol, type Grupo } from "../../../shared/navegacion";

const grupos: Grupo[] = [
  {
    enlaces: [
      { href: "/mecanico", texto: "Trabajos", icono: "llave", tambien: ["/mecanico/vouchers"] },
      { href: "/mecanico/historial", texto: "Historial", icono: "historial" },
    ],
  },
];

export default async function MecanicoLayout({ children }: { children: ReactNode }) {
  const { user } = await exigirMecanico("/mecanico");
  return (
    <PanelRol variante="movil" etiqueta="Taller" grupos={grupos} fijosMovil={grupos[0].enlaces.map((e) => e.href)} cuenta={{ rol: "Mecánico", identificador: user.email, cerrarSesion }}>
      {children}
    </PanelRol>
  );
}
