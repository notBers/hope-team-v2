import { describe, expect, it } from "vitest";
import {
  atrasado,
  compararPresupuestos,
  contarGrupo,
  leerGrupo,
  leerPesos,
  ordenarPorUrgencia,
  presupuestoBase,
  puedeCambiar,
  siguientePaso,
  textoPesos,
  totalConceptos,
  totalPorTipo,
} from "./estados";
import type { Estado, EstadoPresupuesto, Linea, Presupuesto } from "./tipos";

const linea = (datos: Partial<Linea>): Linea => ({ id: "l", tipo: "mano_obra", descripcion: "Ajuste", variante_id: null, cantidad: 1, precio_centavos: 1000, subtotal_centavos: 1000, ...datos });
const presupuesto = (numero: number, estado: EstadoPresupuesto): Presupuesto => ({
  id: String(numero), numero, estado, diagnostico: "d", nota: null, total_centavos: 1000, creado_en: "", enviado_en: null, respondido_en: null, motivo_respuesta: null, lineas: [],
});
const trabajo = (estado: Estado, extra: { presupuestos?: Presupuesto[]; puede_cotizar?: boolean; debe?: number } = {}) => ({
  estado,
  presupuestos: extra.presupuestos ?? [],
  puede_cotizar: extra.puede_cotizar ?? true,
  mecanico_id: null,
  dinero: { cargo_id: null, total_centavos: null, pagado_centavos: 0, pendiente_centavos: extra.debe ?? 0, vence_el: null, en_revision: false },
});

describe("taller: transiciones", () => {
  it("solo ofrece los saltos directos que admite la base", () => {
    expect(puedeCambiar("solicitado", "en_revision")).toBe(true);
    expect(puedeCambiar("listo", "en_proceso")).toBe(true);
    expect(puedeCambiar("en_revision", "aprobado")).toBe(false);
    expect(puedeCambiar("listo", "entregado")).toBe(false);
  });
});

describe("taller: siguiente paso", () => {
  it("guía a cada rol", () => {
    expect(siguientePaso(trabajo("solicitado"), "admin").paso).toBe("abrir");
    expect(siguientePaso(trabajo("solicitado"), "familia").paso).toBe("esperar");
    expect(siguientePaso(trabajo("en_revision"), "mecanico").paso).toBe("presupuestar");
    expect(siguientePaso(trabajo("en_revision", { puede_cotizar: false }), "mecanico").paso).toBe("diagnosticar");
    expect(siguientePaso(trabajo("cotizado"), "familia").paso).toBe("responder");
    expect(siguientePaso(trabajo("cotizado"), "mecanico").paso).toBe("esperar");
    expect(siguientePaso(trabajo("aprobado"), "mecanico").paso).toBe("empezar");
    expect(siguientePaso(trabajo("en_proceso"), "admin").paso).toBe("terminar");
    expect(siguientePaso(trabajo("listo"), "admin").paso).toBe("entregar");
    expect(siguientePaso(trabajo("listo", { debe: 500 }), "familia").paso).toBe("pagar");
    expect(siguientePaso(trabajo("entregado"), "familia").paso).toBe("cerrado");
    expect(siguientePaso(trabajo("cancelado"), "admin").paso).toBe("cerrado");
  });

  it("un cambio de presupuesto en marcha pide respuesta antes de seguir", () => {
    const presupuestos = [presupuesto(2, "enviado"), presupuesto(1, "aprobado")];
    expect(siguientePaso(trabajo("en_proceso", { presupuestos }), "familia").paso).toBe("responder");
    expect(siguientePaso(trabajo("en_proceso", { presupuestos }), "admin").paso).toBe("responder");
    expect(siguientePaso(trabajo("en_proceso", { presupuestos }), "mecanico").paso).toBe("terminar");
  });

  it("avisa del rechazo", () => {
    const presupuestos = [presupuesto(1, "rechazado")];
    expect(siguientePaso(trabajo("en_revision", { presupuestos }), "admin").titulo).toBe("El cliente no aceptó el presupuesto");
  });
});

describe("taller: totales", () => {
  it("suma en centavos enteros por tipo", () => {
    const l = [linea({ cantidad: 2, precio_centavos: 3333 }), linea({ tipo: "refaccion", precio_centavos: 10 })];
    expect(totalConceptos(l)).toBe(6676);
    expect(totalPorTipo(l, "refaccion")).toBe(10);
  });

  it("lee pesos escritos a mano sin flotantes", () => {
    expect(leerPesos("$ 1,250.50")).toBe(125050);
    expect(leerPesos("80")).toBe(8000);
    expect(leerPesos("0.1")).toBe(10);
    expect(leerPesos("19.99")).toBe(1999);
    expect(leerPesos("1,5")).toBeNull();
    expect(leerPesos("-4")).toBeNull();
    expect(leerPesos("")).toBeNull();
    expect(textoPesos(1999)).toBe("19.99");
    expect(textoPesos(8000)).toBe("80");
    expect(textoPesos(5)).toBe("0.05");
  });

  it("compara lo aprobado con lo propuesto", () => {
    const aprobado = [linea({}), linea({ tipo: "refaccion", variante_id: "v1", descripcion: "Cadena" })];
    const propuesto = [linea({ precio_centavos: 1500 }), linea({ descripcion: "Purga" })];
    expect(compararPresupuestos(aprobado, propuesto).map((c) => [c.descripcion, c.tipo])).toEqual([
      ["Ajuste", "cambiado"],
      ["Purga", "nuevo"],
      ["Cadena", "quitado"],
    ]);
  });

  it("el editor parte del último presupuesto no sustituido", () => {
    expect(presupuestoBase([presupuesto(3, "sustituido"), presupuesto(2, "aprobado")])?.numero).toBe(2);
    expect(presupuestoBase([])).toBeNull();
  });
});

describe("taller: fechas y tablero", () => {
  it("una bici lista o entregada no está atrasada", () => {
    const v = (estado: Estado) => ({ estado, prometido_para: "2026-12-01" });
    expect(atrasado(v("en_proceso"), "2026-12-02")).toBe(true);
    expect(atrasado(v("en_proceso"), "2026-12-01")).toBe(false);
    expect(atrasado(v("listo"), "2026-12-02")).toBe(false);
    expect(atrasado(v("entregado"), "2026-12-02")).toBe(false);
  });

  it("ordena por urgencia", () => {
    const v = (numero: number, estado: Estado, prometido_para: string | null = null) => ({ numero, estado, prometido_para });
    const orden = ordenarPorUrgencia(
      [v(1, "listo"), v(2, "cotizado"), v(3, "aprobado"), v(4, "en_proceso"), v(5, "solicitado", "2026-12-01"), v(6, "aprobado", "2026-12-30")],
      "2026-12-26",
    );
    expect(orden.map((x) => x.numero)).toEqual([5, 6, 4, 3, 2, 1]);
  });

  it("cuenta cada pestaña desde por_estado", () => {
    expect(contarGrupo({ en_revision: 2, cotizado: 1, entregado: 4 }, "revision")).toBe(3);
    expect(contarGrupo({ en_revision: 2, cotizado: 1, entregado: 4 }, "activos")).toBe(3);
    expect(leerGrupo("listos")).toBe("listos");
    expect(leerGrupo("x")).toBe("activos");
  });
});
