import { esUuid, limpiarTexto, type Resultado } from "../academia/admin/validacion";
import type { Concepto } from "./estados";

// Validación de los formularios del taller. La base repite cada regla; aquí
// solo se dan mensajes claros antes de llamar a Supabase.

export const bucketTaller = "taller";
export const maximoConceptos = 40;
export const momentos = ["solicitud", "recepcion", "diagnostico", "trabajo", "entrega"] as const;
export const tiposBici = ["xc", "trail", "enduro", "dh", "dirt", "electrica", "infantil", "otra"] as const;
export const tiposTrabajo = ["mecanico", "servicio_especial", "producto", "otro"] as const;

const caducado = "El formulario caducó. Recarga la página y vuelve a intentarlo.";

export function leerUuid(form: FormData, campo: string, mensaje: string = caducado): Resultado<string> {
  const v = form.get(campo);
  return esUuid(v) ? { datos: v } : { error: mensaje, campo };
}

export function leerVersion(form: FormData): Resultado<number> {
  const texto = String(form.get("version") ?? "");
  return /^\d{1,9}$/.test(texto) ? { datos: Number(texto) } : { error: caducado };
}

// Texto de varias líneas: conserva los saltos.
export function leerTexto(form: FormData, campo: string, etiqueta: string, maximo: number, obligatorio = true): Resultado<string | null> {
  const texto = String(form.get(campo) ?? "").replace(/\r\n/g, "\n").trim();
  if (texto === "") return obligatorio ? { error: `Escribe ${etiqueta}.`, campo } : { datos: null };
  if (texto.length > maximo) return { error: `Usa como máximo ${maximo.toLocaleString("es-MX")} caracteres en ${etiqueta}.`, campo };
  return { datos: texto };
}

export function leerFecha(form: FormData, campo: string): Resultado<string | null> {
  const texto = limpiarTexto(form.get(campo));
  if (texto === "") return { datos: null };
  const fecha = new Date(`${texto}T00:00:00Z`);
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(texto) && !Number.isNaN(fecha.getTime()) && fecha.toISOString().startsWith(texto);
  return valida ? { datos: texto } : { error: "Revisa la fecha.", campo };
}

export type DatosBici = { marca: string; modelo: string; tipo: string; anio: string; talla: string; rodada: string; color: string; serie: string; notas: string };

export function leerBici(form: FormData): Resultado<DatosBici> {
  const campo = (nombre: string) => limpiarTexto(form.get(nombre));
  const datos: DatosBici = {
    marca: campo("marca"),
    modelo: campo("modelo"),
    tipo: campo("tipo_bici") || "trail",
    anio: campo("anio"),
    talla: campo("talla"),
    rodada: campo("rodada"),
    color: campo("color"),
    serie: campo("serie"),
    notas: String(form.get("notas") ?? "").trim(),
  };
  if (!datos.marca) return { error: "Escribe la marca de la bici.", campo: "marca" };
  if (!datos.modelo) return { error: "Escribe el modelo de la bici.", campo: "modelo" };
  const limites = [["marca", 60], ["modelo", 80], ["talla", 20], ["rodada", 20], ["color", 40], ["serie", 60], ["notas", 500]] as const;
  for (const [nombre, maximo] of limites) if (datos[nombre].length > maximo) return { error: `Usa como máximo ${maximo} caracteres en ${nombre}.`, campo: nombre };
  if (!(tiposBici as readonly string[]).includes(datos.tipo)) return { error: "Elige el tipo de bici.", campo: "tipo_bici" };
  if (datos.anio && !/^(19[89]\d|20\d\d)$/.test(datos.anio)) return { error: "Revisa el año de la bicicleta.", campo: "anio" };
  return { datos };
}

// Los conceptos del editor viajan como JSON con el precio ya en centavos.
export function leerConceptos(texto: FormDataEntryValue | null, enviar: boolean): Resultado<Concepto[]> {
  let crudo: unknown;
  try {
    crudo = JSON.parse(String(texto ?? ""));
  } catch {
    return { error: "No pudimos leer los conceptos. Recarga la página." };
  }
  if (!Array.isArray(crudo) || crudo.length > maximoConceptos) return { error: `El presupuesto admite hasta ${maximoConceptos} conceptos.` };
  if (enviar && crudo.length === 0) return { error: "Agrega al menos un concepto antes de enviar." };
  const conceptos: Concepto[] = [];
  for (const [i, x] of crudo.entries()) {
    const c = (x ?? {}) as Record<string, unknown>;
    const n = `concepto ${i + 1}`;
    const descripcion = typeof c.descripcion === "string" ? c.descripcion.trim() : "";
    if (!descripcion) return { error: `Describe el ${n}.` };
    if (descripcion.length > 160) return { error: `El ${n} admite hasta 160 caracteres.` };
    if (c.tipo !== "mano_obra" && c.tipo !== "refaccion") return { error: `Revisa el ${n}.` };
    const variante = c.variante_id ?? null;
    if (variante !== null && (!esUuid(variante) || c.tipo !== "refaccion")) return { error: "Elige una refacción del inventario." };
    const { cantidad, precio_centavos: precio } = c;
    if (!Number.isInteger(cantidad) || (cantidad as number) < 1 || (cantidad as number) > 100) return { error: `La cantidad del ${n} va de 1 a 100.` };
    if (!Number.isInteger(precio) || (precio as number) < 0 || (precio as number) > 50_000_000) return { error: `Revisa el precio del ${n}.` };
    conceptos.push({ tipo: c.tipo, descripcion, variante_id: variante, cantidad: cantidad as number, precio_centavos: precio as number });
  }
  const total = conceptos.reduce((s, c) => s + c.cantidad * c.precio_centavos, 0);
  if (total > 50_000_000 || (enviar && total === 0)) return { error: "El presupuesto debe estar entre $0.01 y $500,000." };
  return { datos: conceptos };
}
