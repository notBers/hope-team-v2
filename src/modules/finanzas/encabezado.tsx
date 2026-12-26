import type { ReactNode } from "react";
import { EtiquetaArea } from "../areas/selector-area";

// Título de una pantalla de dinero con el área a la que pertenece lo que muestra.
export function Encabezado({ titulo, area, children }: { titulo: ReactNode; area: { clave: string; nombre: string }; children?: ReactNode }) {
  return (
    <div className="encabezado">
      <div className="fin-titulo">
        <h1>{titulo}</h1>
        <EtiquetaArea area={area} />
      </div>
      {children ? <div className="encabezado-acciones">{children}</div> : null}
    </div>
  );
}
