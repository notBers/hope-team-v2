import { clavesMedicas, clavesPersonales, type ClaveDato, type DatosPersonales } from "../datos-personales";
import type { EstadoAlumno } from "../alumnos";

// Validación de formularios administrativos en el servidor. La base repite
// las mismas reglas: esta capa da mensajes claros antes de llamar a Supabase.

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dia = /^\d{4}-\d{2}-\d{2}$/;
export const maximoTexto = 80;
export const maximoMotivoEstado = 300;

export type Resultado<T> = { datos: T } | { error: string; campo?: string };

export function esUuid(valor: unknown): valor is string {
  return typeof valor === "string" && uuid.test(valor);
}

export function limpiarTexto(valor: FormDataEntryValue | null): string {
  return String(valor ?? "").trim().replace(/\s+/g, " ");
}

function texto(form: FormData, campo: string, etiqueta: string, maximo = maximoTexto): Resultado<string> {
  const valor = limpiarTexto(form.get(campo));
  if (valor === "") return { campo, error: `Escribe ${etiqueta}.` };
  if (valor.length > maximo) return { campo, error: `Usa como máximo ${maximo} caracteres en ${etiqueta}.` };
  return { datos: valor };
}

function id(form: FormData, campo: string, mensaje: string): Resultado<string> {
  const valor = form.get(campo);
  return esUuid(valor) ? { datos: valor } : { campo, error: mensaje };
}

// Vacío significa «sin elegir»; cualquier otro valor debe ser un identificador.
function idOpcional(form: FormData, campo: string, mensaje: string): Resultado<string | null> {
  const valor = form.get(campo);
  if (valor === null || valor === "") return { datos: null };
  return esUuid(valor) ? { datos: valor } : { campo, error: mensaje };
}

function primero<T extends Record<string, unknown>>(campos: { [K in keyof T]: Resultado<T[K]> }): Resultado<T> {
  const datos = {} as T;
  for (const clave of Object.keys(campos) as (keyof T)[]) {
    const resultado = campos[clave];
    if ("error" in resultado) return resultado;
    datos[clave] = resultado.datos;
  }
  return { datos };
}

export type DatosAlumno = { nombres: string; apellidos: string; categoriaId: string };

export function leerNombreFamilia(form: FormData): Resultado<string> {
  return texto(form, "nombre", "el nombre de la cuenta");
}

export type ContactoCuenta = { correo: string; telefono: string; externa: boolean };

export function leerContactoCuenta(form: FormData): Resultado<ContactoCuenta> {
  const correo = limpiarTexto(form.get("correo")).toLowerCase();
  const telefono = limpiarTexto(form.get("telefono"));
  if (correo && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 254)) return { campo: "correo", error: "Escribe una dirección de correo completa." };
  if (telefono && !/^\+?[\d\s()-]{7,30}$/.test(telefono)) return { campo: "telefono", error: "Escribe el teléfono solo con números." };
  return { datos: { correo, telefono, externa: form.get("externa") === "si" } };
}

export function leerDatosAlumno(form: FormData): Resultado<DatosAlumno> {
  return primero<DatosAlumno>({
    nombres: texto(form, "nombres", "los nombres"),
    apellidos: texto(form, "apellidos", "los apellidos"),
    categoriaId: id(form, "categoria", "Elige una categoría."),
  });
}

const limites: Record<ClaveDato, [number, string]> = {
  apodo: [60, "el apodo"],
  fecha_nacimiento: [10, "la fecha de nacimiento"],
  fecha_ingreso: [10, "la fecha de ingreso"],
  padre: [120, "el nombre del padre"],
  madre: [120, "el nombre de la madre"],
  telefono: [20, "el teléfono"],
  emergencia_nombre: [120, "el nombre del contacto"],
  emergencia_telefono: [60, "el teléfono de emergencia"],
  emergencia_parentesco: [40, "el parentesco"],
  tipo_sangre: [5, "el tipo de sangre"],
  alergias: [500, "las alergias"],
  condiciones: [500, "las condiciones"],
  medicamentos: [500, "los medicamentos"],
  seguro: [200, "el seguro"],
  poliza: [80, "la póliza"],
  hospital: [160, "el hospital"],
};

