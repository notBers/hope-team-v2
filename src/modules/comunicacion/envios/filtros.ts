import { diaOpcional } from "../../finanzas/historial";
import { construirRuta, leerBusqueda, leerPagina, valor, type ParametrosUrl } from "../../../shared/listados";
import type { EstadoEnvio } from "../avisos/datos";

// Filtros del historial de la cola (T022, D034). Se leen de la URL, se validan
// y se reescriben en forma canónica para que el regreso conserve la vista.

export type FiltrosEnvios = {
  estado: EstadoEnvio | null;
  tipo: "aviso" | "recordatorio" | null;
  q: string;
  desde: string | null;
  hasta: string | null;
  pagina: number;
};

export const estadosEnvio: readonly EstadoEnvio[] = ["pendiente", "en_curso", "fallido", "enviado", "omitido"];

export function leerFiltrosEnvios(p: ParametrosUrl): FiltrosEnvios {
  const estado = valor(p, "estado");
  const tipo = valor(p, "tipo");
  let desde = diaOpcional(valor(p, "desde"));
  let hasta = diaOpcional(valor(p, "hasta"));
  if (desde && hasta && hasta < desde) [desde, hasta] = [hasta, desde];
  return {
    estado: estadosEnvio.find((e) => e === estado) ?? null,
    tipo: tipo === "aviso" || tipo === "recordatorio" ? tipo : null,
    q: leerBusqueda(valor(p, "q")),
    desde,
    hasta,
    pagina: leerPagina(valor(p, "pagina")),
  };
}

export function rutaEnvios(f: FiltrosEnvios): string {
  return construirRuta("/admin/avisos/envios", { estado: f.estado, tipo: f.tipo, q: f.q, desde: f.desde, hasta: f.hasta, pagina: f.pagina });
}

export function filtrandoEnvios(f: FiltrosEnvios): boolean {
  return f.tipo !== null || f.q !== "" || f.desde !== null || f.hasta !== null;
}
