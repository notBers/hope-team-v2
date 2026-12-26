"use client";

import { useEffect } from "react";

// Confirma el alta una sola vez: quita ?creado=1 para que el aviso no
// reaparezca al guardar otros cambios ni al recargar.
export function AvisoCreado() {
  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  return (
    <p className="form-ok admin-notice" role="status">
      Alumno creado.
    </p>
  );
}
