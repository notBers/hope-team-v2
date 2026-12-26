// Día en que empieza el siguiente periodo cobrable de un plan periódico, a
// partir del último cargo emitido. Es solo orientativo para la cuenta: la
// emisión real la decide la base. Con pausa, baja o plan de un solo cobro no
// se anuncia nada.
export function siguienteCargo(
  plan: { periodicidad: string; vigente_hasta: string | null; en_pausa_hasta: string | null },
  ultimoHasta: string | null,
  hoy: string,
): string | null {
  if (plan.periodicidad !== "mensual" && plan.periodicidad !== "semanal") return null;
  if (!ultimoHasta || plan.en_pausa_hasta) return null;
  const fecha = new Date(`${ultimoHasta}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + 1);
  const siguiente = fecha.toISOString().slice(0, 10);
  if (siguiente < hoy || (plan.vigente_hasta !== null && siguiente > plan.vigente_hasta)) return null;
  return siguiente;
}
