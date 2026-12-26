// Canal de envío intercambiable. En el piloto solo existe el canal simulado:
// registra la entrega sin enviar nada fuera del sistema. Un canal real (correo
// o WhatsApp) necesita una autorización separada del equipo.

export type EnvioTomado = {
  envio_id: string;
  intento: number;
  tipo: "aviso" | "recordatorio";
  familia: string;
  asunto: string;
  contenido: string;
};

export type ResultadoEnvio = { enviado: true; detalle: string } | { enviado: false; detalle: string };

export interface AdaptadorEnvio {
  readonly canal: "simulado";
  enviar(envio: EnvioTomado): Promise<ResultadoEnvio>;
}

// `fallar` simula una caída del canal para todo el lote, para probar los reintentos.
export function crearAdaptadorSimulado({ fallar = false }: { fallar?: boolean } = {}): AdaptadorEnvio {
  return {
    canal: "simulado",
    async enviar(envio) {
      if (fallar) return { enviado: false, detalle: "Fallo simulado del canal." };
      return { enviado: true, detalle: `Entrega simulada ${envio.envio_id.slice(0, 8)}-${envio.intento}.` };
    },
  };
}
