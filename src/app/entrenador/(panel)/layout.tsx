import { Suspense, type ReactNode } from "react";
import { cerrarSesion } from "../../../modules/cuenta/acceso/acciones";
import { exigirEntrenador } from "../../../modules/cuenta/sesion";
import { AvisoContrasena } from "../../../shared/aviso-contrasena";
import { PanelRol, type Grupo } from "../../../shared/navegacion";

const grupos: Grupo[] = [
  {
    enlaces: [
      { href: "/entrenador/calendario", texto: "Calendario", icono: "calendario", tambien: ["/entrenador/sesiones"] },
      { href: "/entrenador/alumnos", texto: "Alumnos", icono: "alumnos" },
    ],
  },
];

export default async function EntrenadorLayout({ children }: { children: ReactNode }) {
  const { user } = await exigirEntrenador("/entrenador/calendario");
  return (
    <PanelRol variante="movil" etiqueta="Entrenador" grupos={grupos} fijosMovil={grupos[0].enlaces.map((e) => e.href)} cuenta={{ rol: "Entrenador", identificador: user.email, cerrarSesion }}>
      <Suspense fallback={null}>
        <AvisoContrasena />
      </Suspense>
      {children}
    </PanelRol>
  );
}
