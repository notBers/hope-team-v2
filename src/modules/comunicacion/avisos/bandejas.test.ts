import { describe, expect, it } from "vitest";
import { leerFiltrosAvisos, listarAvisos, rutaAvisos } from "./datos";

describe("bandejas de avisos", () => {
  it("lee el estado y la página de la URL y descarta valores desconocidos", () => {
    expect(leerFiltrosAvisos({})).toEqual({ estado: "borrador", pagina: 1 });
    expect(leerFiltrosAvisos({ estado: "publicado", pagina: "3" })).toEqual({ estado: "publicado", pagina: 3 });
    expect(leerFiltrosAvisos({ estado: "todos", pagina: "-1" })).toEqual({ estado: "borrador", pagina: 1 });
  });

  it("escribe la ruta canónica", () => {
    expect(rutaAvisos({ estado: "borrador", pagina: 1 })).toBe("/admin/avisos");
    expect(rutaAvisos({ estado: "archivado", pagina: 2 })).toBe("/admin/avisos?estado=archivado&pagina=2");
  });

  it("filtra el estado en la consulta antes de limitar la página", async () => {
    const llamadas: string[] = [];
    const consulta = {
      select: (_c: string, o: object) => (llamadas.push(`select ${JSON.stringify(o)}`), consulta),
      eq: (c: string, v: string) => (llamadas.push(`eq ${c}=${v}`), consulta),
      order: (c: string, o: { ascending: boolean }) => (llamadas.push(`order ${c} ${o.ascending ? "asc" : "desc"}`), consulta),
      range: async (d: number, h: number) => (llamadas.push(`range ${d}-${h}`), { data: [], error: null, count: 0 }),
    };
    const supabase = { from: () => consulta } as unknown as Parameters<typeof listarAvisos>[0];
    expect(await listarAvisos(supabase, { estado: "borrador", pagina: 2 })).toEqual({ filas: [], total: 0 });
    expect(llamadas).toEqual(['select {"count":"exact"}', "eq estado=borrador", "order creado_en desc", "order id desc", "range 25-49"]);
  });
});
