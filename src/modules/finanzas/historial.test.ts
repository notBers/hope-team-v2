import { describe, expect, it } from "vitest";
import { leerRetorno } from "../academia/admin/listados";
import { esConsultaCanonica } from "../../shared/listados";
import {
  diaOpcional,
  leerAnio,
  leerCursor,
  leerFiltrosCuenta,
  leerFiltrosMovimientos,
  leerFiltrosPagos,
  rutaCaja,
  rutaCuenta,
  rutaPagos,
  textoCursor,
} from "./historial";

const familia = "93100000-0000-4000-8000-000000000007";

describe("filtros del historial de pagos", () => {
  it("parte de la bandeja en revisión y la URL vacía", () => {
    const f = leerFiltrosPagos({});
    expect(f).toEqual({ estado: "en_revision", q: "", familia: null, medio: null, desde: null, hasta: null, pagina: 1 });
    expect(rutaPagos(f)).toBe("/admin/pagos");
  });

  it("conserva filtros válidos en forma canónica", () => {
    const f = leerFiltrosPagos({ estado: "validado", q: "  Muñoz  ", familia, medio: "efectivo", desde: "2025-01-01", hasta: "2025-01-31", pagina: "3" });
    expect(rutaPagos(f)).toBe(`/admin/pagos?estado=validado&q=Mu%C3%B1oz&familia=${familia}&medio=efectivo&desde=2025-01-01&hasta=2025-01-31&pagina=3`);
  });

  it("descarta valores desconocidos y corrige el intervalo invertido", () => {
    const f = leerFiltrosPagos({ estado: "borrado", familia: "x", medio: "cheque", desde: "2025-02-30", hasta: "2025-01-10", pagina: "-1" });
    expect(f).toEqual({ estado: "en_revision", q: "", familia: null, medio: null, desde: null, hasta: "2025-01-10", pagina: 1 });
    expect(leerFiltrosPagos({ desde: "2025-03-01", hasta: "2025-01-01" })).toMatchObject({ desde: "2025-01-01", hasta: "2025-03-01" });
    expect(esConsultaCanonica({ estado: "borrado" }, rutaPagos(leerFiltrosPagos({ estado: "borrado" })))).toBe(false);
  });

  it("la bandeja de repetidos no lleva filtros", () => {
    expect(rutaPagos(leerFiltrosPagos({ estado: "repetidos", q: "x", pagina: "2" }))).toBe("/admin/pagos?estado=repetidos");
  });

  it("valida fechas reales", () => {
    expect(diaOpcional("2024-02-29")).toBe("2024-02-29");
    expect(diaOpcional("2025-02-29")).toBeNull();
    expect(diaOpcional("29/02/2024")).toBeNull();
  });
});

describe("filtros del historial de caja", () => {
  it("lleva cuenta, tipo, estado, texto, intervalo y las dos páginas", () => {
    const cuenta = "93900000-0000-4000-8000-000000000001";
    const f = leerFiltrosMovimientos({ cuenta, tipo: "gasto", estado: "revertido", q: "balones", desde: "2025-01-01", pagina: "2", pendientes: "3" });
    expect(rutaCaja(f)).toBe(`/admin/caja-bancos?cuenta=${cuenta}&tipo=gasto&estado=revertido&q=balones&desde=2025-01-01&pagina=2&pendientes=3`);
    expect(rutaCaja(leerFiltrosMovimientos({ tipo: "traspaso", estado: "x" }))).toBe("/admin/caja-bancos");
  });
});

describe("regreso desde la ficha", () => {
  const pago = "93200000-0000-4000-8000-000000000001";

  it("vuelve a la bandeja de pagos con sus filtros y la fila", () => {
    expect(leerRetorno(`/admin/pagos?estado=validado&q=mu%C3%B1oz&pagina=4#pago-${pago}`)).toEqual({
      href: `/admin/pagos?estado=validado&q=mu%C3%B1oz&pagina=4#pago-${pago}`,
      texto: "Volver a pagos",
    });
  });

  it("vuelve a caja y bancos y reescribe valores desconocidos", () => {
    expect(leerRetorno(`/admin/caja-bancos?tipo=otro&pagina=2#movimiento-${pago}`)).toEqual({
      href: `/admin/caja-bancos?pagina=2#movimiento-${pago}`,
      texto: "Volver a caja y bancos",
    });
  });

  it("ignora otros destinos y anclas", () => {
    expect(leerRetorno("https://otro.example/admin/pagos")).toBeNull();
    expect(leerRetorno("/admin/pagos#script")).toEqual({ href: "/admin/pagos", texto: "Volver a pagos" });
  });
});

describe("historial de la cuenta familiar (D032)", () => {
  const id = "0a1b2c3d-0000-4000-8000-00000000abcd";

  it("lee y escribe el cursor fecha_id", () => {
    expect(leerCursor(`2026-03-01_${id}`)).toEqual({ fecha: "2026-03-01", id });
    expect(leerCursor(`2026-03-01_${id.toUpperCase()}`)).toEqual({ fecha: "2026-03-01", id });
    expect(textoCursor({ fecha: "2026-03-01", id })).toBe(`2026-03-01_${id}`);
    expect(textoCursor(null)).toBeNull();
  });

  it("descarta cursores incompletos o inventados", () => {
    for (const malo of [undefined, "", "2026-03-01", `2026-02-30_${id}`, `2026-03-01_x`, `2026-03-01_${id}_otro`, `${id}_2026-03-01`]) {
      expect(leerCursor(malo)).toBeNull();
    }
  });

  it("acepta solo años razonables", () => {
    expect(leerAnio("2026")).toBe(2026);
    for (const malo of [undefined, "1999", "2101", "26", "2026a", "-2026"]) expect(leerAnio(malo)).toBeNull();
  });

  it("canoniza los filtros y conserva los dos cursores", () => {
    const f = leerFiltrosCuenta({ alumno: id.toUpperCase(), anio: "2025", pagos: `2025-04-02_${id}`, cargos: "nada", extra: "x" });
    expect(f).toEqual({ area: null, alumno: id, anio: 2025, pagos: { fecha: "2025-04-02", id }, cargos: null });
    expect(rutaCuenta(f)).toBe(`/portal/pagos?alumno=${id}&anio=2025&pagos=2025-04-02_${id}`);
    expect(rutaCuenta(leerFiltrosCuenta({}))).toBe("/portal/pagos");
    expect(rutaCuenta(leerFiltrosCuenta({ anio: "2025", area: id.toUpperCase() }))).toBe(`/portal/pagos?area=${id}&anio=2025`);
  });
});
