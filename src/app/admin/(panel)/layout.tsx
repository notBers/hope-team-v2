import { Suspense } from "react";
import type { ReactNode } from "react";
import { gruposAdministracion } from "../../../modules/academia/admin/navegacion";
import { cerrarSesionAdministracion } from "../../../modules/cuenta/acceso/acciones";
import { exigirAdministrador } from "../../../modules/cuenta/sesion";
import { PanelRol } from "../../../shared/navegacion";
import { AvisoContrasena } from "../../../shared/aviso-contrasena";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  // Una cuenta sin rol no llega a ver la navegación administrativa.
  const { user } = await exigirAdministrador("/admin/alumnos");
  return (
    <PanelRol
      variante="admin"
      etiqueta="Administración"
      grupos={gruposAdministracion}
      cuenta={{ rol: "Administración", identificador: user.email, cerrarSesion: cerrarSesionAdministracion }}
    >
      <Suspense fallback={null}>
        <AvisoContrasena />
      </Suspense>
      {children}
    </PanelRol>
  );
}
