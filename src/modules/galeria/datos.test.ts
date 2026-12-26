import { describe, expect, it } from "vitest";
import { agruparCargas, textoCambio, type Cambio } from "./datos";

const cambio = (id: number, accion: string, detalle: Record<string, unknown> = {}): Cambio => ({ id, accion, detalle, creado_en: "2026-12-20T12:00:00Z" });

describe("historial del álbum", () => {
  it("agrupa las cargas seguidas y conserva el resto en orden", () => {
    const lista = agruparCargas([
      cambio(9, "publicar_album", { familias: 2, fotos: 3 }),
      cambio(8, "subir_foto", { nombre: "c.jpg" }),
      cambio(7, "subir_foto", { nombre: "b.jpg" }),
      cambio(6, "elegir_portada"),
      cambio(5, "subir_foto", { nombre: "a.jpg" }),
      cambio(4, "crear_album"),
    ]);
    expect(lista.map(textoCambio)).toEqual([
      "Álbum publicado para 2 familias con 3 fotos",
      "2 fotos añadidas",
      "Portada elegida",
      "Foto añadida: a.jpg",
      "Álbum creado",
    ]);
  });

  it("muestra el motivo de un retiro", () => {
    expect(textoCambio(cambio(1, "retirar_foto", { motivo: "Lo pidió la familia" }))).toBe("Foto retirada. Motivo: Lo pidió la familia");
    expect(textoCambio(cambio(1, "publicar_cambios", { familias: 1, fotos: 1 }))).toBe("Cambios publicados para 1 familia con 1 foto");
  });
});
