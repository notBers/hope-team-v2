import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";
import { leerDia, maximoMotivo } from "../planes/validacion";

// Validación de los formularios de emisión periódica. La base repite cada
// regla con el mismo texto; aquí se dan los mensajes antes de llamar a Supabase.

export const reglasParciales = ["revision", "prorrateo"] as const;
export type ReglaParciales = (typeof reglasParciales)[number];

export type Configuracion = {
  vigenteDesde: string;
  activa: boolean;
  inicio: string;
  anticipacion: number;
  vencimiento: number;
  parciales: ReglaParciales;
};

function entero(valor: FormDataEntryValue | null, minimo: number, maximo: number, mensaje: string): Resultado<number> {
  const texto = limpiarTexto(valor);
  if (!/^\d{1,3}$/.test(texto)) return { error: mensaje };
  const n = Number(texto);
  return n >= minimo && n <= maximo ? { datos: n } : { error: mensaje };
}

function diaSemana(dia: string): number {
  return new Date(`${dia}T12:00:00Z`).getUTCDay();
}

export function leerConfiguracion(form: FormData, periodicidad: string, hoy: string): Resultado<Configuracion> {
  if (periodicidad !== "mensual" && periodicidad !== "semanal")
    return { error: "La emisión automática solo está disponible para planes mensuales o semanales." };
  const vigente = leerDia(form.get("vigente_desde"), "desde cuándo rige");
  if ("error" in vigente) return vigente;
  if (vigente.datos < hoy) return { error: "La configuración rige desde hoy o una fecha posterior." };
  const activa = form.get("activa");
  if (activa !== "si" && activa !== "no") return { error: "Indica si la emisión automática está activa." };
  const inicio = leerDia(form.get("inicio"), "el primer período que se emite");
  if ("error" in inicio) return inicio;
  if (periodicidad === "mensual" && !inicio.datos.endsWith("-01")) return { error: "El primer período de un plan mensual empieza el día 1." };
  if (periodicidad === "semanal" && diaSemana(inicio.datos) !== 1) return { error: "El primer período de un plan semanal empieza un lunes." };
  const anticipacion =
    periodicidad === "semanal"
      ? entero(form.get("anticipacion"), 0, 6, "En un plan semanal la anticipación va de 0 a 6 días.")
      : entero(form.get("anticipacion"), 0, 31, "La anticipación va de 0 a 31 días.");
  if ("error" in anticipacion) return anticipacion;
  const vencimiento = entero(form.get("vencimiento"), 0, 60, "El vencimiento va de 0 a 60 días desde el inicio del período.");
  if ("error" in vencimiento) return vencimiento;
  const parciales = form.get("parciales");
  if (typeof parciales !== "string" || !(reglasParciales as readonly string[]).includes(parciales))
    return { error: "Elige qué hacer con los períodos parciales." };
  return {
    datos: {
      vigenteDesde: vigente.datos,
      activa: activa === "si",
      inicio: inicio.datos,
      anticipacion: anticipacion.datos,
      vencimiento: vencimiento.datos,
      parciales: parciales as ReglaParciales,
    },
  };
}

export type PedidoLote = { fecha: string; plan: string | null; periodo: string | null; clave: string };


// Lote manual (solo fecha) o recuperación de un período (plan e inicio).
export function leerLote(form: FormData, hoy: string): Resultado<PedidoLote> {
  const clave = form.get("clave");
  if (!esUuid(clave)) return { error: "Vuelve a cargar la página e inténtalo de nuevo." };
  const fecha = leerDia(form.get("fecha"), "la fecha de la emisión");
  if ("error" in fecha) return fecha;
  if (fecha.datos > hoy) return { error: "La fecha de la emisión es hoy o anterior." };
  const planTexto = limpiarTexto(form.get("plan"));
  const periodoTexto = limpiarTexto(form.get("periodo"));
  if ((planTexto === "") !== (periodoTexto === "")) return { error: "Para recuperar un período indica el plan y el inicio del período." };
  if (planTexto === "") return { datos: { fecha: fecha.datos, plan: null, periodo: null, clave } };
  if (!esUuid(planTexto)) return { error: "Elige un plan." };
  const periodo = leerDia(periodoTexto, "el inicio del período");
  if ("error" in periodo) return periodo;
  return { datos: { fecha: fecha.datos, plan: planTexto, periodo: periodo.datos, clave } };
}

export function leerReintento(form: FormData): Resultado<string> {
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo === "") return { error: "Escribe el motivo del reintento." };
  if (motivo.length > maximoMotivo) return { error: `Usa como máximo ${maximoMotivo} caracteres en el motivo.` };
  return { datos: motivo };
}

export function leerTamanoLote(form: FormData): Resultado<number> {
  return entero(form.get("lote_maximo"), 1, 200, "El tamaño del lote va de 1 a 200.");
}
