"use client";

import { useEffect } from "react";

// Confirma el alta una sola vez: quita ?creado=1 para que el aviso no
// reaparezca al guardar otros cambios ni al recargar.
export function AvisoCreado({ sinDatos = false }: { sinDatos?: boolean }) {
  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  return (
    <p className={sinDatos ? "aviso-alerta" : "form-ok"} role="status">
      {sinDatos ? "Alumno creado, pero no se guardaron sus datos. Captúralos abajo." : "Alumno creado."}
    </p>
  );
}
