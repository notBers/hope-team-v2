import { esUuid, limpiarTexto, type Resultado } from "../academia/admin/validacion";

// Textos, imágenes y validación de los servicios. La base repite cada regla.

export type EstadoSolicitud = "solicitada" | "aprobada" | "rechazada" | "cancelada" | "atendida";

export const textoSolicitud: Record<EstadoSolicitud, string> = {
  solicitada: "En revisión",
  aprobada: "Aprobada",
  rechazada: "No aprobada",
  cancelada: "Cancelada",
  atendida: "Atendida",
};

export const tonoSolicitud: Record<EstadoSolicitud, "ok" | "alerta" | "peligro" | "acero"> = {
  solicitada: "alerta",
  aprobada: "ok",
  rechazada: "peligro",
  cancelada: "acero",
  atendida: "ok",
};

export const bandejas = [
  { valor: "pendientes", texto: "Por resolver", estados: ["solicitada"] },
  { valor: "aprobadas", texto: "Aprobadas", estados: ["aprobada", "atendida"] },
  { valor: "cerradas", texto: "No aprobadas y canceladas", estados: ["rechazada", "cancelada"] },
] as const satisfies readonly { valor: string; texto: string; estados: readonly EstadoSolicitud[] }[];

export type Bandeja = (typeof bandejas)[number]["valor"];

export const leerBandeja = (valor: string | undefined): Bandeja => bandejas.find((b) => b.valor === valor)?.valor ?? "pendientes";

export const esRecurrente = (periodicidad: string) => periodicidad !== "unica";

export const textoPeriodicidad = (periodicidad: string) => (periodicidad === "mensual" ? "al mes" : periodicidad === "semanal" ? "por semana" : "");

// Fotos de marca según el nombre del servicio.
export function imagenServicio(nombre: string): string {
  const n = nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/pension|resguardo|hospedaje/.test(n)) return "/marca/resguardo.jpg";
  if (/campamento|camp/.test(n)) return "/marca/campamento.jpg";
  if (/entrenamiento|clase|personalizad/.test(n)) return "/marca/entrenamiento.jpg";
  if (/transporte|traslado|shuttle|viaje/.test(n)) return "/marca/transporte.jpg";
  if (/barrita|snack|hidrata|suplement/.test(n)) return "/marca/barrita.jpg";
  if (/comida|aliment|desayuno|lunch|nutri/.test(n)) return "/marca/comida.jpg";
  return "/marca/servicio.jpg";
}

export type DatosSolicitud = { familia: string; alumno: string | null; plan: string; cantidad: number; fecha: string | null; nota: string | null; clave: string };

export function leerSolicitud(form: FormData, recurrente: boolean): Resultado<DatosSolicitud> {
  const familia = form.get("familia");
  const plan = form.get("plan");
  const clave = form.get("clave");
  if (!esUuid(familia) || !esUuid(plan) || !esUuid(clave)) return { error: "El formulario caducó. Recarga la página y vuelve a intentarlo." };
  const alumno = String(form.get("alumno") ?? "");
  if (alumno && !esUuid(alumno)) return { error: "Elige a un rider de la lista.", campo: "alumno" };
  if (recurrente && !alumno) return { error: "Elige para quién es el servicio.", campo: "alumno" };
  const cantidadTexto = limpiarTexto(form.get("cantidad")) || "1";
  const cantidad = Number(cantidadTexto);
  if (!/^\d{1,2}$/.test(cantidadTexto) || cantidad < 1 || cantidad > 20) return { error: "Elige entre 1 y 20.", campo: "cantidad" };
  const fecha = limpiarTexto(form.get("fecha"));
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: "Revisa la fecha.", campo: "fecha" };
  const nota = String(form.get("nota") ?? "").trim();
  if (nota.length > 500) return { error: "Usa como máximo 500 caracteres en la nota.", campo: "nota" };
  return { datos: { familia, alumno: alumno || null, plan, cantidad, fecha: fecha || null, nota: nota || null, clave } };
}
