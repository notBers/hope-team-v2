"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Flechas izquierda y derecha para recorrer el álbum desde el teclado, salvo
// mientras se escribe en un campo.
export function TeclasFoto({ anterior, siguiente }: { anterior: string | null; siguiente: string | null }) {
  const router = useRouter();
  useEffect(() => {
    function alPulsar(evento: KeyboardEvent) {
      if (evento.altKey || evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
      const destino = evento.target as HTMLElement | null;
      if (destino && ["INPUT", "TEXTAREA", "SELECT"].includes(destino.tagName)) return;
      if (evento.key === "ArrowLeft" && anterior) router.push(anterior);
      if (evento.key === "ArrowRight" && siguiente) router.push(siguiente);
    }
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [anterior, siguiente, router]);
  return null;
}
