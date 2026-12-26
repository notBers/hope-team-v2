import { esUuid, limpiarTexto, type Resultado } from "../academia/admin/validacion";
import { leerCentavos } from "../finanzas/planes/validacion";

// Validación de los formularios de la tienda (T023). La base repite cada
// regla; esta capa da mensajes claros antes de llamar a Supabase.

export const bucketTienda = "tienda";
export const maximoLineas = 20;
export const maximaCantidad = 20;
export const maximoPrecio = 1_000_000;

export type Linea = { variante: string; cantidad: number };

export type DatosProducto = { nombre: string; descripcion: string | null };
export type DatosVariante = { nombre: string; precio: number; existencias: number | null };
export type DatosAjuste = { cantidad: number; motivo: string; clave: string };

function entero(valor: FormDataEntryValue | null): number | null {
  const texto = limpiarTexto(valor);
  return /^-?\d{1,6}$/.test(texto) ? Number(texto) : null;
}

export function leerClaveTienda(form: FormData): Resultado<string> {
  const valor = form.get("clave");
  return esUuid(valor) ? { datos: valor } : { error: "El formulario caducó. Recarga la página y vuelve a intentarlo." };
}

export function leerProducto(form: FormData): Resultado<DatosProducto> {
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "") return { error: "Escribe el nombre del producto." };
  if (nombre.length > 120) return { error: "Usa como máximo 120 caracteres en el nombre." };
  const descripcion = String(form.get("descripcion") ?? "").trim();
  if (descripcion.length > 600) return { error: "Usa como máximo 600 caracteres en la descripción." };
  return { datos: { nombre, descripcion: descripcion === "" ? null : descripcion } };
}

export function leerVariante(form: FormData, nueva: boolean): Resultado<DatosVariante> {
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "") return { error: "Escribe la talla, color o presentación." };
  if (nombre.length > 80) return { error: "Usa como máximo 80 caracteres en la variante." };
  const precio = leerCentavos(form.get("precio"));
  if ("error" in precio) return precio;
  if (precio.datos > maximoPrecio) return { error: "El precio no puede superar USD 10.000." };
  if (!nueva) return { datos: { nombre, precio: precio.datos, existencias: null } };
  const existencias = entero(form.get("existencias"));
  if (existencias === null || existencias < 0 || existencias > 100_000) return { error: "Indica las existencias iniciales, de 0 en adelante." };
  return { datos: { nombre, precio: precio.datos, existencias } };
}

export function leerAjuste(form: FormData): Resultado<DatosAjuste> {
  const cantidad = entero(form.get("cantidad"));
  if (cantidad === null || cantidad === 0 || Math.abs(cantidad) > 100_000) {
    return { error: "Indica cuántas unidades entran (por ejemplo 5) o salen (por ejemplo -2)." };
  }
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo === "") return { error: "Escribe el motivo del ajuste." };
  if (motivo.length > 300) return { error: "Usa como máximo 300 caracteres en el motivo." };
  const clave = leerClaveTienda(form);
  if ("error" in clave) return clave;
  return { datos: { cantidad, motivo, clave: clave.datos } };
}

export function leerDiasReserva(form: FormData): Resultado<number> {
  const dias = entero(form.get("dias"));
  if (dias === null || dias < 1 || dias > 30) return { error: "La reserva dura entre 1 y 30 días." };
  return { datos: dias };
}

// Cantidades del catálogo: un campo «cantidad-<variante>» por variante. Las
// vacías o en cero no cuentan.
export function leerCantidades(form: FormData): Resultado<Linea[]> {
  const lineas: Linea[] = [];
  for (const [campo, valor] of form.entries()) {
    if (!campo.startsWith("cantidad-")) continue;
    const variante = campo.slice("cantidad-".length);
    if (!esUuid(variante)) return { error: "El pedido no es válido. Recarga la página." };
    const texto = limpiarTexto(valor);
    if (texto === "" || texto === "0") continue;
    const cantidad = entero(texto);
    if (cantidad === null || cantidad < 1 || cantidad > maximaCantidad) return { error: `Elige entre 1 y ${maximaCantidad} unidades de cada producto.` };
    lineas.push({ variante: variante.toLowerCase(), cantidad });
  }
  if (lineas.length === 0) return { error: "Elige al menos un producto." };
  if (lineas.length > maximoLineas) return { error: `Un pedido admite hasta ${maximoLineas} productos distintos.` };
  return { datos: lineas };
}

// El carrito viaja en la URL de la revisión: «variante:cantidad,…», ordenado.
export function textoCarrito(lineas: Linea[]): string {
  return [...lineas]
    .sort((a, b) => a.variante.localeCompare(b.variante))
    .map((l) => `${l.variante}:${l.cantidad}`)
    .join(",");
}

export function leerCarrito(texto: string | undefined): Linea[] | null {
  if (typeof texto !== "string" || texto === "" || texto.length > 2000) return null;
  const lineas: Linea[] = [];
  const vistas = new Set<string>();
  for (const parte of texto.split(",")) {
    const [variante, cantidadTexto, ...resto] = parte.split(":");
    if (resto.length > 0 || !esUuid(variante) || !/^\d{1,2}$/.test(cantidadTexto ?? "")) return null;
    const cantidad = Number(cantidadTexto);
    const id = variante.toLowerCase();
    if (cantidad < 1 || cantidad > maximaCantidad || vistas.has(id)) return null;
    vistas.add(id);
    lineas.push({ variante: id, cantidad });
  }
  return lineas.length > 0 && lineas.length <= maximoLineas ? lineas : null;
}

export function numeroPedido(numero: number): string {
  return `P-${String(numero).padStart(6, "0")}`;
}
