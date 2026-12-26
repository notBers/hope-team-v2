// Utilidades de los listados administrativos con búsqueda y páginas de servidor.

export const TAMANO_PAGINA = 25;
export const MAXIMO_BUSQUEDA = 80;
const MAXIMO_PALABRAS = 6;
const MAXIMA_PAGINA = 10000;

export type ParametrosUrl = Record<string, string | string[] | undefined>;

// Primer valor de un parámetro de la URL.
export function valor(parametros: ParametrosUrl, clave: string): string | undefined {
  const v = parametros[clave];
  return Array.isArray(v) ? v[0] : v;
}

// Texto buscado tal como se muestra: sin espacios sobrantes ni caracteres de control, con longitud acotada.
export function leerBusqueda(texto: string | undefined): string {
  if (typeof texto !== "string") return "";
  return texto
    .replace(/\p{C}/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAXIMO_BUSQUEDA)
    .trim();
}

export function leerPagina(texto: string | undefined): number {
  if (typeof texto !== "string" || !/^[1-9]\d{0,4}$/.test(texto)) return 1;
  return Math.min(Number(texto), MAXIMA_PAGINA);
}

// Misma regla que privado.texto_busqueda en la base: sin tildes, en minúsculas y con espacios simples.
export function normalizarBusqueda(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
}

// Un patrón ILIKE por palabra: todas deben aparecer, en cualquier orden.
// Se escapan los comodines para que «%» o «_» se busquen literalmente.
export function patronesBusqueda(texto: string): string[] {
  const palabras = normalizarBusqueda(texto).split(" ").filter(Boolean).slice(0, MAXIMO_PALABRAS);
  return [...new Set(palabras)].map((p) => `%${p.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
}

export function rangoPagina(pagina: number): { desde: number; hasta: number } {
  const desde = (pagina - 1) * TAMANO_PAGINA;
  return { desde, hasta: desde + TAMANO_PAGINA - 1 };
}

export function totalPaginas(total: number): number {
  return Math.max(1, Math.ceil(total / TAMANO_PAGINA));
}

// Ruta con los parámetros no vacíos, en el orden dado. La página 1 no se escribe.
export function construirRuta(ruta: string, parametros: Record<string, string | number | null | undefined>): string {
  const busqueda = new URLSearchParams();
  for (const [clave, v] of Object.entries(parametros)) {
    if (v === null || v === undefined || v === "") continue;
    if (clave === "pagina" && v === 1) continue;
    busqueda.set(clave, String(v));
  }
  const texto = busqueda.toString();
  return texto ? `${ruta}?${texto}` : ruta;
}

export type Pagina<T> = { filas: T[]; total: number };

// PostgREST responde PGRST103 si la página pedida queda más allá del total.
export const FUERA_DE_RANGO = "PGRST103";

type Respuesta = { status?: number; data: unknown; error: { code?: string; message: string } | null; count: number | null };
type ConsultaPaginable = { range(desde: number, hasta: number): PromiseLike<Respuesta> };

// Ejecuta una consulta ya filtrada y ordenada con el límite de la página en la base.
// La consulta debe pedir { count: "exact" }. Si la página no existe se devuelve
// la lista vacía con el total real, para que la pantalla lleve a la última página.
export async function paginar<T>(consulta: () => ConsultaPaginable, pagina: number, que: string): Promise<Pagina<T>> {
  const { desde, hasta } = rangoPagina(pagina);
  let respuesta = await consulta().range(desde, hasta);
  let filas = respuesta.data as T[] | null;
  // PostgREST 13.0.5 puede truncar el JSON de error pese a devolver HTTP 416.
  if (respuesta.error?.code === FUERA_DE_RANGO || respuesta.status === 416) {
    respuesta = await consulta().range(0, 0);
    filas = [];
  }
  if (respuesta.error) throw new Error(`No se pudo cargar ${que}: ${respuesta.error.message}`);
  return { filas: filas ?? [], total: respuesta.count ?? 0 };
}

// Indica si la URL pedida ya es la forma canónica de sus filtros. Si no lo es
// (parámetros vacíos, desconocidos o inválidos), la pantalla redirige a la canónica.
// Avisos de una sola vez que no forman parte del filtro: ?contrasena=nueva al
// volver de elegir una contraseña. No obligan a redirigir y no se pierden.
const avisosDePaso = new Set(["contrasena"]);

export function esConsultaCanonica(parametros: ParametrosUrl, canonica: string): boolean {
  const actual = new URLSearchParams();
  for (const [clave, v] of Object.entries(parametros)) {
    if (avisosDePaso.has(clave)) continue;
    for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined) actual.append(clave, x);
  }
  const esperada = new URLSearchParams(canonica.split("?")[1] ?? "");
  actual.sort();
  esperada.sort();
  return actual.toString() === esperada.toString();
}
