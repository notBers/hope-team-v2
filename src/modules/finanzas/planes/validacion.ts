import { esUuid, limpiarTexto, maximoTexto, type Resultado } from "../../academia/admin/validacion";

// Validación de los formularios de planes, tarifas y beneficios. La base
// repite cada regla; esta capa da mensajes claros antes de llamar a Supabase.

export const tiposPlan = ["mensualidad", "servicio"] as const;
export const periodicidades = ["mensual", "semanal", "unica", "sin_confirmar"] as const;
export const tiposBeneficio = ["beca", "hermanos", "acuerdo", "excepcion"] as const;
export const modalidades = ["porcentaje", "descuento", "precio"] as const;
export const reglasCobro = ["descuento_segundo_hermano", "descuento_tercer_hermano", "acumulacion_beneficios"] as const;

export type TipoPlan = (typeof tiposPlan)[number];
export type Periodicidad = (typeof periodicidades)[number];
export type TipoBeneficio = (typeof tiposBeneficio)[number];
export type Modalidad = (typeof modalidades)[number];
export type ReglaCobro = (typeof reglasCobro)[number];

export const maximoMotivo = 300;
const maximoCentavos = 10_000_000;

function opcion<T extends string>(valores: readonly T[], valor: FormDataEntryValue | null, mensaje: string): Resultado<T> {
  return typeof valor === "string" && (valores as readonly string[]).includes(valor) ? { datos: valor as T } : { error: mensaje };
}

function id(form: FormData, campo: string, mensaje: string): Resultado<string> {
  const valor = form.get(campo);
  return esUuid(valor) ? { datos: valor } : { error: mensaje };
}

// Importe escrito en dólares («60», «60.5», «60,50») convertido a centavos
// enteros, sin pasar por números con decimales.
export function leerCentavos(valor: FormDataEntryValue | null, { permitirCero = false } = {}): Resultado<number> {
  const texto = limpiarTexto(valor).replace(/^USD\s*/i, "").replace(/^\$\s*/, "");
  const partes = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(texto);
  if (!partes) return { error: "Escribe el importe en dólares, con hasta dos decimales. Ejemplo: 65 o 65.50." };
  const centavos = Number(partes[1]) * 100 + Number((partes[2] ?? "").padEnd(2, "0"));
  if (centavos > maximoCentavos) return { error: "El importe no puede superar USD 100.000." };
  if (centavos === 0 && !permitirCero) return { error: "El importe debe ser mayor que cero." };
  return { datos: centavos };
}

// Día en formato AAAA-MM-DD que existe en el calendario.
export function leerDia(valor: FormDataEntryValue | null, etiqueta: string): Resultado<string> {
  const texto = limpiarTexto(valor);
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!partes) return { error: `Indica ${etiqueta}.` };
  const fecha = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
  if (fecha.toISOString().slice(0, 10) !== texto) return { error: `La fecha de ${etiqueta.replace(/^la fecha de /, "")} no existe.` };
  return { datos: texto };
}

function diaOpcional(valor: FormDataEntryValue | null, etiqueta: string): Resultado<string | null> {
  return limpiarTexto(valor) === "" ? { datos: null } : leerDia(valor, etiqueta);
}

function rango(form: FormData): Resultado<{ desde: string; hasta: string | null }> {
  const desde = leerDia(form.get("desde"), "la fecha de inicio");
  if ("error" in desde) return desde;
  const hasta = diaOpcional(form.get("hasta"), "la fecha de fin");
  if ("error" in hasta) return hasta;
  if (hasta.datos !== null && hasta.datos < desde.datos) return { error: "La fecha de fin no puede ser anterior al inicio." };
  return { datos: { desde: desde.datos, hasta: hasta.datos } };
}

export function leerMotivo(form: FormData): Resultado<string> {
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo === "") return { error: "Escribe el motivo." };
  if (motivo.length > maximoMotivo) return { error: `Usa como máximo ${maximoMotivo} caracteres en el motivo.` };
  return { datos: motivo };
}

export type DatosPlan = { id: string | null; nombre: string; tipo: TipoPlan; periodicidad: Periodicidad };

