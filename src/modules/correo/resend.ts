// Alta y comprobación del dominio en Resend. Repetirla no crea otro: busca el que ya existe y vuelve a comprobarlo.

export type Registro = { record: string; name: string; type: string; value: string; status: string; priority?: number };
export type Dominio = { id: string; name: string; status: string; records: Registro[] };
type Respuesta = { error: string } | { dominio: Dominio };

export const textoEstadoDominio = (estado: string) =>
  estado === "verified" ? "Comprobado" : estado === "pending" ? "En revisión" : estado === "not_started" ? "Faltan los registros" : estado === "failed" || estado === "failure" ? "No encontró los registros" : estado;

export function textoRegistros(d: Dominio): string {
  return [`Registros DNS de ${d.name}`, ...d.records.map((r) => [r.type, r.name, r.value, r.priority === undefined ? null : `prioridad ${r.priority}`].filter((v) => v !== null).join(" | "))].join("\n");
}

export async function prepararDominio(clave: string, nombre: string, pedir: typeof fetch = fetch): Promise<Respuesta> {
  const api = async (ruta: string, metodo = "GET", cuerpo?: unknown) => {
    const r = await pedir(`https://api.resend.com${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json" },
      ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    return { estado: r.status, datos: (await r.json().catch(() => null)) as unknown };
  };
  try {
    const lista = await api("/domains");
    if (lista.estado === 401 || lista.estado === 403) return { error: "Resend no acepta esa clave. Créala con permiso «Full access»." };
    if (lista.estado !== 200) return { error: "Resend no respondió. Inténtalo en unos minutos." };
    const existente = (lista.datos as { data: { id: string; name: string }[] }).data.find((d) => d.name === nombre);
    if (!existente) {
      const creado = await api("/domains", "POST", { name: nombre });
      if (creado.estado >= 300) return { error: (creado.datos as { message?: string } | null)?.message ?? "Resend no aceptó el dominio." };
      return { dominio: creado.datos as Dominio };
    }
    await api(`/domains/${existente.id}/verify`, "POST");
    const detalle = await api(`/domains/${existente.id}`);
    if (detalle.estado !== 200) return { error: "Resend no respondió. Inténtalo en unos minutos." };
    return { dominio: detalle.datos as Dominio };
  } catch {
    return { error: "Resend no respondió. Inténtalo en unos minutos." };
  }
}
