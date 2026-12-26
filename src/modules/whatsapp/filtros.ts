import { diaOpcional } from "../finanzas/historial";
import { construirRuta, leerBusqueda, leerPagina, valor, type ParametrosUrl } from "../../shared/listados";
import type { FiltrosHistorial } from "./datos";
import { estadosEnvio } from "./tipos";

// Filtros del historial de WhatsApp, leídos de la URL en forma canónica.

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const propositosHistorial = ["cobros", "pagos", "agenda", "tienda", "consultas", "prueba"];

export function leerFiltrosHistorial(p: ParametrosUrl): FiltrosHistorial {
  const estado = valor(p, "estado");
  const proposito = valor(p, "proposito");
  const regla = valor(p, "regla");
  let desde = diaOpcional(valor(p, "desde"));
  let hasta = diaOpcional(valor(p, "hasta"));
  if (desde && hasta && hasta < desde) [desde, hasta] = [hasta, desde];
  return {
    estado: estadosEnvio.find((e) => e === estado) ?? null,
    proposito: proposito && propositosHistorial.includes(proposito) ? proposito : null,
    regla: regla && uuid.test(regla) ? regla : null,
    q: leerBusqueda(valor(p, "q")),
    desde,
    hasta,
    pagina: leerPagina(valor(p, "pagina")),
  };
}

export function rutaHistorial(f: FiltrosHistorial): string {
  return construirRuta("/admin/whatsapp/historial", { estado: f.estado, proposito: f.proposito, regla: f.regla, q: f.q, desde: f.desde, hasta: f.hasta, pagina: f.pagina });
}

export function filtrandoHistorial(f: FiltrosHistorial): boolean {
  return f.proposito !== null || f.regla !== null || f.q !== "" || f.desde !== null || f.hasta !== null;
}
