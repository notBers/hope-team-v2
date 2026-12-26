import { describe, expect, it } from "vitest";
import { areasDelReporte } from "./datos";

const equipo = { id: "equipo" };
const comercial = { id: "comercial" };

describe("áreas de un reporte", () => {
  it("usa el área activa salvo que se pida otra consultable o el consolidado", () => {
    expect(areasDelReporte([equipo, comercial], equipo, undefined)).toEqual([equipo]);
    expect(areasDelReporte([equipo, comercial], equipo, "comercial")).toEqual([comercial]);
    expect(areasDelReporte([equipo, comercial], equipo, "consolidado")).toEqual([equipo, comercial]);
  });
  it("no entrega un área que la sesión no consulta", () => {
    expect(areasDelReporte([equipo], equipo, "comercial")).toBeNull();
    expect(areasDelReporte([equipo], equipo, "consolidado")).toEqual([equipo]);
  });
});
