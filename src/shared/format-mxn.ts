const mxn = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", currencyDisplay: "narrowSymbol" });

// Los importes viajan en centavos enteros. Solo se dividen al mostrarlos.
export function formatMxn(centavos: number): string {
  return mxn.format(centavos / 100);
}

// Para titulares y ejes: $12,480 sin centavos cuando son cero.
export function formatMxnCorto(centavos: number): string {
  return centavos % 100 === 0 ? mxn.format(centavos / 100).replace(/\.00$/, "") : mxn.format(centavos / 100);
}
