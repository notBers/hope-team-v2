import { describe, expect, it } from "vitest";
import { crearAdaptadorSimulado, type AdaptadorEnvio, type EnvioTomado } from "./adaptador";
import { describirLote, procesarLote, type LlamadaCola } from "./procesar";

function envio(n: number): EnvioTomado {
  return { envio_id: `0000000${n}-0000-4000-8000-000000000000`, intento: 1, tipo: "aviso", familia: `Familia ${n}`, asunto: "Hola", contenido: "Texto" };
}

function colaDePrueba(envios: EnvioTomado[], fallaCierre = false) {
  const cierres: { id: string; enviado: boolean; detalle: string }[] = [];
  const cola: LlamadaCola = {
    async tomar() {
      return { data: envios, error: null };
    },
    async completar(e, enviado, detalle) {
      cierres.push({ id: e.envio_id, enviado, detalle });
      return { error: fallaCierre ? { message: "sin conexión" } : null };
    },
  };
  return { cola, cierres };
}

describe("procesar un lote", () => {
  it("cierra cada envío tomado una sola vez con el resultado del canal simulado", async () => {
    const { cola, cierres } = colaDePrueba([envio(1), envio(2)]);
    const r = await procesarLote(cola, crearAdaptadorSimulado(), 10);
    expect(r).toEqual({ tomados: 2, enviados: 2, fallidos: 0, sinCerrar: 0 });
    expect(cierres.map((c) => [c.id, c.enviado])).toEqual([
      [envio(1).envio_id, true],
      [envio(2).envio_id, true],
    ]);
  });

  it("un fallo simulado cierra los intentos como fallidos", async () => {
    const { cola, cierres } = colaDePrueba([envio(1)]);
    const r = await procesarLote(cola, crearAdaptadorSimulado({ fallar: true }), 10);
    expect(r).toEqual({ tomados: 1, enviados: 0, fallidos: 1, sinCerrar: 0 });
    expect(cierres[0]).toMatchObject({ enviado: false, detalle: "Fallo simulado del canal." });
    expect(describirLote(r)).toBe("Se procesaron 1 envío, 0 entregados, 1 con fallo, queda para reintento.");
  });

  it("si el canal lanza un error, el intento se cierra como fallido", async () => {
    const roto: AdaptadorEnvio = {
      canal: "simulado",
      async enviar() {
        throw new Error("tiempo agotado");
      },
    };
    const { cola, cierres } = colaDePrueba([envio(1)]);
    const r = await procesarLote(cola, roto, 10);
    expect(r.fallidos).toBe(1);
    expect(cierres[0].detalle).toBe("Error del canal: tiempo agotado");
  });

  it("un cierre que no llega se cuenta aparte: el intento vencerá y volverá a la cola", async () => {
    const { cola } = colaDePrueba([envio(1)], true);
    expect(await procesarLote(cola, crearAdaptadorSimulado(), 10)).toEqual({ tomados: 1, enviados: 0, fallidos: 0, sinCerrar: 1 });
  });

  it("una cola vacía o en pausa no llama al canal", async () => {
    let llamadas = 0;
    const contador: AdaptadorEnvio = {
      canal: "simulado",
      async enviar() {
        llamadas += 1;
        return { enviado: true, detalle: "" };
      },
    };
    const { cola } = colaDePrueba([]);
    const r = await procesarLote(cola, contador, 10);
    expect(llamadas).toBe(0);
    expect(describirLote(r)).toBe("No había envíos pendientes por procesar.");
  });

  it("propaga el error de la base al tomar envíos", async () => {
    const cola: LlamadaCola = {
      async tomar() {
        return { data: null, error: { message: "Esta cuenta no tiene permisos de administración.", code: "42501" } };
      },
      async completar() {
        return { error: null };
      },
    };
    await expect(procesarLote(cola, crearAdaptadorSimulado(), 10)).rejects.toMatchObject({ code: "42501" });
  });
});
