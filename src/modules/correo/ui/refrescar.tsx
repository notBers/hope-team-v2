"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Mientras hay correos en camino la página se pone al día sola, hasta dos minutos.
export function Refrescar() {
  const router = useRouter();
  useEffect(() => {
    let veces = 0;
    const reloj = setInterval(() => {
      router.refresh();
      if (++veces >= 40) clearInterval(reloj);
    }, 3000);
    return () => clearInterval(reloj);
  }, [router]);
  return null;
}
