import { describe, expect, it } from "vitest";
import { agruparDestinos, centavosDeTexto, cuadrar, leerLineas, leerModo, nombreDestino, nombreLineaResultado, resumenEnvio, textoDolares } from "./reparto";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("cuadrar", () => {
  it("dice cuánto sobra sin asignarlo", () => {
    expect(cuadrar(10000, [6000, 2500, 1000])).toEqual({ asignado: 9500, sobra: 500, falta: 0 });
  });
  it("cuenta el saldo a favor elegido", () => {
    expect(cuadrar(10000, [6000, 2500, 1000], 500)).toEqual({ asignado: 10000, sobra: 0, falta: 0 });
  });
  it("dice cuánto sobrepasa", () => {
    expect(cuadrar(9000, [6000, 4000])).toEqual({ asignado: 10000, sobra: 0, falta: 1000 });
  });
});

describe("importes escritos", () => {
  it("lee dólares con coma o punto", () => {
    expect(centavosDeTexto("25")).toBe(2500);
    expect(centavosDeTexto("12,5")).toBe(1250);
    expect(centavosDeTexto("0.00")).toBe(0);
  });
  it("vacío o ilegible es null", () => {
    expect(centavosDeTexto("")).toBeNull();
    expect(centavosDeTexto("veinte")).toBeNull();
    expect(centavosDeTexto("1.234")).toBeNull();
  });
  it("escribe centavos como dólares", () => {
    expect(textoDolares(1250)).toBe("12.50");
    expect(textoDolares(5)).toBe("0.05");
  });
});

describe("destinos", () => {
  const mes = { periodo_desde: "2027-01-01", periodo_hasta: "2027-01-31" };
  const ana = { origen: "academia" as const, alumno_id: "a", alumno: "Ana", concepto: "Mensualidad", ...mes };
  const tienda = { origen: "tienda" as const, alumno_id: null, alumno: null, concepto: "Tienda · Pedido P-000001", ...mes };
  const luis = { origen: "academia" as const, alumno_id: "l", alumno: "Luis", concepto: "Mensualidad", ...mes };
  it("agrupa por hijo y deja la tienda al final", () => {
    expect(agruparDestinos([tienda, ana, luis]).map((g) => g.titulo)).toEqual(["Ana", "Luis", "Tienda"]);
  });
  it("no repite «Tienda» en el nombre del pedido", () => {
    expect(nombreDestino(tienda)).toBe("Tienda · Pedido P-000001");
    expect(nombreDestino(ana)).toBe("Ana · Mensualidad · enero de 2027");
    expect(nombreDestino({ ...ana, periodo_hasta: "2027-01-15" })).toContain("Mensualidad · ");
  });
});

describe("resumen del envío", () => {
  it("dice lo que queda por pagar", () => {
    expect(resumenEnvio({ total: 10000, modo: "cargos", aplicar: 7500, credito: 2500, deudaRestante: 3500 })).toBe(
      "Transferiste USD 100.00. Pides pagar 75.00 y guardar 25.00 a favor. Si se aprueba, te quedarán USD 35.00 por pagar.",
    );
  });
  it("explica el saldo a favor y la ayuda sin jerga", () => {
    expect(resumenEnvio({ total: 2000, modo: "anticipo", aplicar: 0, credito: 2000, deudaRestante: 5000 })).toContain("saldo a favor");
    expect(resumenEnvio({ total: 2000, modo: "ayuda", aplicar: 0, credito: 0, deudaRestante: 5000 })).toContain("te ayudará");
  });
});

describe("lectura en el servidor", () => {
  it("acepta líneas de la familia", () => {
    expect(leerLineas(JSON.stringify([{ cargo_id: uuid(1), importe_centavos: 2500 }]), { conVista: false })).toEqual({
      datos: [{ cargo_id: uuid(1), importe_centavos: 2500 }],
    });
  });
  it("exige a la administración el saldo revisado", () => {
    expect(leerLineas(JSON.stringify([{ cargo_id: uuid(1), importe_centavos: 2500 }]), { conVista: true })).toHaveProperty("error");
    expect(
      leerLineas(JSON.stringify([{ cargo_id: uuid(1), importe_centavos: 2500, pendiente_centavos: 6000, en_revision_otros_centavos: 0 }]), { conVista: true }),
    ).toHaveProperty("datos");
  });
  it("rechaza repetidos, ceros, decimales y formas extrañas", () => {
    const l = { cargo_id: uuid(1), importe_centavos: 100 };
    expect(leerLineas(JSON.stringify([l, l]), { conVista: false })).toHaveProperty("error");
    expect(leerLineas(JSON.stringify([{ ...l, importe_centavos: 0 }]), { conVista: false })).toHaveProperty("error");
    expect(leerLineas(JSON.stringify([{ ...l, importe_centavos: 1.5 }]), { conVista: false })).toHaveProperty("error");
    expect(leerLineas(JSON.stringify([{ ...l, cargo_id: "x" }]), { conVista: false })).toHaveProperty("error");
    expect(leerLineas("{", { conVista: false })).toHaveProperty("error");
    expect(leerLineas(JSON.stringify({ a: 1 }), { conVista: false })).toHaveProperty("error");
  });
  it("solo acepta los tres modos", () => {
    expect(leerModo("ayuda")).toEqual({ datos: "ayuda" });
    expect(leerModo("otro")).toHaveProperty("error");
  });
});

describe("líneas del resultado", () => {
  it("dicen de qué hijo y de qué mes son", () => {
    expect(nombreLineaResultado({ concepto: "Mensualidad", origen: "academia", alumno: "Luis", periodo_desde: "2027-01-01", periodo_hasta: "2027-01-31" })).toBe(
      "Luis · Mensualidad · enero de 2027",
    );
  });
  it("un pedido conserva su nombre y un cargo oculto queda genérico", () => {
    expect(nombreLineaResultado({ concepto: "Tienda · Pedido P-000001", origen: "tienda" })).toBe("Tienda · Pedido P-000001");
    expect(nombreLineaResultado({ concepto: null })).toBe("Cargo");
  });
});
