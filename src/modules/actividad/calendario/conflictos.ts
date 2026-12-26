// Choques de cancha o de responsable entre sesiones programadas. Solo avisan:
// el club puede compartir cancha y debe poder corregir datos con choques.

export type SesionHorario = {
  id: string;
  inicio: string;
  fin: string;
  estado: string;
  cancha_id: string;
  entrenador_id: string;
};

export type Choque = { cancha: string[]; responsable: string[] };

export function buscarChoques<T extends SesionHorario>(sesiones: T[]): Map<string, Choque> {
  const activas = sesiones
    .filter((s) => s.estado === "programada")
    .map((s) => ({ ...s, desde: new Date(s.inicio).getTime(), hasta: new Date(s.fin).getTime() }))
    .sort((a, b) => a.desde - b.desde);
  const choques = new Map<string, Choque>();
  const anotar = (id: string, clave: keyof Choque, otro: string) => {
    const choque = choques.get(id) ?? { cancha: [], responsable: [] };
    choque[clave].push(otro);
    choques.set(id, choque);
  };
  for (let i = 0; i < activas.length; i++) {
    for (let j = i + 1; j < activas.length && activas[j].desde < activas[i].hasta; j++) {
      const a = activas[i];
      const b = activas[j];
      if (a.cancha_id === b.cancha_id) {
        anotar(a.id, "cancha", b.id);
        anotar(b.id, "cancha", a.id);
      }
      if (a.entrenador_id === b.entrenador_id) {
        anotar(a.id, "responsable", b.id);
        anotar(b.id, "responsable", a.id);
      }
    }
  }
  return choques;
}
