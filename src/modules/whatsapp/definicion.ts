// Validación de la definición de una regla en el servidor. Solo admite campos,
// operadores y valores tipados del catálogo: ninguna expresión libre ni SQL.
// La base repite la misma validación (`privado.wa_validar_definicion`).

import {
  disparadoresPorProposito,
  tiposEvento,
  type Calendario,
  type Condicion,
  type Definicion,
  type Disparador,
  type Grupo,
  type Proposito,
} from "./tipos";

export type Resultado<T> = { datos: T } | { error: string };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
const nombrePlantilla = /^[a-z0-9_]{1,250}$/;

class Invalida extends Error {}

function exigir(condicion: unknown, mensaje: string): asserts condicion {
  if (!condicion) throw new Invalida(mensaje);
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function esFecha(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function entero(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

const disparadoresDeAgenda = ["antes_evento", "despues_evento", "evento_cambiado", "evento_cancelado"];

function leerCondicion(v: Record<string, unknown>, disparador: string): Condicion {
  const { campo, op, valor } = v;
  if (campo === "familia" || campo === "categoria") {
    exigir(op === "en" || op === "no_en", `Elige «es» o «no es» en la condición de ${campo}.`);
    exigir(
      Array.isArray(valor) && valor.length >= 1 && valor.length <= 200 && valor.every((x) => typeof x === "string" && uuid.test(x)),
      `Elige al menos un valor en la condición de ${campo}.`,
    );
    return { tipo: "condicion", campo, op, valor: [...new Set(valor as string[])] };
  }
  if (campo === "deuda") {
    exigir(op === "mayor_o_igual" || op === "menor", "Elige el operador de la deuda.");
    exigir(entero(valor, 0, 100_000_000), "La deuda se indica en centavos enteros.");
    return { tipo: "condicion", campo, op, valor };
  }
  if (campo === "mora_dias") {
    exigir(op === "mayor_o_igual", "La mora se compara como «al menos».");
    exigir(entero(valor, 0, 365), "La mora va de 0 a 365 días.");
    return { tipo: "condicion", campo, op, valor };
  }
  if (campo === "tipo_evento") {
    exigir(op === "es" && (tiposEvento as readonly unknown[]).includes(valor), "Elige el tipo de actividad.");
    exigir(disparadoresDeAgenda.includes(disparador), "El tipo de evento solo se usa con disparadores de agenda.");
    return { tipo: "condicion", campo, op, valor: valor as (typeof tiposEvento)[number] };
  }
  throw new Invalida("La audiencia tiene una condición desconocida.");
}

function leerGrupo(v: unknown, nivel: number, disparador: string): Grupo {
  exigir(esObjeto(v) && v.tipo === "grupo" && (v.union === "y" || v.union === "o") && Array.isArray(v.elementos), "La audiencia tiene un grupo mal formado.");
  exigir(nivel <= 3, "Usa como máximo tres niveles de grupos.");
  const elementos = v.elementos as unknown[];
  exigir(elementos.length <= 12, "Un grupo admite como máximo 12 condiciones.");
  return {
    tipo: "grupo",
    union: v.union,
    elementos: elementos.map((e) => {
      exigir(esObjeto(e), "La audiencia tiene una condición mal formada.");
      if (e.tipo === "grupo") return leerGrupo(e, nivel + 1, disparador);
      exigir(e.tipo === "condicion", "La audiencia tiene una condición mal formada.");
      return leerCondicion(e, disparador);
    }),
  };
}

function leerDisparador(v: unknown, proposito: Proposito): Disparador {
  exigir(esObjeto(v) && typeof v.tipo === "string", "Elige cuándo se envía.");
  const tipo = v.tipo;
  exigir((disparadoresPorProposito[proposito] as string[]).includes(tipo), "Ese disparador no corresponde al propósito elegido.");
  switch (tipo) {
    case "fecha":
      exigir(esFecha(v.fecha) && typeof v.hora === "string" && hora.test(v.hora), "Indica la fecha y la hora del envío.");
      return { tipo, fecha: v.fecha, hora: v.hora };
    case "recurrencia":
      exigir(
        esFecha(v.desde) && typeof v.hora === "string" && hora.test(v.hora) && entero(v.cada, 1, 12) && (v.unidad === "dias" || v.unidad === "semanas" || v.unidad === "meses"),
        "La recurrencia necesita inicio, hora y un intervalo de 1 a 12.",
      );
      return { tipo, desde: v.desde, hora: v.hora, cada: v.cada, unidad: v.unidad };
    case "vencimiento":
      exigir((v.momento === "antes" || v.momento === "despues") && entero(v.dias, 0, 60), "Indica cuántos días antes o después del vencimiento (0 a 60).");
      return { tipo, momento: v.momento, dias: v.dias };
    case "antes_evento":
    case "despues_evento":
      exigir(
        (v.unidad === "horas" && entero(v.cantidad, 1, 72)) || (v.unidad === "dias" && entero(v.cantidad, 1, 30)),
        "Indica la anticipación: de 1 a 72 horas o de 1 a 30 días.",
      );
      return { tipo, cantidad: v.cantidad as number, unidad: v.unidad as "horas" | "dias" };
    default:
      return { tipo } as Disparador;
  }
}

function leerCalendario(v: unknown): Calendario {
  exigir(esObjeto(v), "Completa el horario permitido.");
  exigir(typeof v.hora_desde === "string" && typeof v.hora_hasta === "string" && hora.test(v.hora_desde) && hora.test(v.hora_hasta) && v.hora_desde < v.hora_hasta,
    "El horario permitido necesita una hora de inicio anterior a la de fin.");
  exigir(Array.isArray(v.dias) && v.dias.length >= 1 && v.dias.every((d) => entero(d, 1, 7)), "Elige al menos un día de la semana.");
  const desde = v.desde ?? null;
  const hasta = v.hasta ?? null;
  exigir((desde === null || esFecha(desde)) && (hasta === null || esFecha(hasta)) && (desde === null || hasta === null || desde <= hasta),
    "Revisa las fechas de inicio y fin de la regla.");
  const silencios = v.silencios ?? [];
  exigir(Array.isArray(silencios) && silencios.length <= 12, "Usa como máximo 12 períodos de silencio.");
  for (const s of silencios) {
    exigir(esObjeto(s) && esFecha(s.desde) && esFecha(s.hasta) && s.desde <= s.hasta, "Cada silencio necesita fechas de inicio y fin.");
  }
  return {
    desde: desde as string | null,
    hasta: hasta as string | null,
    dias: [...new Set(v.dias as number[])].sort(),
    hora_desde: v.hora_desde,
    hora_hasta: v.hora_hasta,
    silencios: (silencios as { desde: string; hasta: string }[]).map((s) => ({ desde: s.desde, hasta: s.hasta })),
  };
}

export function validarDefinicion(proposito: unknown, entrada: unknown): Resultado<{ proposito: Proposito; definicion: Definicion }> {
  try {
    exigir(proposito === "cobros" || proposito === "pagos" || proposito === "agenda" || proposito === "tienda", "Elige el propósito de la regla.");
    exigir(esObjeto(entrada), "La regla está incompleta.");
    const disparador = leerDisparador(entrada.disparador, proposito);
    const calendario = leerCalendario(entrada.calendario);
    const f = entrada.frecuencia;
    exigir(esObjeto(f) && entero(f.intervalo_dias, 1, 60) && entero(f.maximo, 1, 5),
      "La frecuencia necesita un intervalo de 1 a 60 días y un máximo de 1 a 5 envíos.");
    exigir(f.maximo === 1 || disparador.tipo === "vencimiento" || disparador.tipo === "fecha", "Solo los recordatorios por fecha o vencimiento se repiten.");
    exigir(typeof entrada.plantilla === "string" && nombrePlantilla.test(entrada.plantilla), "Elige una plantilla.");
    const audiencia = leerGrupo(entrada.audiencia, 1, disparador.tipo);
    const exclusiones = entrada.exclusiones === null || entrada.exclusiones === undefined ? null : leerGrupo(entrada.exclusiones, 1, disparador.tipo);
    return {
      datos: {
        proposito,
        definicion: {
          disparador,
          audiencia,
          exclusiones: exclusiones && exclusiones.elementos.length > 0 ? exclusiones : null,
          plantilla: entrada.plantilla,
          calendario,
          frecuencia: { intervalo_dias: f.intervalo_dias, maximo: f.maximo },
        },
      },
    };
  } catch (e) {
    if (e instanceof Invalida) return { error: e.message };
    throw e;
  }
}

// Definición inicial del editor para un propósito.
export function definicionInicial(proposito: Proposito, plantilla: string): Definicion {
  const disparador: Disparador =
    proposito === "cobros"
      ? { tipo: "vencimiento", momento: "antes", dias: 3 }
      : proposito === "agenda"
        ? { tipo: "antes_evento", cantidad: 1, unidad: "dias" }
        : proposito === "pagos"
          ? { tipo: "pago_validado" }
          : { tipo: "pedido_listo" };
  return {
    disparador,
    audiencia: { tipo: "grupo", union: "y", elementos: [] },
    exclusiones: null,
    plantilla,
    calendario: { desde: null, hasta: null, dias: [1, 2, 3, 4, 5, 6], hora_desde: "08:00", hora_hasta: "19:00", silencios: [] },
    frecuencia: { intervalo_dias: 3, maximo: 1 },
  };
}

// Descripción breve de una regla para listados y la vista previa.
export function describirDisparador(d: Disparador): string {
  switch (d.tipo) {
    case "fecha":
      return `El ${d.fecha} a las ${d.hora}`;
    case "recurrencia":
      return `Cada ${d.cada} ${d.unidad === "dias" ? (d.cada === 1 ? "día" : "días") : d.unidad === "semanas" ? (d.cada === 1 ? "semana" : "semanas") : d.cada === 1 ? "mes" : "meses"} desde el ${d.desde}, a las ${d.hora}`;
    case "vencimiento":
      return d.dias === 0 ? "El día del vencimiento" : `${d.dias} ${d.dias === 1 ? "día" : "días"} ${d.momento === "antes" ? "antes" : "después"} del vencimiento`;
    case "antes_evento":
    case "despues_evento":
      return `${d.cantidad} ${d.unidad === "horas" ? (d.cantidad === 1 ? "hora" : "horas") : d.cantidad === 1 ? "día" : "días"} ${d.tipo === "antes_evento" ? "antes" : "después"} de la actividad`;
    case "evento_cambiado":
      return "Cuando cambia el horario de una actividad";
    case "evento_cancelado":
      return "Cuando se cancela una actividad";
    case "pago_validado":
      return "Al validarse un pago";
    case "pago_rechazado":
      return "Al observarse un comprobante";
    case "pedido_listo":
      return "Cuando hay un pedido confirmado por entregar";
  }
}
