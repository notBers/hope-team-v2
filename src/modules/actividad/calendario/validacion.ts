import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";
import { diaSemana, esDia } from "./fechas";

// Validación de los formularios del calendario en el servidor. La base repite
// las reglas; esta capa da mensajes claros antes de llamar a Supabase.

export const maximoTitulo = 120;
export const maximoMotivo = 200;
export const maximoPunto = 200;
export const maximoDescripcion = 1000;
const duracionMinima = 15;
const duracionMaxima = 20160; // 14 días en minutos.
const hora = /^([01]\d|2[0-3]):[0-5]\d$/;

export const tipos = ["entrenamiento", "rodada", "carrera", "competencia", "campamento", "evento"] as const;
export type Tipo = (typeof tipos)[number];
export const textoTipo: Record<Tipo, string> = {
  entrenamiento: "Entrenamiento",
  rodada: "Rodada",
  carrera: "Carrera",
  competencia: "Competencia",
  campamento: "Campamento",
  evento: "Evento",
};
export type Alcance = "una" | "futuras";

export const unidadesDuracion = { minutos: 1, horas: 60, dias: 1440 } as const;
export type Unidad = keyof typeof unidadesDuracion;

// La duración se muestra en la unidad más grande que la expresa sin fracciones.
export function partirDuracion(minutos: number): { cantidad: number; unidad: Unidad } {
  if (minutos % 1440 === 0) return { cantidad: minutos / 1440, unidad: "dias" };
  if (minutos % 60 === 0 && minutos >= 180) return { cantidad: minutos / 60, unidad: "horas" };
  return { cantidad: minutos, unidad: "minutos" };
}

export function esTipo(valor: unknown): valor is Tipo {
  return typeof valor === "string" && (tipos as readonly string[]).includes(valor);
}

export type Horario = {
  fecha: string;
  hora: string;
  duracion: number;
  categorias: string[];
  ubicacionId: string | null;
  entrenadorId: string | null;
  titulo: string | null;
  punto: string | null;
  descripcion: string | null;
};

export type Programacion = Horario & { id: string; tipo: Tipo; hasta: string | null; dias: number[] | null };
export type Modificacion = Horario & { version: number; alcance: Alcance; motivo: string | null };
export type Cancelacion = { version: number; alcance: Alcance; motivo: string };

const recarga = "Recarga la página y vuelve a intentarlo.";

function textoOpcional(form: FormData, campo: string, etiqueta: string, maximo: number): Resultado<string | null> {
  const valor = limpiarTexto(form.get(campo));
  if (valor === "") return { datos: null };
  if (valor.length > maximo) return { campo, error: `Usa como máximo ${maximo} caracteres en ${etiqueta}.` };
  return { datos: valor };
}

function idOpcional(form: FormData, campo: string, mensaje: string): Resultado<string | null> {
  const valor = form.get(campo);
  if (valor === null || valor === "") return { datos: null };
  return esUuid(valor) ? { datos: valor } : { campo, error: mensaje };
}

function leerHorario(form: FormData, tipo: Tipo): Resultado<Horario> {
  const fecha = form.get("fecha");
  if (!esDia(fecha)) return { campo: "fecha", error: "Indica la fecha." };
  const valorHora = String(form.get("hora") ?? "");
  if (!hora.test(valorHora)) return { campo: "hora", error: "Indica la hora de inicio." };
  const unidad = String(form.get("unidad") ?? "minutos");
  const duracion = Number(limpiarTexto(form.get("duracion"))) * (unidadesDuracion[unidad as Unidad] ?? Number.NaN);
  if (!Number.isInteger(duracion) || duracion < duracionMinima || duracion > duracionMaxima) {
    return { campo: "duracion", error: "La duración debe estar entre 15 minutos y 14 días." };
  }
  const categorias = [...new Set(form.getAll("categorias").map(String))];
  if (!categorias.every(esUuid)) return { error: recarga };
  const ubicacion = idOpcional(form, "ubicacion", "Elige una ubicación de la lista.");
  if ("error" in ubicacion) return ubicacion;
  const entrenador = idOpcional(form, "entrenador", "Elige un entrenador de la lista.");
  if ("error" in entrenador) return entrenador;
  const titulo = textoOpcional(form, "titulo", "el nombre", maximoTitulo);
  if ("error" in titulo) return titulo;
  if (tipo !== "entrenamiento" && titulo.datos === null) return { campo: "titulo", error: "Escribe el nombre de la actividad." };
  const punto = textoOpcional(form, "punto", "el punto de encuentro", maximoPunto);
  if ("error" in punto) return punto;
  const descripcion = textoOpcional(form, "descripcion", "la descripción", maximoDescripcion);
  if ("error" in descripcion) return descripcion;
  return {
    datos: {
      fecha,
      hora: valorHora,
      duracion,
      categorias,
      ubicacionId: ubicacion.datos,
      entrenadorId: entrenador.datos,
      titulo: titulo.datos,
      punto: punto.datos,
      descripcion: descripcion.datos,
    },
  };
}

export function leerProgramacion(form: FormData): Resultado<Programacion> {
  const id = form.get("id");
  if (!esUuid(id)) return { error: recarga };
  const tipo = form.get("tipo");
  if (!esTipo(tipo)) return { campo: "tipo", error: "Elige el tipo de actividad." };
  const horario = leerHorario(form, tipo);
  if ("error" in horario) return horario;

  const hasta = form.get("hasta");
  if (hasta === null || hasta === "") return { datos: { ...horario.datos, id, tipo, hasta: null, dias: null } };
  if (!esDia(hasta)) return { campo: "hasta", error: "Indica una fecha final válida para repetir." };
  if (hasta < horario.datos.fecha) return { campo: "hasta", error: "La fecha final no puede ser anterior a la primera." };
  const dias = form
    .getAll("dias")
    .map(Number)
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  // Sin días marcados, se repite el mismo día de la semana que la primera fecha.
  const elegidos = dias.length > 0 ? [...new Set(dias)].sort() : [diaSemana(horario.datos.fecha)];
  return { datos: { ...horario.datos, id, tipo, hasta, dias: elegidos } };
}

function leerVersion(form: FormData): Resultado<number> {
  const version = Number(form.get("version"));
  return Number.isInteger(version) && version > 0 ? { datos: version } : { error: recarga };
}

function leerAlcance(form: FormData): Alcance {
  return form.get("alcance") === "futuras" ? "futuras" : "una";
}

export function leerModificacion(form: FormData, tipo: Tipo): Resultado<Modificacion> {
  const version = leerVersion(form);
  if ("error" in version) return version;
  const horario = leerHorario(form, tipo);
  if ("error" in horario) return horario;
  const motivo = textoOpcional(form, "motivo", "el motivo", maximoMotivo);
  if ("error" in motivo) return motivo;
  return { datos: { ...horario.datos, version: version.datos, alcance: leerAlcance(form), motivo: motivo.datos } };
}

export function leerCancelacion(form: FormData): Resultado<Cancelacion> {
  const version = leerVersion(form);
  if ("error" in version) return version;
  const motivo = textoOpcional(form, "motivo", "el motivo", maximoMotivo);
  if ("error" in motivo) return motivo;
  if (motivo.datos === null) return { campo: "motivo", error: "Escribe el motivo de la cancelación." };
  return { datos: { version: version.datos, alcance: leerAlcance(form), motivo: motivo.datos } };
}
