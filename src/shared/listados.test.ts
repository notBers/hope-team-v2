import { describe, expect, it } from "vitest";
import { construirRuta, esConsultaCanonica, leerBusqueda, leerPagina, normalizarBusqueda, paginar, patronesBusqueda, rangoPagina, totalPaginas } from "./listados";

describe("búsqueda", () => {
  it("normaliza como la base: sin tildes, en minúsculas y con espacios simples", () => {
    expect(normalizarBusqueda("  ÁNGEL   Núñez Güemes ")).toBe("angel nunez guemes");
    expect(normalizarBusqueda("CÁRDENAS")).toBe("cardenas");
  });

  it("crea un patrón por palabra, sin repetir y con los comodines escapados", () => {
    expect(patronesBusqueda("Ana  Cárdenas ana")).toEqual(["%ana%", "%cardenas%"]);
    expect(patronesBusqueda("50%_a\\b")).toEqual(["%50\\%\\_a\\\\b%"]);
    expect(patronesBusqueda("   ")).toEqual([]);
    expect(patronesBusqueda("a b c d e f g h")).toHaveLength(6);
  });

  it("acota el texto de la URL y quita caracteres de control", () => {
    expect(leerBusqueda(" Ana\u0000\tPaz ")).toBe("Ana Paz");
    expect(leerBusqueda("x".repeat(200))).toHaveLength(80);
    expect(leerBusqueda(undefined)).toBe("");
  });
});

describe("páginas", () => {
  it("acepta solo enteros positivos y vuelve a la primera ante cualquier otro valor", () => {
    expect(leerPagina("3")).toBe(3);
    for (const v of ["0", "-1", "1.5", "abc", "", "01", "1e3", undefined]) expect(leerPagina(v)).toBe(1);
    expect(leerPagina("99999")).toBe(10000);
  });

  it("calcula el rango de 25 filas y el total de páginas", () => {
    expect(rangoPagina(1)).toEqual({ desde: 0, hasta: 24 });
    expect(rangoPagina(3)).toEqual({ desde: 50, hasta: 74 });
    expect(totalPaginas(0)).toBe(1);
    expect(totalPaginas(25)).toBe(1);
    expect(totalPaginas(26)).toBe(2);
    expect(totalPaginas(220)).toBe(9);
  });

  it("omite los parámetros vacíos y la página 1", () => {
    expect(construirRuta("/admin/x", { q: "", estado: null, pagina: 1 })).toBe("/admin/x");
    expect(construirRuta("/admin/x", { q: "ana paz", pagina: 2 })).toBe("/admin/x?q=ana+paz&pagina=2");
  });

  it.each([
    { code: "PGRST103", status: undefined },
    { code: undefined, status: 416 },
  ])("recupera el total de una página inexistente ($code, $status)", async ({ code, status }) => {
    const rangos: [number, number][] = [];
    const consulta = () => ({
      range: async (desde: number, hasta: number) => {
        rangos.push([desde, hasta]);
        return desde > 30 ? { status, data: null, error: { code, message: "fuera" }, count: null } : { data: [{ id: 1 }], error: null, count: 30 };
      },
    });
    expect(await paginar(consulta, 5, "x")).toEqual({ filas: [], total: 30 });
    expect(rangos).toEqual([
      [100, 124],
      [0, 0],
    ]);
    await expect(paginar(() => ({ range: async () => ({ data: null, error: { message: "caída" }, count: null }) }), 1, "los alumnos")).rejects.toThrow(
      "No se pudo cargar los alumnos: caída",
    );
  });
});

describe("URL canónica", () => {
  it("acepta la misma consulta en otro orden y rechaza vacíos, repetidos o desconocidos", () => {
    expect(esConsultaCanonica({ pagina: "2", q: "ana" }, "/admin/x?q=ana&pagina=2")).toBe(true);
    expect(esConsultaCanonica({}, "/admin/x")).toBe(true);
    // El aviso de contraseña nueva no obliga a redirigir ni se pierde.
    expect(esConsultaCanonica({ contrasena: "nueva" }, "/admin/x")).toBe(true);
    expect(esConsultaCanonica({ contrasena: "nueva", q: "ana" }, "/admin/x")).toBe(false);
    expect(esConsultaCanonica({ q: "ana", categoria: "" }, "/admin/x?q=ana")).toBe(false);
    expect(esConsultaCanonica({ q: ["ana", "paz"] }, "/admin/x?q=ana")).toBe(false);
    expect(esConsultaCanonica({ q: "ana", otro: "1" }, "/admin/x?q=ana")).toBe(false);
  });
});
