import type { AdaptadorEnvio, EnvioTomado } from "./adaptador";

// Un lote de la cola: la base entrega los envíos pendientes (ninguno si la cola
// está en pausa) y abre un intento por cada uno; el adaptador intenta
// entregarlos y cada intento se cierra con su resultado. Si el adaptador lanza
// un error, el intento se cierra como fallido y vuelve a la cola.

type Fallo = { message: string; code?: string } | null;

export type LlamadaCola = {
  tomar(limite: number): Promise<{ data: EnvioTomado[] | null; error: Fallo }>;
  completar(envio: EnvioTomado, enviado: boolean, detalle: string): Promise<{ error: Fallo }>;
};

export type ResumenLote = { tomados: number; enviados: number; fallidos: number; sinCerrar: number };

export async function procesarLote(cola: LlamadaCola, adaptador: AdaptadorEnvio, limite: number): Promise<ResumenLote> {
  const { data, error } = await cola.tomar(limite);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  const resumen: ResumenLote = { tomados: data?.length ?? 0, enviados: 0, fallidos: 0, sinCerrar: 0 };
  for (const envio of data ?? []) {
    let resultado;
    try {
      resultado = await adaptador.enviar(envio);
    } catch (e) {
      resultado = { enviado: false as const, detalle: `Error del canal: ${e instanceof Error ? e.message : "desconocido"}`.slice(0, 300) };
    }
    const cierre = await cola.completar(envio, resultado.enviado, resultado.detalle);
    // Un cierre que no llega deja el intento abierto: vence y vuelve a la cola.
    if (cierre.error) resumen.sinCerrar += 1;
    else if (resultado.enviado) resumen.enviados += 1;
    else resumen.fallidos += 1;
  }
  return resumen;
}

export function describirLote(r: ResumenLote): string {
  if (r.tomados === 0) return "No había envíos pendientes por procesar.";
  const partes = [`Se procesaron ${r.tomados} ${r.tomados === 1 ? "envío" : "envíos"}`];
  partes.push(`${r.enviados} ${r.enviados === 1 ? "entregado" : "entregados"}`);
  if (r.fallidos > 0) partes.push(`${r.fallidos} con fallo, ${r.fallidos === 1 ? "queda" : "quedan"} para reintento`);
  if (r.sinCerrar > 0) partes.push(`${r.sinCerrar} sin confirmar`);
  return `${partes.join(", ")}.`;
}
