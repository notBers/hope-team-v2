import { describe, expect, it } from "vitest";
import { validarDefinicion } from "./definicion";
import { crearMundoFicticio, idFicticio } from "./ficticio";
import { planificar, renderizar, type FamiliaHechos, type Hechos, type ReglaPlan } from "./planificador";
import { simular30Dias } from "./simulacion";
import { desdeMeta, enmascarar, listaAutorizada, normalizarTelefono } from "./telefono";
import { desdeMexico, enMexico, enVentana, siguienteHueco } from "./tiempo";
import type { Definicion, Grupo } from "./tipos";

const CAT = "00000000-0000-4000-8000-0000000000c1";
const CAT2 = "00000000-0000-4000-8000-0000000000c2";
const todas: Grupo = { tipo: "grupo", union: "y", elementos: [] };

function familia(n: number, cambios: Partial<FamiliaHechos> = {}): FamiliaHechos {
  return {
    id: idFicticio(1, n),
    nombre: `Familia ${n}`,
    alumnos: [{ id: idFicticio(2, n), nombre: `Hijo${n}`, categoria: CAT }],
    contactos: [{ id: idFicticio(4, n), telefono: `+5255000000${String(n).padStart(2, "0")}`, finalidades: ["cobros", "agenda", "tienda", "consultas"] }],
    cargos: [],
    a_favor: 0,
    pedidos: [],
    pagos: [],
    ...cambios,
  };
}

function regla(definicion: Partial<Definicion>, proposito: ReglaPlan["proposito"] = "cobros", variables = ["familia", "alumnos", "saldo", "vence"]): ReglaPlan {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    version: 1,
    proposito,
    variables,
    definicion: {
      disparador: { tipo: "vencimiento", momento: "antes", dias: 3 },
      audiencia: todas,
      exclusiones: null,
      plantilla: "hope_saldo_pendiente",
      calendario: { desde: null, hasta: null, dias: [1, 2, 3, 4, 5, 6, 7], hora_desde: "08:00", hora_hasta: "19:00", silencios: [] },
      frecuencia: { intervalo_dias: 2, maximo: 1 },
      ...definicion,
    },
  };
}

// Lunes 4 de enero de 2027, 10:00 en Ciudad de México.
const ahora = desdeMexico("2027-01-04", "10:00");
const dia = 24 * 3600 * 1000;

describe("teléfonos", () => {
  it("normaliza a E.164 y rechaza lo ambiguo", () => {
    expect(normalizarTelefono("55 1234 5678")).toBe("+525512345678");
    expect(normalizarTelefono("525512345678")).toBe("+525512345678");
    expect(normalizarTelefono("0034 600 111 222")).toBe("+34600111222");
    // México: el «1» móvil antiguo que envía WhatsApp equivale al número sin él.
    expect(normalizarTelefono("+52 1 55 1234 5678")).toBe("+525512345678");
    expect(normalizarTelefono("+52 55 1234 5678")).toBe("+525512345678");
    expect(desdeMeta("5215512345678")).toBe("+525512345678");
    expect(desdeMeta("525512345678")).toBe("+525512345678");
    // Un número de 11 dígitos tras +52 que no empieza por 1 no se toca.
    expect(normalizarTelefono("+5221234567890")).toBe("+5221234567890");
    expect(normalizarTelefono("12345")).toBeNull();
    expect(normalizarTelefono("+0123456789")).toBeNull();
    expect(enmascarar("+525512345678")).toBe("+52 ••• 78");
    expect(enmascarar("+34600111222")).toBe("+346 ••• 22");
    expect(listaAutorizada("+525512345678, 5512345678, basura")).toEqual(["+525512345678"]);
  });
});

