import { esUuid } from "../../academia/admin/validacion";
import { construirRuta, leerBusqueda, leerPagina, valor, type ParametrosUrl } from "../../../shared/listados";

// Filtros de la pestaña Cobros y de la cuenta familiar (T027, PR C). Se leen de
// la URL, se validan y se reescriben en forma canónica: paginar, abrir una
// cuenta y volver conservan la búsqueda y la página.

import { textoOrigenCargo, type OrigenCargo } from "./saldos";

export type { OrigenCargo };
export type FiltrosCobros = {
  q: string;
  vencidos: boolean;
  parciales: boolean;
  origen: OrigenCargo | null;
  pagina: number;
};

export const RUTA_COBROS = "/admin/pagos/cobros";

export function leerFiltrosCobros(p: ParametrosUrl): FiltrosCobros {
  const origen = valor(p, "origen");
  return {
    q: leerBusqueda(valor(p, "q")),
    vencidos: valor(p, "vencidos") === "si",
    parciales: valor(p, "parciales") === "si",
    origen: origen && Object.hasOwn(textoOrigenCargo, origen) ? (origen as OrigenCargo) : null,
    pagina: leerPagina(valor(p, "pagina")),
  };
}

export function rutaCobros(f: FiltrosCobros): string {
  return construirRuta(RUTA_COBROS, {
    q: f.q,
    vencidos: f.vencidos ? "si" : null,
    parciales: f.parciales ? "si" : null,
    origen: f.origen,
    pagina: f.pagina,
  });
}

export function filtrandoCobros(f: FiltrosCobros): boolean {
  return f.q !== "" || f.vencidos || f.parciales || f.origen !== null;
}

// ─── Cuenta familiar ────────────────────────────────────────────────────────

export const vistasCuenta = ["pendientes", "revision", "pagos", "pagados", "pedidos"] as const;
export type VistaCuenta = (typeof vistasCuenta)[number];
export type FiltrosCuenta = { familia: string; ver: VistaCuenta; pagina: number };

export function rutaBaseCuenta(familia: string): string {
  return `/admin/familias/${familia}/cuenta`;
}

export function leerFiltrosCuenta(familia: string, p: ParametrosUrl): FiltrosCuenta {
  const ver = valor(p, "ver");
  return {
    familia,
    ver: vistasCuenta.find((v) => v === ver) ?? "pendientes",
    pagina: leerPagina(valor(p, "pagina")),
  };
}

export function rutaCuentaFamilia(f: FiltrosCuenta): string {
  return construirRuta(rutaBaseCuenta(f.familia), { ver: f.ver === "pendientes" ? null : f.ver, pagina: f.pagina });
}

// Ruta de una cuenta si el texto es exactamente una (para validar regresos).
export function familiaDeRutaCuenta(ruta: string): string | null {
  const m = /^\/admin\/familias\/([0-9a-f-]{36})\/cuenta$/.exec(ruta);
  return m && esUuid(m[1]) ? m[1] : null;
}

// Días de atraso en palabras cortas.
export function textoAtraso(dias: number): string {
  if (dias <= 0) return "";
  return dias === 1 ? "1 día vencido" : `${dias} días vencido`;
}
