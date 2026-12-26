import { describe, expect, it } from "vitest";
import { centavosATexto, leerAplicacion, leerCargoManual, leerComprobante, leerDevolucion, leerEmision, leerNotaCredito, leerPagoAdministracion } from "./validacion";

const clave = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const id = "a0000000-0000-4000-8000-0000000000f1";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.set(k, v);
  return form;
}

describe("emisión de cargos", () => {
  const base = { asignacion: id, desde: "2026-12-01", hasta: "2026-12-31", vence: "2026-12-05", clave };

  it("sin importe deja el cálculo a la base", () => {
    expect(leerEmision(formulario(base))).toEqual({
      datos: { asignacionId: id, desde: "2026-12-01", hasta: "2026-12-31", vence: "2026-12-05", centavos: null, motivo: null, clave },
    });
  });

  it("un importe indicado exige motivo", () => {
    expect(leerEmision(formulario({ ...base, importe: "45" }))).toEqual({ error: "Escribe el motivo del importe indicado." });
    expect(leerEmision(formulario({ ...base, importe: "45,50", motivo: "Mes parcial" }))).toMatchObject({ datos: { centavos: 4550, motivo: "Mes parcial" } });
  });

  it("rechaza períodos invertidos, vencimientos previos y formularios sin clave", () => {
    expect(leerEmision(formulario({ ...base, hasta: "2026-11-30" }))).toEqual({ error: "El período termina antes de empezar." });
    expect(leerEmision(formulario({ ...base, vence: "2026-11-30" }))).toEqual({ error: "El vencimiento debe ser el primer día del período o posterior." });
    expect(leerEmision(formulario({ ...base, clave: "x" }))).toEqual({ error: "El formulario caducó. Recarga la página y vuelve a intentarlo." });
  });
});

describe("pagos", () => {
  const base = { familia: id, importe: "100", fecha: "2026-12-09", clave };

  it("lee un comprobante en centavos", () => {
    expect(leerComprobante(formulario({ ...base, referencia: "  TRX   1 " }), "2026-12-09")).toEqual({
      datos: { familiaId: id, centavos: 10000, fecha: "2026-12-09", referencia: "TRX 1", clave },
    });
  });

  it("rechaza fechas futuras y referencias largas", () => {
    expect(leerComprobante(formulario(base), "2026-12-08")).toEqual({ error: "La fecha del pago no puede ser futura." });
    expect(leerComprobante(formulario({ ...base, referencia: "x".repeat(81) }), "2026-12-09")).toEqual({
      error: "Usa como máximo 80 caracteres en la referencia.",
    });
  });

  it("exige un medio conocido en el registro administrativo", () => {
    expect(leerPagoAdministracion(formulario({ ...base, medio: "tarjeta" }), "2026-12-09")).toEqual({ error: "Elige el medio de pago." });
    expect(leerPagoAdministracion(formulario({ ...base, medio: "efectivo" }), "2026-12-09")).toMatchObject({ datos: { medio: "efectivo" } });
  });

  it("lee una aplicación parcial", () => {
    expect(leerAplicacion(formulario({ cargo: id, importe: "60", clave }))).toEqual({ datos: { cargoId: id, centavos: 6000, clave } });
    expect(leerAplicacion(formulario({ cargo: id, importe: "0", clave }))).toEqual({ error: "El importe debe ser mayor que cero." });
  });

  it("muestra centavos como importe editable", () => {
    expect(centavosATexto(4005)).toBe("40.05");
    expect(centavosATexto(10000)).toBe("100.00");
  });
});

describe("cargos manuales, notas de crédito y devoluciones", () => {
  const uuid = "11111111-1111-4111-8111-111111111111";
  const formulario = (valores: Record<string, string>) => {
    const datos = new FormData();
    for (const [clave, valor] of Object.entries(valores)) datos.set(clave, valor);
    return datos;
  };
  const cargo = { familia: uuid, p_area: uuid, concepto: "Inscripción", importe: "1,200", vence: "2027-01-10", motivo: "Alta", clave: uuid };

  it("el cargo manual exige el área y el motivo", () => {
    expect(leerCargoManual(formulario(cargo))).toMatchObject({ datos: { areaId: uuid, centavos: 120000 } });
    expect(leerCargoManual(formulario({ ...cargo, p_area: "" }))).toHaveProperty("error");
    expect(leerCargoManual(formulario({ ...cargo, motivo: " " }))).toHaveProperty("error");
  });

  it("el motivo de la nota de crédito cabe en la referencia", () => {
    expect(leerNotaCredito(formulario({ importe: "100", motivo: "a".repeat(80), clave: uuid }))).toHaveProperty("datos");
    expect(leerNotaCredito(formulario({ importe: "100", motivo: "a".repeat(81), clave: uuid }))).toHaveProperty("error");
  });

  it("no acepta devoluciones con fecha futura ni sin cuenta de salida", () => {
    const devolucion = { importe: "50", cuenta: uuid, fecha: "2026-12-26", motivo: "Saldo de más", clave: uuid };
    expect(leerDevolucion(formulario(devolucion), "2026-12-26")).toMatchObject({ datos: { centavos: 5000, cuentaId: uuid } });
    expect(leerDevolucion(formulario({ ...devolucion, fecha: "2026-12-27" }), "2026-12-26")).toHaveProperty("error");
    expect(leerDevolucion(formulario({ ...devolucion, cuenta: "" }), "2026-12-26")).toHaveProperty("error");
  });
});
