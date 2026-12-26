// Simulación de una regla durante 30 días con el mismo motor que la cola.
// Supone que los datos de hoy no cambian (nadie paga ni se reprograma nada).

import { planificar, type Hechos, type ReglaPlan } from "./planificador";
import { enMexico } from "./tiempo";
import type { CategoriaPrecio } from "./tipos";

export type TarifaSimulacion = { prefijo: string; categoria: CategoriaPrecio; micros: number; vigente_desde: string; vigente_hasta: string | null };

export type ResumenSimulacion = {
  desde: string;
  hasta: string;
  mensajes: number;
  familias: number;
  contactos: number;
  duplicados: number;
  porDia: { dia: string; mensajes: number }[];
  omisiones: { motivo: string; total: number; familias: string[] }[];
  maximoPorFamilia: number;
  costoMicros: number;
  sinTarifa: number;
  destinatarios: { familia: string; mensajes: number; primero: string }[];
  ejemplo: { familia: string; variables: Record<string, string> } | null;
};

export function tarifaDe(tarifas: TarifaSimulacion[], telefono: string, categoria: CategoriaPrecio, dia: string): TarifaSimulacion | null {
  return (
    tarifas
      .filter((t) => telefono.startsWith(t.prefijo) && t.categoria === categoria && t.vigente_desde <= dia && (t.vigente_hasta === null || t.vigente_hasta >= dia))
      .sort((a, b) => b.prefijo.length - a.prefijo.length || b.vigente_desde.localeCompare(a.vigente_desde))[0] ?? null
  );
}

export function simular30Dias(
  regla: ReglaPlan,
  hechos: Hechos,
  ahora: Date,
  opciones: { categoria: CategoriaPrecio; tarifas: TarifaSimulacion[]; clavesEnCola: Set<string>; portal?: string | null },
): ResumenSimulacion {
  const hasta = new Date(ahora.getTime() + 30 * 24 * 60 * 60 * 1000);
  // Igual que la cola: incluye ocurrencias de los dos últimos días que aún no
  // caducaron (saldrían en el próximo proceso) y descarta las ya encoladas.
  const plan = planificar(regla, hechos, { desde: new Date(ahora.getTime() - 2 * 24 * 60 * 60 * 1000), hasta, ahora, portal: opciones.portal });
  const nuevos = plan.candidatos.filter((c) => !opciones.clavesEnCola.has(c.clave));
  const duplicados = plan.candidatos.length - nuevos.length;

  const porDia = new Map<string, number>();
  const porFamilia = new Map<string, { familia: string; mensajes: number; primero: string }>();
  let costo = 0;
  let sinTarifa = 0;
  for (const c of nuevos) {
    const dia = enMexico(new Date(c.programado_para)).fecha;
    porDia.set(dia, (porDia.get(dia) ?? 0) + 1);
    const previo = porFamilia.get(c.familia);
    porFamilia.set(c.familia, previo ? { ...previo, mensajes: previo.mensajes + 1 } : { familia: c.familiaNombre, mensajes: 1, primero: c.programado_para });
    const tarifa = tarifaDe(opciones.tarifas, c.telefono, opciones.categoria, dia);
    if (tarifa) costo += tarifa.micros;
    else sinTarifa += 1;
  }

  const omisiones = new Map<string, Set<string>>();
  const cuenta = new Map<string, number>();
  for (const o of plan.omisiones) {
    omisiones.set(o.motivo, (omisiones.get(o.motivo) ?? new Set()).add(o.familiaNombre));
    cuenta.set(o.motivo, (cuenta.get(o.motivo) ?? 0) + 1);
  }

  return {
    desde: ahora.toISOString(),
    hasta: hasta.toISOString(),
    mensajes: nuevos.length,
    familias: porFamilia.size,
    contactos: new Set(nuevos.map((c) => c.contacto)).size,
    duplicados,
    porDia: [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dia, mensajes]) => ({ dia, mensajes })),
    omisiones: [...omisiones.entries()]
      .map(([motivo, familias]) => ({ motivo, total: cuenta.get(motivo) ?? 0, familias: [...familias].sort().slice(0, 8) }))
      .sort((a, b) => b.total - a.total),
    maximoPorFamilia: Math.max(0, ...[...porFamilia.values()].map((f) => f.mensajes)),
    costoMicros: costo,
    sinTarifa,
    destinatarios: [...porFamilia.values()].sort((a, b) => a.primero.localeCompare(b.primero) || a.familia.localeCompare(b.familia)),
    ejemplo: nuevos[0] ? { familia: nuevos[0].familiaNombre, variables: nuevos[0].variables } : null,
  };
}

// Micro-pesos a texto: las tarifas y el presupuesto se guardan en MXN.
export function formatoMicros(micros: number): string {
  const pesos = micros / 1_000_000;
  return `$${pesos.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: pesos < 1 ? 4 : 2 })}`;
}
