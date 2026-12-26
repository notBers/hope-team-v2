// Validación de formularios administrativos en el servidor. La base repite
// las mismas reglas: esta capa da mensajes claros antes de llamar a Supabase.

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const maximoTexto = 80;

export type Resultado<T> = { datos: T } | { error: string; campo?: string };

export function esUuid(valor: unknown): valor is string {
  return typeof valor === "string" && uuid.test(valor);
}

export function limpiarTexto(valor: FormDataEntryValue | null): string {
  return String(valor ?? "").trim().replace(/\s+/g, " ");
}

function texto(form: FormData, campo: string, etiqueta: string): Resultado<string> {
  const valor = limpiarTexto(form.get(campo));
  if (valor === "") return { campo, error: `Escribe ${etiqueta}.` };
  if (valor.length > maximoTexto) return { campo, error: `Usa como máximo ${maximoTexto} caracteres en ${etiqueta}.` };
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
export type AltaAlumno = DatosAlumno & { familiaId: string | null; grupoId: string | null };

export function leerNombreFamilia(form: FormData): Resultado<string> {
  return texto(form, "nombre", "el nombre de la familia");
}

export function leerDatosAlumno(form: FormData): Resultado<DatosAlumno> {
  return primero<DatosAlumno>({
    nombres: texto(form, "nombres", "los nombres"),
    apellidos: texto(form, "apellidos", "los apellidos"),
    categoriaId: id(form, "categoria", "Elige una categoría."),
  });
}

export function leerAltaAlumno(form: FormData): Resultado<AltaAlumno> {
  const datos = leerDatosAlumno(form);
  if ("error" in datos) return datos;
  const extra = primero<{ familiaId: string | null; grupoId: string | null }>({
    familiaId: idOpcional(form, "familia", "Elige una familia de la lista."),
    grupoId: idOpcional(form, "grupo", "Elige un grupo de la lista."),
  });
  if ("error" in extra) return extra;
  return { datos: { ...datos.datos, ...extra.datos } };
}

export function leerId(form: FormData, campo: string, mensaje: string): Resultado<string> {
  return id(form, campo, mensaje);
}

export type DatosCategoria = { id: string | null; nombre: string; orden: number };

export function leerCategoria(form: FormData): Resultado<DatosCategoria> {
  const ordenTexto = limpiarTexto(form.get("orden"));
  const orden = ordenTexto === "" ? 0 : Number(ordenTexto);
  if (!Number.isInteger(orden) || orden < 0 || orden > 999) return { error: "El orden debe ser un número entero entre 0 y 999." };
  return primero<DatosCategoria>({
    id: idOpcional(form, "id", "La categoría no es válida."),
    nombre: texto(form, "nombre", "el nombre de la categoría"),
    orden: { datos: orden },
  });
}

export type DatosGrupo = { id: string | null; nombre: string; categoriaId: string };

export function leerGrupo(form: FormData): Resultado<DatosGrupo> {
  return primero<DatosGrupo>({
    id: idOpcional(form, "id", "El grupo no es válido."),
    nombre: texto(form, "nombre", "el nombre del grupo"),
    categoriaId: id(form, "categoria", "Elige una categoría."),
  });
}

// Mensajes de la base: las reglas de negocio (P0001) ya vienen redactadas para
// la persona; un permiso denegado o un fallo técnico no exponen detalles.
export function mensajeDeError(error: { code?: string; message: string } | null): string {
  if (!error) return "";
  // HTM02: algo cambió desde que se revisó (T027). El mensaje lo escribe la base.
  if (error.code === "P0001" || error.code === "HTM02") return error.message;
  if (error.code === "42501") return "Esta cuenta no tiene permisos para hacer este cambio.";
  return "No se pudo guardar el cambio. Inténtalo de nuevo; si se repite, avisa al responsable técnico.";
}
