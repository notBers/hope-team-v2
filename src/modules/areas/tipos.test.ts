import { describe, expect, it } from "vitest";
import { elegirArea, type Area } from "./tipos";

const equipo: Area = { id: "e", clave: "equipo", nombre: "Equipo", responsable: "Tata", nivel: "gestion", modulos: ["academia"] };
const comercial: Area = { id: "c", clave: "comercial", nombre: "Tienda y taller", responsable: "Ursu", nivel: "consulta", modulos: ["tienda", "taller"] };

describe("área activa", () => {
  it("usa la preferida solo si la cuenta la tiene", () => {
    expect(elegirArea([equipo, comercial], "c")).toBe(comercial);
    expect(elegirArea([equipo], "c")).toBe(equipo);
    expect(elegirArea([], "c")).toBeNull();
  });
  it("un módulo siempre lleva a su área, aunque se prefiera otra", () => {
    expect(elegirArea([equipo, comercial], "c", "academia")).toBe(equipo);
    expect(elegirArea([comercial], undefined, "academia")).toBeNull();
  });
});
