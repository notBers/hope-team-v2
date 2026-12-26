const formatoDia = new Intl.DateTimeFormat("es-EC", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

// Fecha del evento (AAAA-MM-DD, sin hora): «12 de diciembre de 2026».
export function formatearDia(valor: string): string {
  return formatoDia.format(new Date(`${valor}T00:00:00Z`));
}
