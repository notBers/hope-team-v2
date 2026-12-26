import { describe, expect, it } from "vitest";
import { leerAsignacion, leerBeneficio, leerCentavos, leerDia, leerPlan, leerRegla, leerTarifa } from "./validacion";

const plan = "11111111-1111-4111-8111-111111111111";

function form(valores: Record<string, string>) {
  const datos = new FormData();
  for (const [clave, valor] of Object.entries(valores)) datos.set(clave, valor);
  return datos;
}

describe("importes en centavos", () => {
  it("convierte pesos a centavos enteros sin decimales binarios", () => {
    expect(leerCentavos("60")).toEqual({ datos: 6000 });
    expect(leerCentavos("65.5")).toEqual({ datos: 6550 });
    expect(leerCentavos("65,50")).toEqual({ datos: 6550 });
    expect(leerCentavos("0.29")).toEqual({ datos: 29 });
    expect(leerCentavos("$ 20")).toEqual({ datos: 2000 });
    expect(leerCentavos("MXN 90.00")).toEqual({ datos: 9000 });
    expect(leerCentavos("12,500")).toEqual({ datos: 1250000 });
    expect(leerCentavos("$12,500.50")).toEqual({ datos: 1250050 });
  });

  it("rechaza importes mal escritos, negativos, con más de dos decimales o excesivos", () => {
    for (const valor of ["", "abc", "-5", "60.555", "1.000,00", "1e3"]) expect(leerCentavos(valor)).toHaveProperty("error");
    expect(leerCentavos("500001")).toEqual({ error: "El importe no puede superar $500,000." });
    expect(leerCentavos("0")).toEqual({ error: "El importe debe ser mayor que cero." });
    expect(leerCentavos("0", { permitirCero: true })).toEqual({ datos: 0 });
  });
});

describe("fechas", () => {
  it("acepta días del calendario y rechaza los inexistentes", () => {
    expect(leerDia("2027-02-28", "la fecha de inicio")).toEqual({ datos: "2027-02-28" });
    expect(leerDia("2027-02-30", "la fecha de inicio")).toEqual({ error: "La fecha de inicio no existe." });
    expect(leerDia("28/02/2027", "la fecha de inicio")).toEqual({ error: "Indica la fecha de inicio." });
  });
});

describe("planes y tarifas", () => {
  it("lee un plan con tipo y periodicidad permitidos", () => {
    const area = plan;
    expect(leerPlan(form({ id: "", p_area: area, nombre: "  Bus  escolar ", tipo: "servicio", periodicidad: "sin_confirmar", solicitable: "si", modo: "voucher" }))).toEqual({
      datos: { id: null, area, nombre: "Bus escolar", tipo: "servicio", periodicidad: "sin_confirmar", descripcion: null, solicitable: true, modo: "voucher" },
    });
    expect(leerPlan(form({ p_area: area, nombre: "Bus", tipo: "servicio", periodicidad: "mensual" }))).toMatchObject({ datos: { solicitable: false, modo: "aprobacion" } });
    expect(leerPlan(form({ nombre: "Bus", tipo: "servicio", periodicidad: "mensual" }))).toMatchObject({ datos: { area: null } });
    expect(leerPlan(form({ p_area: plan, nombre: "Bus", tipo: "servicio", periodicidad: "anual" }))).toEqual({ error: "Elige la periodicidad." });
    expect(leerPlan(form({ id: "x", p_area: plan, nombre: "Bus", tipo: "servicio", periodicidad: "mensual" }))).toEqual({ error: "El plan no es válido." });
  });

  it("solo programa tarifas desde hoy", () => {
    expect(leerTarifa(form({ importe: "65", desde: "2027-01-01" }), "2026-12-09")).toEqual({ datos: { centavos: 6500, desde: "2027-01-01" } });
    expect(leerTarifa(form({ importe: "65", desde: "2026-12-09" }), "2026-12-09")).toHaveProperty("datos");
    expect(leerTarifa(form({ importe: "65", desde: "2026-12-08" }), "2026-12-09")).toEqual({
      error: "Una tarifa nueva empieza hoy o en una fecha futura.",
    });
  });
});

describe("plan del alumno y beneficios", () => {
  it("valida el orden de las fechas y admite un final abierto", () => {
    expect(leerAsignacion(form({ plan, desde: "2027-01-01", hasta: "" }))).toEqual({ datos: { planId: plan, desde: "2027-01-01", hasta: null } });
    expect(leerAsignacion(form({ plan, desde: "2027-01-10", hasta: "2027-01-09" }))).toEqual({
      error: "La fecha de fin no puede ser anterior al inicio.",
    });
  });

  it("lee una beca en porcentaje y un precio acordado en centavos", () => {
    const base = { plan, tipo: "beca", motivo: " Beca  deportiva ", desde: "2027-01-01" };
    expect(leerBeneficio(form({ ...base, modalidad: "porcentaje", valor: "50 %" }))).toEqual({
      datos: { planId: plan, tipo: "beca", modalidad: "porcentaje", porcentaje: 50, centavos: null, motivo: "Beca deportiva", desde: "2027-01-01", hasta: null },
    });
    expect(leerBeneficio(form({ ...base, tipo: "acuerdo", modalidad: "precio", valor: "0" }))).toMatchObject({ datos: { centavos: 0, porcentaje: null } });
    expect(leerBeneficio(form({ ...base, modalidad: "descuento", valor: "0" }))).toEqual({ error: "El importe debe ser mayor que cero." });
  });

  it("exige motivo, tipo conocido y porcentaje entre 1 y 100", () => {
    const base = { plan, tipo: "beca", modalidad: "porcentaje", valor: "10", motivo: "Beca", desde: "2027-01-01" };
    expect(leerBeneficio(form({ ...base, motivo: "  " }))).toEqual({ error: "Escribe el motivo." });
    expect(leerBeneficio(form({ ...base, tipo: "premio" }))).toEqual({ error: "Elige el tipo de beneficio." });
    expect(leerBeneficio(form({ ...base, valor: "0" }))).toEqual({ error: "El porcentaje debe estar entre 1 y 100." });
    expect(leerBeneficio(form({ ...base, valor: "12.5" }))).toEqual({ error: "El porcentaje debe estar entre 1 y 100." });
    expect(leerBeneficio(form({ ...base, motivo: "x".repeat(301) }))).toEqual({ error: "Usa como máximo 300 caracteres en el motivo." });
  });
});

describe("reglas pendientes", () => {
  it("vacío deja la regla sin definir", () => {
    expect(leerRegla("descuento_segundo_hermano", form({ valor: "" }))).toEqual({ datos: { porcentaje: null, opcion: null } });
    expect(leerRegla("descuento_segundo_hermano", form({ valor: "10" }))).toEqual({ datos: { porcentaje: 10, opcion: null } });
    expect(leerRegla("descuento_tercer_hermano", form({ valor: "150" }))).toEqual({ error: "El porcentaje debe estar entre 0 y 100." });
    expect(leerRegla("acumulacion_beneficios", form({ valor: "acumula" }))).toEqual({ datos: { porcentaje: null, opcion: "acumula" } });
    expect(leerRegla("acumulacion_beneficios", form({ valor: "10" }))).toEqual({ error: "Elige si los beneficios se acumulan." });
  });
});
