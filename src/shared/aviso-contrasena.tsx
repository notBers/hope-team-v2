"use client";

import { useSearchParams } from "next/navigation";

// Confirmación al volver de elegir una contraseña nueva (?contrasena=nueva).
export function AvisoContrasena() {
  const parametros = useSearchParams();
  if (parametros.get("contrasena") !== "nueva") return null;
  return (
    <div className="shell">
      <p className="form-ok access-sent" role="status">
        Tu contraseña nueva quedó guardada. Úsala la próxima vez que entres.
      </p>
    </div>
  );
}