describe("horario del centro de México", () => {
  const ventana = { dias: [1, 2, 3, 4, 5], hora_desde: "08:00", hora_hasta: "19:00", silencios: [{ desde: "2027-01-05", hasta: "2027-01-05" }] };
  it("usa UTC−6 sin horario de verano", () => {
    expect(enMexico(desdeMexico("2027-07-01", "08:30"))).toMatchObject({ fecha: "2027-07-01", hora: "08:30" });
    expect(desdeMexico("2027-01-04", "10:00").toISOString()).toBe("2027-01-04T16:00:00.000Z");
  });
  it("mueve al siguiente hueco permitido y respeta silencios y fines de semana", () => {
    expect(enVentana(ventana, ahora)).toBe(true);
    const tarde = desdeMexico("2027-01-04", "20:00");
    // El martes 5 está en silencio: pasa al miércoles 6 a las 08:00.
    expect(siguienteHueco(ventana, tarde, new Date(tarde.getTime() + 5 * dia))?.toISOString()).toBe(desdeMexico("2027-01-06", "08:00").toISOString());
    const viernesNoche = desdeMexico("2027-01-08", "21:00");
    expect(siguienteHueco(ventana, viernesNoche, new Date(viernesNoche.getTime() + 5 * dia))?.toISOString()).toBe(desdeMexico("2027-01-11", "08:00").toISOString());
    expect(siguienteHueco(ventana, viernesNoche, new Date(viernesNoche.getTime() + dia))).toBeNull();
  });
});

describe("validación de reglas", () => {
  const base = regla({}).definicion;
  it("acepta una definición tipada y normaliza días y exclusiones vacías", () => {
    const r = validarDefinicion("cobros", { ...base, calendario: { ...base.calendario, dias: [5, 1, 1] }, exclusiones: { tipo: "grupo", union: "o", elementos: [] } });
    expect("datos" in r && r.datos.definicion.calendario.dias).toEqual([1, 5]);
    expect("datos" in r && r.datos.definicion.exclusiones).toBeNull();
  });
  it.each([
    ["disparador de otro propósito", "pagos", base],
    ["campo desconocido", "cobros", { ...base, audiencia: { tipo: "grupo", union: "y", elementos: [{ tipo: "condicion", campo: "sql", op: "en", valor: ["1=1"] }] } }],
    ["valor no tipado", "cobros", { ...base, audiencia: { tipo: "grupo", union: "y", elementos: [{ tipo: "condicion", campo: "categoria", op: "en", valor: ["'; drop table familias; --"] }] } }],
    ["unión desconocida", "cobros", { ...base, audiencia: { tipo: "grupo", union: "xor", elementos: [] } }],
    ["cuatro niveles", "cobros", { ...base, audiencia: { tipo: "grupo", union: "y", elementos: [{ tipo: "grupo", union: "o", elementos: [{ tipo: "grupo", union: "y", elementos: [{ tipo: "grupo", union: "y", elementos: [] }] }] }] } }],
    ["horario invertido", "cobros", { ...base, calendario: { ...base.calendario, hora_desde: "19:00", hora_hasta: "08:00" } }],
    ["repetir un evento", "agenda", { ...base, disparador: { tipo: "antes_evento", cantidad: 1, unidad: "dias" }, frecuencia: { intervalo_dias: 1, maximo: 2 } }],
    ["tipo de evento en cobros", "cobros", { ...base, audiencia: { tipo: "grupo", union: "y", elementos: [{ tipo: "condicion", campo: "tipo_evento", op: "es", valor: "carrera" }] } }],
    ["deuda con decimales", "cobros", { ...base, audiencia: { tipo: "grupo", union: "y", elementos: [{ tipo: "condicion", campo: "deuda", op: "mayor_o_igual", valor: 10.5 }] } }],
    ["plantilla con mayúsculas", "cobros", { ...base, plantilla: "Saldo" }],
  ])("rechaza %s", (_, proposito, definicion) => {
    expect("error" in validarDefinicion(proposito, definicion)).toBe(true);
  });
});

