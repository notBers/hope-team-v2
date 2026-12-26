import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";
import { diaSemana, esDia } from "./fechas";

// Validación de los formularios del calendario en el servidor. La base repite
// las reglas; esta capa da mensajes claros antes de llamar a Supabase.

export const maximoTitulo = 120;
export const maximoMotivo = 200;
const hora = /^([01]\d|2[0-3]):[0-5]\d$/;

export type Tipo = "entrenamiento" | "partido";
export type Alcance = "una" | "futuras";

export type Horario = {
  fecha: string;
  hora: string;
  duracion: number;
  canchaId: string;
  entrenadorId: string;
  titulo: string | null;
};

export type Programacion = Horario & {
  id: string;
  tipo: Tipo;
  grupoId: string;
  hasta: string | null;
  dias: number[] | null;
};

export type Modificacion = Horario & { version: number; alcance: Alcance; motivo: string | null };
export type Cancelacion = { version: number; alcance: Alcance; motivo: string };

function textoOpcional(form: FormData, campo: string, etiqueta: string, maximo: number): Resultado<string | null> {
  const valor = limpiarTexto(form.get(campo));
  if (valor === "") return { datos: null };
  if (valor.length > maximo) return { error: `Usa como máximo ${maximo} caracteres en ${etiqueta}.` };
  return { datos: valor };
}

function leerHorario(form: FormData, tipo: Tipo): Resultado<Horario> {
  const fecha = form.get("fecha");
  if (!esDia(fecha)) return { error: "Indica la fecha." };
  const valorHora = String(form.get("hora") ?? "");
  if (!hora.test(valorHora)) return { error: "Indica la hora de inicio." };
  const duracion = Number(limpiarTexto(form.get("duracion")));
  if (!Number.isInteger(duracion) || duracion < 15 || duracion > 480) return { error: "La duración debe estar entre 15 y 480 minutos." };
  const cancha = form.get("cancha");
  if (!esUuid(cancha)) return { error: "Elige una cancha." };
  const entrenador = form.get("entrenador");
  if (!esUuid(entrenador)) return { error: "Elige un responsable." };
  const titulo = textoOpcional(form, "titulo", "el título", maximoTitulo);
  if ("error" in titulo) return titulo;
  if (tipo === "partido" && titulo.datos === null) return { error: "Escribe el rival o el nombre del partido." };
  return { datos: { fecha, hora: valorHora, duracion, canchaId: cancha, entrenadorId: entrenador, titulo: titulo.datos } };
}

function leerTipo(valor: FormDataEntryValue | null): Tipo | null {
  return valor === "entrenamiento" || valor === "partido" ? valor : null;
}

export function leerProgramacion(form: FormData): Resultado<Programacion> {
  const id = form.get("id");
  if (!esUuid(id)) return { error: "Recarga la página y vuelve a intentarlo." };
  const tipo = leerTipo(form.get("tipo"));
  if (!tipo) return { error: "Elige entrenamiento o partido." };
  const grupo = form.get("grupo");
  if (!esUuid(grupo)) return { error: "Elige un grupo." };
  const horario = leerHorario(form, tipo);
  if ("error" in horario) return horario;

  const hastaTexto = form.get("hasta");
  if (hastaTexto === null || hastaTexto === "") {
    return { datos: { ...horario.datos, id, tipo, grupoId: grupo, hasta: null, dias: null } };
  }
  if (!esDia(hastaTexto)) return { error: "Indica una fecha final válida para repetir." };
  if (hastaTexto < horario.datos.fecha) return { error: "La fecha final de la serie no puede ser anterior a la primera." };
  const dias = form
    .getAll("dias")
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  // Sin días marcados, la serie se repite el mismo día de la semana que la primera fecha.
  const elegidos = dias.length > 0 ? [...new Set(dias)].sort() : [diaSemana(horario.datos.fecha)];
  return { datos: { ...horario.datos, id, tipo, grupoId: grupo, hasta: hastaTexto, dias: elegidos } };
}

function leerVersion(form: FormData): Resultado<number> {
  const version = Number(form.get("version"));
  return Number.isInteger(version) && version > 0 ? { datos: version } : { error: "Recarga la página y vuelve a intentarlo." };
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
  if (motivo.datos === null) return { error: "Escribe el motivo de la cancelación." };
  return { datos: { version: version.datos, alcance: leerAlcance(form), motivo: motivo.datos } };
}
