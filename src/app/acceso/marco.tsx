import Image from "next/image";
import type { ReactNode } from "react";
import { Marca } from "../../shared/marca";
import { Topografia } from "../../shared/topografia";

// Marco común de acceso, recuperación e invitación.
export function MarcoAcceso({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="puerta">
      <div className="puerta-imagen">
        <Image src="/marca/servicio.jpg" alt="" fill priority sizes="(max-width: 900px) 100vw, 58vw" />
        <Topografia />
      </div>
      <main className="puerta-panel">
        <Marca />
        <h1>{titulo}</h1>
        {children}
      </main>
    </div>
  );
}