describe("planificador", () => {
  const vence = "2027-01-07";
  const hermanos = familia(1, {
    alumnos: [
      { id: idFicticio(2, 11), nombre: "Mateo", categoria: CAT },
      { id: idFicticio(2, 12), nombre: "Lucía", categoria: CAT2 },
    ],
    cargos: [
      { id: idFicticio(3, 11), alumno: idFicticio(2, 11), vence, saldo: 6000 },
      { id: idFicticio(3, 12), alumno: idFicticio(2, 12), vence, saldo: 6000 },
    ],
  });
  const hechos: Hechos = { familias: [hermanos], sesiones: [] };
  const opciones = { desde: ahora, hasta: new Date(ahora.getTime() + 30 * dia), ahora };

  it("agrupa hermanos en un mensaje por cuenta familiar con clave única", () => {
    const plan = planificar(regla({}), hechos, opciones);
    expect(plan.candidatos).toHaveLength(1);
    const c = plan.candidatos[0];
    expect(c.variables).toMatchObject({ familia: "Familia 1", alumnos: "Mateo y Lucía", saldo: "$120.00" });
    expect(c.referencias).toHaveLength(2);
    expect(c.clave).toBe(`whatsapp:cobros:vence:${vence}:${hermanos.contactos[0].id}:${desdeMexico("2027-01-04", "08:00").toISOString()}`);
    // La ocurrencia era a las 08:00; se programa ahora, dentro del horario.
    expect(c.programado_para).toBe(ahora.toISOString());
  });

  it("es determinista: planificar dos veces da las mismas claves", () => {
    expect(planificar(regla({}), hechos, opciones).candidatos.map((c) => c.clave)).toEqual(planificar(regla({}), hechos, opciones).candidatos.map((c) => c.clave));
  });

  it("repite hasta el máximo por ocurrencia con su intervalo", () => {
    const plan = planificar(regla({ frecuencia: { intervalo_dias: 2, maximo: 3 } }), hechos, opciones);
    expect(plan.candidatos.map((c) => enMexico(new Date(c.ocurrencia)).fecha)).toEqual(["2027-01-04", "2027-01-06", "2027-01-08"]);
    expect(new Set(plan.candidatos.map((c) => c.clave)).size).toBe(3);
  });

  it("registra exclusiones, falta de contacto y de consentimiento, y deuda compensada", () => {
    const h: Hechos = {
      sesiones: [],
      familias: [
        familia(2, { cargos: [{ id: idFicticio(3, 2), alumno: null, vence, saldo: 100 }] }),
        familia(3, { cargos: [{ id: idFicticio(3, 3), alumno: null, vence, saldo: 100 }], contactos: [] }),
        familia(4, { cargos: [{ id: idFicticio(3, 4), alumno: null, vence, saldo: 100 }], contactos: [{ id: idFicticio(4, 4), telefono: "+525500000004", finalidades: ["agenda"] }] }),
        familia(5, { cargos: [{ id: idFicticio(3, 5), alumno: null, vence, saldo: 100 }], a_favor: 500 }),
        familia(6), // sin deuda: no es audiencia de cobros
      ],
    };
    const excluir: Grupo = { tipo: "grupo", union: "o", elementos: [{ tipo: "condicion", campo: "familia", op: "en", valor: [idFicticio(1, 2)] }] };
    const plan = planificar(regla({ exclusiones: excluir }), h, opciones);
    expect(plan.candidatos).toHaveLength(0);
    expect(Object.fromEntries(plan.omisiones.map((o) => [o.familiaNombre, o.motivo]))).toEqual({
      "Familia 2": "exclusion",
      "Familia 3": "sin_contacto",
      "Familia 4": "sin_consentimiento",
      "Familia 5": "deuda_compensada",
    });
  });

  it("D037: no reclama lo que está en revisión y nombra solo el resto", () => {
    const pausa = (ids: number[]) => ({ ...hermanos, cargos: hermanos.cargos.map((c, i) => ({ ...c, en_pausa: ids.includes(i) })) });
    // Política activa, un comprobante cubre los dos cargos: se omite con motivo.
    const todo = planificar(regla({}), { familias: [pausa([0, 1])], sesiones: [] }, opciones);
    expect(todo.candidatos).toHaveLength(0);
    expect(todo.omisiones.map((o) => o.motivo)).toEqual(["reclamo_en_pausa"]);
    // Cubre solo el de Mateo: el mensaje reclama $60 de Lucía.
    const parte = planificar(regla({}), { familias: [pausa([0])], sesiones: [] }, opciones);
    expect(parte.candidatos).toHaveLength(1);
    expect(parte.candidatos[0].variables).toMatchObject({ alumnos: "Mateo y Lucía", saldo: "$60.00" });
    expect(parte.candidatos[0].referencias).toEqual([idFicticio(3, 12)]);
    // Misma clave que sin pausa: al resolverse la revisión no se duplica.
    expect(parte.candidatos[0].clave).toBe(planificar(regla({}), hechos, opciones).candidatos[0].clave);
    // Recordatorio por fecha (sin cargos de referencia): resta lo pausado del saldo.
    const porFecha = regla({ disparador: { tipo: "fecha", fecha: "2027-01-05", hora: "09:00" } });
    expect(planificar(porFecha, { familias: [{ ...pausa([0]), a_favor: 1000 }], sesiones: [] }, opciones).candidatos[0].variables.saldo).toBe("$50.00");
    // Política desactivada (pausar_reclamos = falso): la base no marca nada y se reclama todo.
    expect(planificar(regla({}), { familias: [pausa([])], sesiones: [] }, opciones).candidatos[0].variables.saldo).toBe("$120.00");
    // El simulador de administración incluye una familia con un comprobante en revisión.
    const mundo = crearMundoFicticio(ahora, [{ id: CAT }]);
    const sim = planificar(porFecha, mundo, opciones);
    const sexta = mundo.familias[5];
    expect(sim.omisiones.filter((o) => o.familia === sexta.id).map((o) => o.motivo)).toEqual(["reclamo_en_pausa"]);
    expect(sim.candidatos.some((c) => c.familia === sexta.id)).toBe(false);
    expect(sim.candidatos.length).toBeGreaterThan(0);
  });

  it("evalúa grupos Y/O anidados", () => {
    const h: Hechos = { sesiones: [], familias: [1, 2, 3].map((n) => familia(n, { cargos: [{ id: idFicticio(3, n), alumno: null, vence, saldo: n * 1000 }] })) };
    h.familias[2].alumnos[0].categoria = CAT2;
    const audiencia: Grupo = {
      tipo: "grupo",
      union: "o",
      elementos: [
        { tipo: "condicion", campo: "categoria", op: "en", valor: [CAT2] },
        { tipo: "grupo", union: "y", elementos: [{ tipo: "condicion", campo: "deuda", op: "mayor_o_igual", valor: 2000 }, { tipo: "condicion", campo: "categoria", op: "en", valor: [CAT] }] },
      ],
    };
    expect(planificar(regla({ audiencia }), h, opciones).candidatos.map((c) => c.familiaNombre)).toEqual(["Familia 2", "Familia 3"]);
  });

  it("recuerda actividades a la categoría (o a todo el equipo), respeta el tipo y caduca al empezar", () => {
    const inicio = desdeMexico("2027-01-09", "09:00").toISOString();
    const h: Hechos = {
      familias: [familia(1), familia(2, { alumnos: [{ id: idFicticio(2, 2), nombre: "Otro", categoria: CAT2 }] })],
      sesiones: [
        { id: idFicticio(7, 1), tipo: "carrera", categorias: [CAT], titulo: "Final", inicio, estado: "programada", version: 1, actualizado_en: ahora.toISOString(), lugar: "Cancha 2", cambios: [] },
        { id: idFicticio(7, 2), tipo: "entrenamiento", categorias: [CAT], titulo: null, inicio, estado: "programada", version: 1, actualizado_en: ahora.toISOString(), lugar: null, cambios: [] },
        { id: idFicticio(7, 3), tipo: "carrera", categorias: [CAT], titulo: null, inicio, estado: "cancelada", version: 2, actualizado_en: ahora.toISOString(), lugar: null, cambios: [{ accion: "cancelar", en: ahora.toISOString() }] },
      ],
    };
    const audiencia: Grupo = { tipo: "grupo", union: "y", elementos: [{ tipo: "condicion", campo: "tipo_evento", op: "es", valor: "carrera" }] };
    const r = regla({ disparador: { tipo: "antes_evento", cantidad: 1, unidad: "dias" }, audiencia, plantilla: "hope_proximo_evento" }, "agenda", ["alumnos", "evento", "fecha", "hora", "lugar"]);
    const plan = planificar(r, h, opciones);
    expect(plan.candidatos).toHaveLength(1);
    expect(plan.candidatos[0]).toMatchObject({ familiaNombre: "Familia 1", unidad: `sesion:${idFicticio(7, 1)}:antes`, caduca_en: inicio, referencia_inicio: inicio });
    expect(plan.candidatos[0].variables).toMatchObject({ evento: "Final", hora: "09:00", lugar: "Cancha 2" });
    // Si el único horario permitido cae después del evento, se omite con motivo.
    const domingo = regla({ disparador: { tipo: "antes_evento", cantidad: 1, unidad: "dias" }, audiencia, calendario: { ...r.definicion.calendario, dias: [7] } }, "agenda", []);
    expect(planificar(domingo, h, opciones).omisiones.map((o) => o.motivo)).toEqual(["fuera_de_horario"]);
    // Cancelación: avisa del evento cancelado que aún no ocurrió.
    const cancelados = planificar(regla({ disparador: { tipo: "evento_cancelado" } }, "agenda", []), h, opciones);
    expect(cancelados.candidatos.map((c) => c.unidad)).toEqual([`sesion:${idFicticio(7, 3)}:cancelada`]);
  });

  it("una actividad sin categorías llega a todo el equipo", () => {
    const h: Hechos = {
      familias: [familia(1), familia(2, { alumnos: [{ id: idFicticio(2, 2), nombre: "Otro", categoria: null }] })],
      sesiones: [{ id: idFicticio(7, 9), tipo: "rodada", categorias: [], titulo: null, inicio: desdeMexico("2027-01-09", "09:00").toISOString(), estado: "programada", version: 1, actualizado_en: ahora.toISOString(), lugar: null, cambios: [] }],
    };
    const plan = planificar(regla({ disparador: { tipo: "antes_evento", cantidad: 1, unidad: "dias" } }, "agenda", ["evento", "lugar"]), h, opciones);
    expect(plan.candidatos).toHaveLength(2);
    expect(plan.candidatos[0].variables).toEqual({ evento: "rodada", lugar: "el punto de reunión" });
  });

  it("pagos validados y pedidos listos usan su propia unidad", () => {
    const h: Hechos = {
      sesiones: [],
      familias: [familia(1, {
        pagos: [{ id: idFicticio(6, 1), estado: "validado", revisado_en: ahora.toISOString(), importe: 6000, recibo: 42, fecha: "2027-01-03" }],
        pedidos: [{ id: idFicticio(5, 1), numero: 7, total: 2500, confirmado_en: ahora.toISOString() }],
      })],
    };
    const pago = planificar(regla({ disparador: { tipo: "pago_validado" } }, "pagos", ["importe", "recibo"]), h, opciones);
    expect(pago.candidatos[0]).toMatchObject({ unidad: `pago:${idFicticio(6, 1)}:validado`, variables: { importe: "$60.00", recibo: "42" } });
    const pedido = planificar(regla({ disparador: { tipo: "pedido_listo" } }, "tienda", ["pedido", "total"]), h, opciones);
    expect(pedido.candidatos[0]).toMatchObject({ unidad: `pedido:${idFicticio(5, 1)}`, variables: { pedido: "n.º 7", total: "$25.00" } });
  });

  it("un número compartido recibe el mensaje de cada cuenta sin mezclar datos", () => {
    const compartido = "+525500000777";
    const h: Hechos = {
      sesiones: [],
      familias: [1, 2].map((n) => familia(n, {
        cargos: [{ id: idFicticio(3, n), alumno: idFicticio(2, n), vence, saldo: n * 1000 }],
        contactos: [{ id: idFicticio(4, n), telefono: compartido, finalidades: ["cobros"] }],
      })),
    };
    const plan = planificar(regla({}), h, opciones);
    expect(plan.candidatos.map((c) => [c.familiaNombre, c.variables.alumnos, c.variables.saldo])).toEqual([
      ["Familia 1", "Hijo1", "$10.00"],
      ["Familia 2", "Hijo2", "$20.00"],
    ]);
  });

  it("180 familias y más de 1.000 registros: claves únicas y cada mensaje con datos de su familia", () => {
    const mundo = crearMundoFicticio(ahora, [CAT, CAT2].map((id) => ({ id })), 180);
    for (const f of mundo.familias) {
      for (let m = 1; m <= 4; m++) f.cargos.push({ id: `${f.id.slice(0, 30)}${String(m).padStart(6, "0")}`, alumno: f.alumnos[0].id, vence: `2027-0${m}-05`, saldo: 6000 });
    }
    const registros = mundo.familias.reduce((t, f) => t + f.cargos.length + f.alumnos.length + f.contactos.length, 0) + mundo.sesiones.length;
    expect(registros).toBeGreaterThan(1000);
    const inicio = performance.now();
    const plan = planificar(regla({ frecuencia: { intervalo_dias: 3, maximo: 2 } }), mundo, { desde: ahora, hasta: new Date(ahora.getTime() + 120 * dia), ahora });
    expect(performance.now() - inicio).toBeLessThan(2000);
    expect(plan.candidatos.length).toBeGreaterThan(500);
    expect(new Set(plan.candidatos.map((c) => c.clave)).size).toBe(plan.candidatos.length);
    for (const c of plan.candidatos) {
      const f = mundo.familias.find((x) => x.id === c.familia)!;
      expect(c.variables.familia).toBe(f.nombre);
      expect(f.contactos.some((x) => x.id === c.contacto)).toBe(true);
    }
  });

  it("muestra la plantilla con sus variables", () => {
    expect(renderizar("Hola {{1}}, debes {{2}}. {{3}}", ["familia", "saldo"], { familia: "Familia X", saldo: "$1.00" })).toBe("Hola Familia X, debes $1.00. {{3}}");
  });
});

