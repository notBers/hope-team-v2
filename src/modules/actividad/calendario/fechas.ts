// El calendario se muestra en hora de México (America/Mexico_City). Los días se
// manejan como texto «AAAA-MM-DD» y la aritmética se hace en UTC.

export const zonaEquipo = "America/Mexico_City";
const formatoDiaValido = /^\d{4}-\d{2}-\d{2}$/;

export function esDia(valor: unknown): valor is string {
  if (typeof valor !== "string" || !formatoDiaValido.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function sumarDias(dia: string, dias: number): string {
  const fecha = new Date(`${dia}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

// Primer día del mes que está `meses` antes o después.
export function sumarMeses(dia: string, meses: number): string {
  const fecha = new Date(`${dia.slice(0, 7)}-01T00:00:00Z`);
  fecha.setUTCMonth(fecha.getUTCMonth() + meses);
  return fecha.toISOString().slice(0, 10);
}

// 1 = lunes … 7 = domingo, como `isodow` en PostgreSQL.
export function diaSemana(valor: string): number {
  const d = new Date(`${valor}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function lunesDe(valor: string): string {
  return sumarDias(valor, 1 - diaSemana(valor));
}

export function diasDeSemana(lunes: string): string[] {
  return Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
}

// Semanas completas (lunes a domingo) que cubren el mes del día dado.
export function semanasDelMes(dia: string): string[][] {
  const inicio = sumarMeses(dia, 0);
  const fin = sumarDias(sumarMeses(dia, 1), -1);
  const semanas: string[][] = [];
  for (let lunes = lunesDe(inicio); lunes <= fin; lunes = sumarDias(lunes, 7)) semanas.push(diasDeSemana(lunes));
  return semanas;
}

export function diaEnMexico(instante: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zonaEquipo, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instante));
}

export function hoyEnMexico(ahora: Date = new Date()): string {
  return diaEnMexico(ahora);
}

const formatoHora = new Intl.DateTimeFormat("es-MX", { timeZone: zonaEquipo, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function horaEnMexico(instante: string): string {
  return formatoHora.format(new Date(instante));
}

export function minutosEntre(inicio: string, fin: string): number {
  return Math.round((new Date(fin).getTime() - new Date(inicio).getTime()) / 60_000);
}

function formatear(valor: string, opciones: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", ...opciones }).format(new Date(`${valor}T00:00:00Z`));
}

const conMayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

export function nombreDia(valor: string): string {
  return conMayuscula(formatear(valor, { weekday: "long", day: "numeric", month: "long" }));
}

export function diaCorto(valor: string): string {
  return formatear(valor, { day: "numeric", month: "short" });
}

export function nombreMes(valor: string): string {
  return conMayuscula(formatear(valor, { month: "long", year: "numeric" }));
}

export function rangoSemana(lunes: string): string {
  const domingo = sumarDias(lunes, 6);
  return `${diaCorto(lunes)} al ${diaCorto(domingo)} de ${domingo.slice(0, 4)}`;
}

// «17:00 – 18:30»; si termina otro día, incluye la fecha final.
export function rangoHoras(inicio: string, fin: string): string {
  const otroDia = diaEnMexico(inicio) !== diaEnMexico(fin);
  return `${horaEnMexico(inicio)} – ${otroDia ? `${diaCorto(diaEnMexico(fin))}, ` : ""}${horaEnMexico(fin)}`;
}

export const nombresDias = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
