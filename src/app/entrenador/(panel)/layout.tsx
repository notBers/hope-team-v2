import { Suspense } from "react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cerrarSesionEntrenador } from "../../../modules/cuenta/acceso/acciones";
import { exigirEntrenador } from "../../../modules/cuenta/sesion";
import { Icono } from "../../../shared/iconos";
import { Marca } from "../../../shared/marca";
import { AvisoContrasena } from "../../../shared/aviso-contrasena";

// Cabecera compacta (D020): el calendario es el único destino y la ficha vuelve a la semana.
export default async function EntrenadorLayout({ children }: { children: ReactNode }) {
  const { user } = await exigirEntrenador("/entrenador/calendario");
  return (
    <>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <header className="cabecera-compacta">
        <div className="shell cabecera-compacta-interior">
          <Link href="/entrenador/calendario" className="marca-enlace" aria-label="Leones FC, ir a mi calendario">
            <Marca />
          </Link>
          <div className="cuenta cuenta-compacta">
            <div className="cuenta-datos">
              <strong>Responsable</strong>
              {user.email ? <span title={user.email}>{user.email}</span> : null}
            </div>
            <form action={cerrarSesionEntrenador}>
              <button type="submit" className="cuenta-salir">
                <Icono nombre="salir" />
                <span className="cuenta-salir-texto">Cerrar sesión</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <div id="contenido" tabIndex={-1}>
        <Suspense fallback={null}>
          <AvisoContrasena />
        </Suspense>
        {children}
      </div>
    </>
  );
}