export type GrupoDatos = "personales" | "medicos" | "todos";

// Devuelve solo las claves del grupo pedido, listas para combinar con lo guardado.
export function leerDatosPersonales(form: FormData, grupo: GrupoDatos, hoy: string): Resultado<Partial<DatosPersonales>> {
  const claves: readonly ClaveDato[] =
    grupo === "personales" ? clavesPersonales : grupo === "medicos" ? clavesMedicas : [...clavesPersonales, ...clavesMedicas];
  const datos: Partial<DatosPersonales> = {};
  for (const clave of claves) {
    const valor = limpiarTexto(form.get(clave));
    const [maximo, etiqueta] = limites[clave];
    if (valor.length > maximo) return { campo: clave, error: `Usa como máximo ${maximo} caracteres en ${etiqueta}.` };
    datos[clave] = valor;
  }
  const nacimiento = datos.fecha_nacimiento;
  if (nacimiento) {
    const anios = (limite: number) => `${Number(hoy.slice(0, 4)) - limite}${hoy.slice(4)}`;
    if (!dia.test(nacimiento) || Number.isNaN(Date.parse(nacimiento)) || nacimiento > anios(2) || nacimiento < anios(100)) {
      return { campo: "fecha_nacimiento", error: "Revisa la fecha de nacimiento." };
    }
  }
  const ingreso = datos.fecha_ingreso;
  if (ingreso && (!dia.test(ingreso) || Number.isNaN(Date.parse(ingreso)) || (nacimiento && ingreso <= nacimiento))) {
    return { campo: "fecha_ingreso", error: "Revisa la fecha de ingreso." };
  }
  for (const clave of ["telefono", "emergencia_telefono"] as const) {
    // El de emergencia admite varios números separados con «/».
    const numeros = clave === "telefono" ? [datos[clave]] : datos[clave]?.split("/").map((n) => n.trim());
    if (datos[clave] && !numeros!.every((n) => /^\+?[\d\s()-]{7,20}$/.test(n!))) return { campo: clave, error: "Escribe el teléfono solo con números." };
  }
  return { datos };
}

export type CuentaAlta =
  | { modo: "ninguna" }
  | { modo: "existente"; familiaId: string }
  | { modo: "nueva"; familiaId: string; nombre: string };

export type AltaAlumno = DatosAlumno & { cuenta: CuentaAlta; datos: DatosPersonales };

function leerCuenta(form: FormData, alumno: DatosAlumno): Resultado<CuentaAlta> {
  const modo = form.get("cuenta");
  if (modo === "existente") {
    const familia = id(form, "familia", "Elige una cuenta de la lista.");
    return "error" in familia ? familia : { datos: { modo, familiaId: familia.datos } };
  }
  if (modo === "individual" || modo === "familia") {
    const clave = id(form, "cuenta_id", "Recarga la página y vuelve a intentarlo.");
    if ("error" in clave) return clave;
    if (modo === "individual") return { datos: { modo: "nueva", familiaId: clave.datos, nombre: `${alumno.nombres} ${alumno.apellidos}`.slice(0, maximoTexto) } };
    const nombre = texto(form, "cuenta_nombre", "el nombre de la cuenta");
    return "error" in nombre ? nombre : { datos: { modo: "nueva", familiaId: clave.datos, nombre: nombre.datos } };
  }
  return { datos: { modo: "ninguna" } };
}

export function leerAltaAlumno(form: FormData, hoy: string): Resultado<AltaAlumno> {
  const alumno = leerDatosAlumno(form);
  if ("error" in alumno) return alumno;
  const cuenta = leerCuenta(form, alumno.datos);
  if ("error" in cuenta) return cuenta;
  const datos = leerDatosPersonales(form, "todos", hoy);
  if ("error" in datos) return datos;
  return { datos: { ...alumno.datos, cuenta: cuenta.datos, datos: datos.datos as DatosPersonales } };
}

