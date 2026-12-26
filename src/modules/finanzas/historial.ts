import { esUuid } from "../academia/admin/validacion";
import { construirRuta, leerBusqueda, leerPagina, valor, type ParametrosUrl } from "../../shared/listados";
import type { EstadoPago } from "./cobros/saldos";

// Filtros de los historiales de Pagos y de Caja y bancos (T022). Se leen de
// la URL, se validan y se reescriben en forma canónica: los enlaces y el
// regreso desde una ficha solo llevan valores conocidos.

export type BandejaPagos = EstadoPago | "repetidos";
export type FiltrosPagos = {
  estado: BandejaPagos;
  q: string;
  familia: string | null;
  medio: "transferencia" | "efectivo" | "nota_credito" | null;
  desde: string | null;
  hasta: string | null;
  pagina: number;
};

export type FiltrosMovimientos = {
  cuenta: string | null;
  tipo: "ingreso" | "gasto" | null;
  estado: "vigente" | "revertido" | "reversion" | "reemplazo" | null;
  q: string;
  desde: string | null;
  hasta: string | null;
  pagina: number;
  pendientes: number;
};

const bandejas: readonly BandejaPagos[] = ["en_revision", "validado", "observado", "vinculado", "anulado", "repetidos"];
const estadosMovimiento = ["vigente", "revertido", "reversion", "reemplazo"] as const;

// Día AAAA-MM-DD que existe; cualquier otro valor se descarta.
export function diaOpcional(texto: string | undefined): string | null {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto ? texto : null;
}

// Si el intervalo llega invertido se intercambia: el resultado es el mismo
// que la persona quiso pedir y la URL queda canónica.
function intervalo(desde: string | null, hasta: string | null): { desde: string | null; hasta: string | null } {
  return desde && hasta && hasta < desde ? { desde: hasta, hasta: desde } : { desde, hasta };
}

export function leerFiltrosPagos(p: ParametrosUrl): FiltrosPagos {
  const estado = valor(p, "estado");
  const medio = valor(p, "medio");
  const familia = valor(p, "familia");
  return {
    estado: bandejas.find((b) => b === estado) ?? "en_revision",
    q: leerBusqueda(valor(p, "q")),
    familia: esUuid(familia) ? familia.toLowerCase() : null,
    medio: medio === "transferencia" || medio === "efectivo" || medio === "nota_credito" ? medio : null,
    ...intervalo(diaOpcional(valor(p, "desde")), diaOpcional(valor(p, "hasta"))),
    pagina: leerPagina(valor(p, "pagina")),
  };
}

export function rutaPagos(f: FiltrosPagos): string {
  if (f.estado === "repetidos") return "/admin/pagos?estado=repetidos";
  return construirRuta("/admin/pagos", {
    estado: f.estado === "en_revision" ? null : f.estado,
    q: f.q,
    familia: f.familia,
    medio: f.medio,
    desde: f.desde,
    hasta: f.hasta,
    pagina: f.pagina,
  });
}

export function filtrandoPagos(f: FiltrosPagos): boolean {
  return f.q !== "" || f.familia !== null || f.medio !== null || f.desde !== null || f.hasta !== null;
}

export function leerFiltrosMovimientos(p: ParametrosUrl): FiltrosMovimientos {
  const cuenta = valor(p, "cuenta");
  const tipo = valor(p, "tipo");
  const estado = valor(p, "estado");
  return {
    cuenta: esUuid(cuenta) ? cuenta.toLowerCase() : null,
    tipo: tipo === "ingreso" || tipo === "gasto" ? tipo : null,
    estado: estadosMovimiento.find((e) => e === estado) ?? null,
    q: leerBusqueda(valor(p, "q")),
    ...intervalo(diaOpcional(valor(p, "desde")), diaOpcional(valor(p, "hasta"))),
    pagina: leerPagina(valor(p, "pagina")),
    pendientes: leerPagina(valor(p, "pendientes")),
  };
}

export function rutaCaja(f: FiltrosMovimientos): string {
  return construirRuta("/admin/caja-bancos", {
    cuenta: f.cuenta,
    tipo: f.tipo,
    estado: f.estado,
    q: f.q,
    desde: f.desde,
    hasta: f.hasta,
    pagina: f.pagina,
    pendientes: f.pendientes === 1 ? null : f.pendientes,
  });
}

export function filtrandoMovimientos(f: FiltrosMovimientos): boolean {
  return f.cuenta !== null || f.tipo !== null || f.estado !== null || f.q !== "" || f.desde !== null || f.hasta !== null;
}

// ─── Historiales de lectura con «Cargar más» (D032) ────────────────────────
// El cursor es la clave de la última fila mostrada, «AAAA-MM-DD_uuid». La
// página trae todas las filas hasta esa clave más las siguientes, así la URL
// conserva lo cargado al volver de una ficha.

export type Cursor = { fecha: string; id: string };

export function leerCursor(texto: string | undefined): Cursor | null {
  if (typeof texto !== "string") return null;
  const [fecha, id, ...resto] = texto.split("_");
  if (resto.length > 0 || !esUuid(id)) return null;
  const dia = diaOpcional(fecha);
  return dia ? { fecha: dia, id: id.toLowerCase() } : null;
}

export function textoCursor(c: Cursor | null): string | null {
  return c ? `${c.fecha}_${c.id}` : null;
}

export function leerAnio(texto: string | undefined): number | null {
  if (typeof texto !== "string" || !/^\d{4}$/.test(texto)) return null;
  const anio = Number(texto);
  return anio >= 2000 && anio <= 2100 ? anio : null;
}

export type FiltrosCuenta = {
  area: string | null;
  alumno: string | null;
  anio: number | null;
  pagos: Cursor | null;
  cargos: Cursor | null;
};

export function leerFiltrosCuenta(p: ParametrosUrl): FiltrosCuenta {
  const alumno = valor(p, "alumno");
  const area = valor(p, "area");
  return {
    area: esUuid(area) ? area.toLowerCase() : null,
    alumno: esUuid(alumno) ? alumno.toLowerCase() : null,
    anio: leerAnio(valor(p, "anio")),
    pagos: leerCursor(valor(p, "pagos")),
    cargos: leerCursor(valor(p, "cargos")),
  };
}

export function rutaCuenta(f: FiltrosCuenta): string {
  return construirRuta("/portal/pagos", {
    area: f.area,
    alumno: f.alumno,
    anio: f.anio,
    pagos: textoCursor(f.pagos),
    cargos: textoCursor(f.cargos),
  });
}
