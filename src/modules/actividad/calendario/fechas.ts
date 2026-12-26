import { hoyEnQuito, sumarDias } from "../../finanzas/planes/vigencia";

// El calendario se muestra por semanas de lunes a domingo en hora de México
// (America/Mexico_City, UTC−5 todo el año).

export const zonaClub = "America/Mexico_City";
const dia = /^\d{4}-\d{2}-\d{2}$/;

export function esDia(valor: unknown): valor is string {
  if (typeof valor !== "string" || !dia.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

// 1 = lunes … 7 = domingo, como `isodow` en PostgreSQL.
export function diaSemana(valor: string): number {
  const d = new Date(`${valor}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function lunesDe(valor: string): string {
  return sumarDias(valor, 1 - diaSemana(valor));
}

// Semana pedida en la URL, o la actual si falta o no es una fecha.
export function semanaPedida(valor: unknown, ahora: Date = new Date()): string {
  return lunesDe(esDia(valor) ? valor : hoyEnQuito(ahora));
}

export function diasDeSemana(lunes: string): string[] {
  return Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
}

export function diaEnQuito(instante: string): string {
  return hoyEnQuito(new Date(instante));
}

const formatoHora = new Intl.DateTimeFormat("es-MX", { timeZone: zonaClub, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function horaEnQuito(instante: string): string {
  return formatoHora.format(new Date(instante));
}

export function minutosEntre(inicio: string, fin: string): number {
  return Math.round((new Date(fin).getTime() - new Date(inicio).getTime()) / 60_000);
}

const formatoDiaLargo = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const formatoDiaCorto = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", day: "numeric", month: "short" });

export function nombreDia(valor: string): string {
  const texto = formatoDiaLargo.format(new Date(`${valor}T00:00:00Z`));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function rangoSemana(lunes: string): string {
  const domingo = sumarDias(lunes, 6);
  const anio = domingo.slice(0, 4);
  return `${formatoDiaCorto.format(new Date(`${lunes}T00:00:00Z`))} al ${formatoDiaCorto.format(new Date(`${domingo}T00:00:00Z`))} de ${anio}`;
}

export const nombresDias = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
