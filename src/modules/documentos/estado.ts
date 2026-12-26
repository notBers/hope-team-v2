export type EstadoVersion = "pendiente" | "aprobada" | "observada" | "sustituida";

export const etiquetaEstado: Record<EstadoVersion, string> = {
  pendiente: "En revisión",
  aprobada: "Aprobado",
  observada: "Corrección pedida",
  sustituida: "Sustituido",
};

// La familia puede subir o sustituir mientras no esté aprobado.
export function admiteSubida(estado: EstadoVersion | null): boolean {
  return estado === null || estado === "pendiente" || estado === "observada";
}

export type ResumenDocumentos = { pendientes: number; observados: number; aprobados: number; faltan: number };

export function resumirDocumentos(estados: (EstadoVersion | null)[]): ResumenDocumentos {
  return {
    pendientes: estados.filter((e) => e === "pendiente").length,
    observados: estados.filter((e) => e === "observada").length,
    aprobados: estados.filter((e) => e === "aprobada").length,
    faltan: estados.filter((e) => e === null).length,
  };
}

export function describirResumen(r: ResumenDocumentos): string {
  const partes = partesResumen(r);
  return partes.length > 0 ? `Documentos: ${partes.join(" · ")}.` : "Sin documentos solicitados.";
}

// Para un bloque ya titulado «Documentos»: «3 por subir · 1 aprobado.»
export function describirResumenBreve(r: ResumenDocumentos): string {
  const partes = partesResumen(r);
  if (partes.length === 0) return "Sin documentos solicitados.";
  const texto = partes.join(" · ");
  return `${texto.charAt(0).toUpperCase()}${texto.slice(1)}.`;
}

function partesResumen(r: ResumenDocumentos): string[] {
  const partes: string[] = [];
  if (r.observados > 0) partes.push(r.observados === 1 ? "1 con corrección pedida" : `${r.observados} con corrección pedida`);
  if (r.faltan > 0) partes.push(r.faltan === 1 ? "1 por subir" : `${r.faltan} por subir`);
  if (r.pendientes > 0) partes.push(r.pendientes === 1 ? "1 en revisión" : `${r.pendientes} en revisión`);
  if (r.aprobados > 0) partes.push(r.aprobados === 1 ? "1 aprobado" : `${r.aprobados} aprobados`);
  return partes;
}