export function leerPlan(form: FormData): Resultado<DatosPlan> {
  const valorId = form.get("id");
  if (valorId !== null && valorId !== "" && !esUuid(valorId)) return { error: "El plan no es válido." };
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "") return { error: "Escribe el nombre del plan." };
  if (nombre.length > maximoTexto) return { error: `Usa como máximo ${maximoTexto} caracteres en el nombre del plan.` };
  const tipo = opcion(tiposPlan, form.get("tipo"), "Elige si es una mensualidad o un servicio adicional.");
  if ("error" in tipo) return tipo;
  const periodicidad = opcion(periodicidades, form.get("periodicidad"), "Elige la periodicidad.");
  if ("error" in periodicidad) return periodicidad;
  return { datos: { id: esUuid(valorId) ? valorId : null, nombre, tipo: tipo.datos, periodicidad: periodicidad.datos } };
}

export type DatosTarifa = { centavos: number; desde: string };

export function leerTarifa(form: FormData, hoy: string): Resultado<DatosTarifa> {
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  const desde = leerDia(form.get("desde"), "la fecha de inicio");
  if ("error" in desde) return desde;
  if (desde.datos < hoy) return { error: "Una tarifa nueva empieza hoy o en una fecha futura." };
  return { datos: { centavos: centavos.datos, desde: desde.datos } };
}

export type DatosAsignacion = { planId: string; desde: string; hasta: string | null };

export function leerAsignacion(form: FormData): Resultado<DatosAsignacion> {
  const plan = id(form, "plan", "Elige un plan.");
  if ("error" in plan) return plan;
  const fechas = rango(form);
  if ("error" in fechas) return fechas;
  return { datos: { planId: plan.datos, ...fechas.datos } };
}

export type DatosBeneficio = {
  planId: string;
  tipo: TipoBeneficio;
  modalidad: Modalidad;
  porcentaje: number | null;
  centavos: number | null;
  motivo: string;
  desde: string;
  hasta: string | null;
};

export function leerBeneficio(form: FormData): Resultado<DatosBeneficio> {
  const tipo = opcion(tiposBeneficio, form.get("tipo"), "Elige el tipo de beneficio.");
  if ("error" in tipo) return tipo;
  const plan = id(form, "plan", "Elige el plan al que se aplica.");
  if ("error" in plan) return plan;
  const modalidad = opcion(modalidades, form.get("modalidad"), "Elige cómo se aplica el beneficio.");
  if ("error" in modalidad) return modalidad;
  let porcentaje: number | null = null;
  let centavos: number | null = null;
  if (modalidad.datos === "porcentaje") {
    const texto = limpiarTexto(form.get("valor")).replace(/\s*%$/, "");
    porcentaje = /^\d{1,3}$/.test(texto) ? Number(texto) : NaN;
    if (!(porcentaje >= 1 && porcentaje <= 100)) return { error: "El porcentaje debe estar entre 1 y 100." };
  } else {
    const leido = leerCentavos(form.get("valor"), { permitirCero: modalidad.datos === "precio" });
    if ("error" in leido) return leido;
    centavos = leido.datos;
  }
  const motivo = leerMotivo(form);
  if ("error" in motivo) return motivo;
  const fechas = rango(form);
  if ("error" in fechas) return fechas;
  return {
    datos: { planId: plan.datos, tipo: tipo.datos, modalidad: modalidad.datos, porcentaje, centavos, motivo: motivo.datos, ...fechas.datos },
  };
}

export function leerFinal(form: FormData): Resultado<string> {
  return leerDia(form.get("hasta"), "la fecha de fin");
}

export type DatosRegla = { porcentaje: number | null; opcion: "no_acumula" | "acumula" | null };

// Vacío significa «sin definir»: la regla vuelve a quedar pendiente.
export function leerRegla(clave: ReglaCobro, form: FormData): Resultado<DatosRegla> {
  const valor = limpiarTexto(form.get("valor"));
  if (clave === "acumulacion_beneficios") {
    if (valor === "") return { datos: { porcentaje: null, opcion: null } };
    const elegido = opcion(["no_acumula", "acumula"] as const, valor, "Elige si los beneficios se acumulan.");
    if ("error" in elegido) return elegido;
    return { datos: { porcentaje: null, opcion: elegido.datos } };
  }
  if (valor === "") return { datos: { porcentaje: null, opcion: null } };
  const texto = valor.replace(/\s*%$/, "");
  const porcentaje = /^\d{1,3}$/.test(texto) ? Number(texto) : NaN;
  if (!(porcentaje >= 0 && porcentaje <= 100)) return { error: "El porcentaje debe estar entre 0 y 100." };
  return { datos: { porcentaje, opcion: null } };
}
