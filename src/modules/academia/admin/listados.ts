import { construirRuta, leerBusqueda, leerPagina, valor, type ParametrosUrl } from "../../../shared/listados";
import { leerFiltrosMovimientos, leerFiltrosPagos, rutaCaja, rutaPagos } from "../../finanzas/historial";
import { familiaDeRutaCuenta, leerFiltrosCobros, leerFiltrosCuenta, rutaCobros, rutaCuentaFamilia } from "../../finanzas/cobros/listado-cobros";
import { esUuid } from "./validacion";

// Filtros de los listados administrativos de alumnos, cuentas y documentos.
// Se leen de la URL, se validan y se vuelven a escribir en forma canónica,
// de modo que los enlaces con estado y el regreso desde una ficha usan solo valores conocidos.

export const estadosLista = ["activo", "suspendido", "baja", "todos", "archivados"] as const;
export type EstadoLista = (typeof estadosLista)[number];

export type FiltrosAlumnos = { estado: EstadoLista; q: string; categoria: string | null; pagina: number };
export type FiltrosFamilias = { q: string; pagina: number };
export type EstadoBandeja = "pendiente" | "observada" | "aprobada";
export type FiltrosDocumentos = { estado: EstadoBandeja; q: string; tipo: string | null; pagina: number };

const estadosBandeja: readonly EstadoBandeja[] = ["pendiente", "observada", "aprobada"];

function uuidOpcional(texto: string | undefined) {
  return esUuid(texto) ? texto.toLowerCase() : null;
}

export function leerFiltrosAlumnos(p: ParametrosUrl): FiltrosAlumnos {
  const estado = valor(p, "estado");
  return {
    estado: estadosLista.find((e) => e === estado) ?? "activo",
    q: leerBusqueda(valor(p, "q")),
    categoria: uuidOpcional(valor(p, "categoria")),
    pagina: leerPagina(valor(p, "pagina")),
  };
}

export function rutaAlumnos(f: FiltrosAlumnos): string {
  return construirRuta("/admin/alumnos", { estado: f.estado === "activo" ? null : f.estado, q: f.q, categoria: f.categoria, pagina: f.pagina });
}

export function leerFiltrosFamilias(p: ParametrosUrl): FiltrosFamilias {
  return { q: leerBusqueda(valor(p, "q")), pagina: leerPagina(valor(p, "pagina")) };
}

export function rutaFamilias(f: FiltrosFamilias): string {
  return construirRuta("/admin/familias", { q: f.q, pagina: f.pagina });
}

export function leerFiltrosDocumentos(p: ParametrosUrl): FiltrosDocumentos {
  const estado = valor(p, "estado");
  return {
    estado: estadosBandeja.find((e) => e === estado) ?? "pendiente",
    q: leerBusqueda(valor(p, "q")),
    tipo: uuidOpcional(valor(p, "tipo")),
    pagina: leerPagina(valor(p, "pagina")),
  };
}

export function rutaDocumentos(f: FiltrosDocumentos): string {
  return construirRuta("/admin/documentos", { estado: f.estado === "pendiente" ? null : f.estado, q: f.q, tipo: f.tipo, pagina: f.pagina });
}

// Enlace a una ficha que recuerda el listado de origen y la fila a la que volver.
export function conRetorno(ficha: string, listado: string, ancla: string): string {
  return `${ficha}?${new URLSearchParams({ volver: `${listado}#${ancla}` }).toString()}`;
}

const anclaValida = /^#(alumno|familia|documento|pago|movimiento|cargo|pedido)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const listados = {
  "/admin/alumnos": { texto: "Volver a alumnos", ruta: (p: ParametrosUrl) => rutaAlumnos(leerFiltrosAlumnos(p)) },
  "/admin/familias": { texto: "Volver a cuentas", ruta: (p: ParametrosUrl) => rutaFamilias(leerFiltrosFamilias(p)) },
  "/admin/documentos": { texto: "Volver a documentos", ruta: (p: ParametrosUrl) => rutaDocumentos(leerFiltrosDocumentos(p)) },
  "/admin/pagos": { texto: "Volver a pagos", ruta: (p: ParametrosUrl) => rutaPagos(leerFiltrosPagos(p)) },
  "/admin/caja-bancos": { texto: "Volver a caja y bancos", ruta: (p: ParametrosUrl) => rutaCaja(leerFiltrosMovimientos(p)) },
  "/admin/pagos/cobros": { texto: "Volver a cobros", ruta: (p: ParametrosUrl) => rutaCobros(leerFiltrosCobros(p)) },
} as const;

// Punto de regreso desde una ficha. Solo admite los listados conocidos, con sus
// filtros reescritos; cualquier otro valor (otro sitio, otra ruta) se ignora.
export function leerRetorno(texto: string | undefined): { href: string; texto: string } | null {
  if (typeof texto !== "string" || texto.length > 400 || !texto.startsWith("/admin/") || texto.includes("\\")) return null;
  let url: URL;
  try {
    url = new URL(texto, "http://local.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "http://local.invalid") return null;
  const ancla = anclaValida.test(url.hash) ? url.hash : "";
  // La cuenta es una ruta con identificador: se reescribe igual.
  const familia = familiaDeRutaCuenta(url.pathname);
  if (familia) return { href: `${rutaCuentaFamilia(leerFiltrosCuenta(familia, Object.fromEntries(url.searchParams)))}${ancla}`, texto: "Volver a la cuenta" };
  if (!(url.pathname in listados)) return null;
  const listado = listados[url.pathname as keyof typeof listados];
  return { href: `${listado.ruta(Object.fromEntries(url.searchParams))}${ancla}`, texto: listado.texto };
}
