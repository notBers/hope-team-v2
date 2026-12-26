// Un vínculo o asignación está vigente si ya empezó y no ha terminado.
export function estaVigente(desde: string, hasta: string | null, ahora: Date = new Date()): boolean {
  return new Date(desde) <= ahora && (hasta === null || new Date(hasta) > ahora);
}

const formato = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Mexico_City",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// Las fechas se guardan en UTC y se muestran con la hora de México.
export function formatearFecha(valor: string): string {
  return formato.format(new Date(valor));
}
