import { describe, expect, it } from "vitest";
import { conRetorno, leerFiltrosAlumnos, leerFiltrosDocumentos, leerFiltrosFamilias, leerRetorno, rutaAlumnos, rutaDocumentos } from "./listados";

const categoria = "c0000000-0000-4000-8000-0000000000c1";
const alumno = "b0000000-0000-4000-8000-0000000000a1";

describe("filtros en la URL", () => {
  it("lee los filtros de alumnos y descarta valores desconocidos", () => {
    expect(leerFiltrosAlumnos({ estado: "archivados", q: " Cárdenas ", categoria, pagina: "2" })).toEqual({
      estado: "archivados",
      q: "Cárdenas",
      categoria,
      pagina: 2,
    });
    expect(leerFiltrosAlumnos({ estado: "todos", categoria: "1 or 1=1", pagina: "x" })).toEqual({ estado: "activos", q: "", categoria: null, pagina: 1 });
    expect(leerFiltrosAlumnos({ q: ["uno", "dos"] }).q).toBe("uno");
  });

  it("lee las bandejas de documentos y familias", () => {
    expect(leerFiltrosDocumentos({ estado: "sustituida" }).estado).toBe("pendiente");
    expect(leerFiltrosDocumentos({ estado: "aprobada", tipo: categoria.toUpperCase() })).toMatchObject({ estado: "aprobada", tipo: categoria });
    expect(leerFiltrosFamilias({ q: "Pérez", pagina: "4" })).toEqual({ q: "Pérez", pagina: 4 });
  });

  it("escribe la ruta canónica", () => {
    expect(rutaAlumnos({ estado: "activos", q: "", categoria: null, pagina: 1 })).toBe("/admin/alumnos");
    expect(rutaAlumnos({ estado: "archivados", q: "ana", categoria, pagina: 3 })).toBe(`/admin/alumnos?estado=archivados&q=ana&categoria=${categoria}&pagina=3`);
    expect(rutaDocumentos({ estado: "pendiente", q: "", tipo: null, pagina: 1 })).toBe("/admin/documentos");
  });
});

describe("regreso desde una ficha", () => {
  it("vuelve al listado con sus filtros, su página y la fila", () => {
    const enlace = conRetorno(`/admin/alumnos/${alumno}`, "/admin/alumnos?q=c%C3%A1rdenas&pagina=3", `alumno-${alumno}`);
    const volver = new URL(enlace, "http://x").searchParams.get("volver") ?? undefined;
    expect(leerRetorno(volver)).toEqual({ href: `/admin/alumnos?q=c%C3%A1rdenas&pagina=3#alumno-${alumno}`, texto: "Volver a alumnos" });
  });

  it("desde documentos vuelve a la bandeja", () => {
    expect(leerRetorno(`/admin/documentos?estado=observada&pagina=2#documento-${alumno}`)).toEqual({
      href: `/admin/documentos?estado=observada&pagina=2#documento-${alumno}`,
      texto: "Volver a documentos",
    });
  });

  it("reescribe los filtros y descarta anclas o parámetros extraños", () => {
    expect(leerRetorno("/admin/familias?q=paz&pagina=0&otro=1#<script>")).toEqual({ href: "/admin/familias?q=paz", texto: "Volver a familias" });
  });

  it("rechaza destinos que no son un listado administrativo", () => {
    for (const v of [
      "https://ejemplo.test/admin/alumnos",
      "//ejemplo.test/admin/alumnos",
      "/\\ejemplo.test",
      // Pagos y Caja son listados desde T022; Reportes no.
      "/admin/reportes",
      "/admin/alumnos/../reportes",
      "/familia/inicio",
      "javascript:alert(1)",
      undefined,
      "/admin/alumnos?" + "q".repeat(500),
    ]) {
      expect(leerRetorno(v)).toBeNull();
    }
  });
});