export function leerId(form: FormData, campo: string, mensaje: string): Resultado<string> {
  return id(form, campo, mensaje);
}

export function leerCambioEstado(form: FormData): Resultado<{ estado: EstadoAlumno; motivo: string }> {
  const estado = form.get("estado");
  if (estado !== "activo" && estado !== "suspendido" && estado !== "baja") return { campo: "estado", error: "Elige activo, suspendido o baja." };
  const motivo = texto(form, "motivo", "el motivo", maximoMotivoEstado);
  return "error" in motivo ? motivo : { datos: { estado, motivo: motivo.datos } };
}

export function leerPausa(form: FormData): Resultado<{ desde: string; hasta: string; motivo: string }> {
  const desde = String(form.get("desde") ?? "");
  const hasta = String(form.get("hasta") ?? "");
  if (!dia.test(desde)) return { campo: "desde", error: "Indica desde cuándo se pausa." };
  if (!dia.test(hasta)) return { campo: "hasta", error: "Indica hasta cuándo se pausa." };
  if (hasta < desde) return { campo: "hasta", error: "La pausa no puede terminar antes de empezar." };
  const motivo = texto(form, "motivo", "el motivo de la pausa", maximoMotivoEstado);
  return "error" in motivo ? motivo : { datos: { desde, hasta, motivo: motivo.datos } };
}

export type DatosCategoria = { id: string | null; nombre: string; orden: number; descripcion: string | null };

export function leerCategoria(form: FormData): Resultado<DatosCategoria> {
  const ordenTexto = limpiarTexto(form.get("orden"));
  const orden = ordenTexto === "" ? 0 : Number(ordenTexto);
  if (!Number.isInteger(orden) || orden < 0 || orden > 999) return { campo: "orden", error: "El orden debe ser un número entero entre 0 y 999." };
  const descripcion = limpiarTexto(form.get("descripcion"));
  if (descripcion.length > 300) return { campo: "descripcion", error: "Usa como máximo 300 caracteres en la descripción." };
  return primero<DatosCategoria>({
    id: idOpcional(form, "id", "La categoría no es válida."),
    nombre: texto(form, "nombre", "el nombre de la categoría"),
    orden: { datos: orden },
    descripcion: { datos: descripcion || null },
  });
}

export function leerNombreConId(form: FormData, etiqueta: string): Resultado<{ id: string; nombre: string }> {
  return primero<{ id: string; nombre: string }>({
    id: id(form, "id", "Recarga la página y vuelve a intentarlo."),
    nombre: texto(form, "nombre", etiqueta),
  });
}

export function leerUbicacion(form: FormData): Resultado<{ id: string; nombre: string; enlace: string | null }> {
  const base = leerNombreConId(form, "el nombre de la ubicación");
  if ("error" in base) return base;
  const enlace = String(form.get("enlace") ?? "").trim();
  if (enlace && (!/^https?:\/\/\S+$/i.test(enlace) || enlace.length > 500)) return { campo: "enlace", error: "Pega el enlace completo del mapa, con https://." };
  return { datos: { ...base.datos, enlace: enlace || null } };
}

export function leerCorreo(form: FormData): Resultado<string> {
  const email = limpiarTexto(form.get("email")).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { datos: email } : { campo: "email", error: "Escribe una dirección de correo completa." };
}

// Mensajes de la base: las reglas de negocio (P0001) ya vienen redactadas para
// la persona; un permiso denegado o un fallo técnico no exponen detalles.
export function mensajeDeError(error: { code?: string; message: string } | null): string {
  if (!error) return "";
  // HTM02: algo cambió desde que se revisó. El mensaje lo escribe la base.
  if (error.code === "P0001" || error.code === "HTM02") return error.message;
  if (error.code === "42501") return "Esta cuenta no tiene permisos para hacer este cambio.";
  return "No se pudo guardar el cambio. Inténtalo de nuevo; si se repite, avisa a la administración.";
}
