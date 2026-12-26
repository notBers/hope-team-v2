import { describe, expect, it } from "vitest";
import { filtrandoEnvios, leerFiltrosEnvios, rutaEnvios } from "./filtros";

describe("filtros de la cola de envíos", () => {
  it("descarta valores desconocidos y deja la URL canónica", () => {
    const f = leerFiltrosEnvios({ estado: "borrado", tipo: "sms", q: "  Familia   Andrade ", desde: "2026-02-30", pagina: "0" });
    expect(f).toEqual({ estado: null, tipo: null, q: "Familia Andrade", desde: null, hasta: null, pagina: 1 });
    expect(rutaEnvios(f)).toBe("/admin/avisos/envios?q=Familia+Andrade");
    expect(filtrandoEnvios(f)).toBe(true);
  });

  it("conserva estado, tipo, intervalo y página, y ordena un intervalo invertido", () => {
    const f = leerFiltrosEnvios({ estado: "fallido", tipo: "recordatorio", desde: "2026-12-31", hasta: "2026-12-01", pagina: "3" });
    expect(f).toMatchObject({ estado: "fallido", tipo: "recordatorio", desde: "2026-12-01", hasta: "2026-12-31", pagina: 3 });
    expect(rutaEnvios(f)).toBe("/admin/avisos/envios?estado=fallido&tipo=recordatorio&desde=2026-12-01&hasta=2026-12-31&pagina=3");
    expect(filtrandoEnvios({ ...f, tipo: null, desde: null, hasta: null })).toBe(false);
  });
});
