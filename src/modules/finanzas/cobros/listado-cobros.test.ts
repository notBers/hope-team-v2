import { describe, expect, it } from "vitest";
import { conRetorno, leerRetorno } from "../../academia/admin/listados";
import { familiaDeRutaCuenta, filtrandoCobros, leerFiltrosCobros, leerFiltrosCuenta, rutaCobros, rutaCuentaFamilia, textoAtraso } from "./listado-cobros";

const familia = "f0000000-0000-4000-8000-0000000000f1";
const cargo = "c0000000-0000-4000-8000-0000000000c1";

describe("filtros de Cobros", () => {
  it("lee y reescribe la forma canónica, sin la página 1 ni valores vacíos", () => {
    const f = leerFiltrosCobros({ q: "  Cárdenas   Paz ", vencidos: "si", parciales: "no", origen: "tienda", pagina: "3" });
    expect(f).toEqual({ q: "Cárdenas Paz", vencidos: true, parciales: false, origen: "tienda", pagina: 3 });
    expect(rutaCobros(f)).toBe("/admin/pagos/cobros?q=C%C3%A1rdenas+Paz&vencidos=si&origen=tienda&pagina=3");
    expect(rutaCobros({ ...f, q: "", vencidos: false, origen: null, pagina: 1 })).toBe("/admin/pagos/cobros");
  });

  it("ignora valores desconocidos", () => {
    expect(leerFiltrosCobros({ origen: "otro", vencidos: "1", pagina: "-2" })).toEqual({ q: "", vencidos: false, parciales: false, origen: null, pagina: 1 });
    expect(leerFiltrosCobros({ q: ["uno", "dos"] }).q).toBe("uno");
  });

  it("indica si hay un filtro activo", () => {
    expect(filtrandoCobros(leerFiltrosCobros({}))).toBe(false);
    expect(filtrandoCobros(leerFiltrosCobros({ pagina: "4" }))).toBe(false);
    expect(filtrandoCobros(leerFiltrosCobros({ parciales: "si" }))).toBe(true);
  });
});

describe("cuenta de una familia", () => {
  it("la lista por defecto es lo pendiente y no se escribe", () => {
    expect(rutaCuentaFamilia(leerFiltrosCuenta(familia, {}))).toBe(`/admin/familias/${familia}/cuenta`);
    expect(rutaCuentaFamilia(leerFiltrosCuenta(familia, { ver: "pagos", pagina: "2" }))).toBe(`/admin/familias/${familia}/cuenta?ver=pagos&pagina=2`);
    expect(leerFiltrosCuenta(familia, { ver: "todo" }).ver).toBe("pendientes");
  });

  it("solo reconoce rutas de cuenta con un identificador válido", () => {
    expect(familiaDeRutaCuenta(`/admin/familias/${familia}/cuenta`)).toBe(familia);
    expect(familiaDeRutaCuenta(`/admin/familias/${familia}`)).toBeNull();
    expect(familiaDeRutaCuenta("/admin/familias/no-es-un-id-no-es-un-id-no-es-un-id-x/cuenta")).toBeNull();
  });

  it("el atraso en palabras", () => {
    expect(textoAtraso(0)).toBe("");
    expect(textoAtraso(1)).toBe("1 día vencido");
    expect(textoAtraso(45)).toBe("45 días vencido");
  });
});

describe("ida y vuelta", () => {
  it("desde Cobros, la cuenta vuelve al mismo filtro, página y fila", () => {
    const lista = rutaCobros(leerFiltrosCobros({ q: "paz", vencidos: "si", pagina: "2" }));
    const enlace = conRetorno(`/admin/familias/${familia}/cuenta`, lista, `cargo-${cargo}`);
    const volver = new URL(enlace, "http://x").searchParams.get("volver")!;
    expect(leerRetorno(volver)).toEqual({ href: `/admin/pagos/cobros?q=paz&vencidos=si&pagina=2#cargo-${cargo}`, texto: "Volver a cobros" });
  });

  it("desde la cuenta, un pago vuelve a la misma lista y página", () => {
    const cuenta = rutaCuentaFamilia(leerFiltrosCuenta(familia, { ver: "pagos", pagina: "3" }));
    expect(leerRetorno(`${cuenta}#pago-${cargo}`)).toEqual({ href: `${cuenta}#pago-${cargo}`, texto: "Volver a la cuenta" });
  });

  it("reescribe filtros desconocidos del regreso y descarta otros sitios", () => {
    expect(leerRetorno(`/admin/pagos/cobros?origen=nada&x=1`)).toEqual({ href: "/admin/pagos/cobros", texto: "Volver a cobros" });
    expect(leerRetorno(`/admin/familias/${familia}/cuenta?ver=raro#<b>`)).toEqual({ href: `/admin/familias/${familia}/cuenta`, texto: "Volver a la cuenta" });
    expect(leerRetorno(`//otro.example/admin/pagos/cobros`)).toBeNull();
  });
});
