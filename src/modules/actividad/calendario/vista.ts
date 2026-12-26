import { construirRuta, valor, type ParametrosUrl } from "../../../shared/listados";
import { esUuid } from "../../academia/admin/validacion";
import { diasDeSemana, esDia, hoyEnMexico, lunesDe, nombreMes, rangoSemana, semanasDelMes, sumarDias, sumarMeses, diaCorto } from "./fechas";
import { esTipo, type Tipo } from "./validacion";

// Vista, fecha y filtros del calendario, leídos de la URL y reescritos en forma canónica.

export type Vista = "mes" | "semana" | "agenda";
export type FiltrosCalendario = { vista: Vista; fecha: string; tipo: Tipo | null; categoria: string | null };

export const textoVista: Record<Vista, string> = { mes: "Mes", semana: "Semana", agenda: "Agenda" };
export const diasAgenda = 35;

export function leerFiltrosCalendario(p: ParametrosUrl, vistas: readonly Vista[], ahora: Date = new Date()): FiltrosCalendario {
  const vista = valor(p, "vista");
  const fecha = valor(p, "fecha");
  const tipo = valor(p, "tipo");
  const categoria = valor(p, "categoria");
  return {
    vista: vistas.find((v) => v === vista) ?? vistas[0],
    fecha: esDia(fecha) ? fecha : hoyEnMexico(ahora),
    tipo: esTipo(tipo) ? tipo : null,
    categoria: esUuid(categoria) ? categoria.toLowerCase() : null,
  };
}

// La vista inicial de cada pantalla y el día de hoy no se escriben en la URL.
export function rutaCalendario(base: string, f: FiltrosCalendario, inicial: Vista, hoy = hoyEnMexico()): string {
  return construirRuta(base, {
    vista: f.vista === inicial ? null : f.vista,
    fecha: f.fecha === hoy ? null : f.fecha,
    tipo: f.tipo,
    categoria: f.categoria,
  });
}

// Primer y último día que hay que pedir a la base (máximo 62).
export function rangoVista(vista: Vista, fecha: string): { desde: string; hasta: string } {
  if (vista === "mes") {
    const semanas = semanasDelMes(fecha);
    return { desde: semanas[0][0], hasta: semanas[semanas.length - 1][6] };
  }
  if (vista === "semana") {
    const dias = diasDeSemana(lunesDe(fecha));
    return { desde: dias[0], hasta: dias[6] };
  }
  return { desde: fecha, hasta: sumarDias(fecha, diasAgenda - 1) };
}

export function moverFecha(vista: Vista, fecha: string, sentido: 1 | -1): string {
  if (vista === "mes") return sumarMeses(fecha, sentido);
  return sumarDias(fecha, sentido * (vista === "semana" ? 7 : diasAgenda));
}

export function tituloVista(vista: Vista, fecha: string): string {
  if (vista === "mes") return nombreMes(fecha);
  if (vista === "semana") return rangoSemana(lunesDe(fecha));
  return `${diaCorto(fecha)} al ${diaCorto(sumarDias(fecha, diasAgenda - 1))}`;
}

// Una actividad sin categorías es para todo el equipo: aparece con cualquier filtro.
export function filtrarSesiones<T extends { tipo: string; categoria_ids: string[] }>(sesiones: T[], f: Pick<FiltrosCalendario, "tipo" | "categoria">): T[] {
  return sesiones.filter(
    (s) => (!f.tipo || s.tipo === f.tipo) && (!f.categoria || s.categoria_ids.length === 0 || s.categoria_ids.includes(f.categoria)),
  );
}

// Días (en México) que toca una actividad; un campamento ocupa varios.
export function sesionesDelDia<T extends { inicio: string; fin: string }>(sesiones: T[], dia: string, diaDe: (instante: string | Date) => string): T[] {
  return sesiones.filter((s) => diaDe(s.inicio) <= dia && diaDe(new Date(new Date(s.fin).getTime() - 1)) >= dia);
}