describe("simulación de 30 días", () => {
  it("cuenta destinatarios, duplicados en cola, frecuencia y coste con la tarifa vigente", () => {
    const vence = "2027-01-07";
    const h: Hechos = { sesiones: [], familias: [1, 2, 3].map((n) => familia(n, { cargos: [{ id: idFicticio(3, n), alumno: null, vence, saldo: 6000 }] })) };
    const r = regla({ frecuencia: { intervalo_dias: 2, maximo: 2 } });
    const primero = planificar(r, h, { desde: ahora, hasta: new Date(ahora.getTime() + 30 * dia), ahora }).candidatos[0];
    const resumen = simular30Dias(r, h, ahora, {
      categoria: "utility",
      tarifas: [{ prefijo: "+52", categoria: "utility", micros: 11_300, vigente_desde: "2026-10-01", vigente_hasta: null }],
      clavesEnCola: new Set([primero.clave]),
    });
    expect(resumen).toMatchObject({ mensajes: 5, familias: 3, duplicados: 1, maximoPorFamilia: 2, costoMicros: 5 * 11_300, sinTarifa: 0 });
    const sinTarifa = simular30Dias(r, h, ahora, { categoria: "marketing", tarifas: [], clavesEnCola: new Set() });
    expect(sinTarifa).toMatchObject({ costoMicros: 0, sinTarifa: 6 });
  });
});
