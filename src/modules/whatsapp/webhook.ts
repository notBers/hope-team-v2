// Verificación y lectura del webhook de WhatsApp. La firma se comprueba sobre
// el cuerpo crudo, antes de interpretar el JSON.

import { createHmac, timingSafeEqual } from "node:crypto";
import { desdeMeta } from "./telefono";

export function firmaValida(secreto: string | null, cuerpoCrudo: string, cabecera: string | null): boolean {
  if (!secreto || !cabecera) return false;
  const recibida = /^sha256=([0-9a-f]{64})$/.exec(cabecera.trim())?.[1];
  if (!recibida) return false;
  const esperada = createHmac("sha256", secreto).update(cuerpoCrudo, "utf8").digest();
  return timingSafeEqual(esperada, Buffer.from(recibida, "hex"));
}

export function firmar(secreto: string, cuerpoCrudo: string): string {
  return `sha256=${createHmac("sha256", secreto).update(cuerpoCrudo, "utf8").digest("hex")}`;
}

// GET de verificación: devuelve el desafío si el token coincide.
export function verificarSuscripcion(parametros: URLSearchParams, verifyToken: string | null): string | null {
  if (!verifyToken) return null;
  const modo = parametros.get("hub.mode");
  const token = parametros.get("hub.verify_token") ?? "";
  const desafio = parametros.get("hub.challenge");
  if (modo !== "subscribe" || !desafio || !/^[\w-]{1,200}$/.test(desafio)) return null;
  const a = Buffer.from(token);
  const b = Buffer.from(verifyToken);
  return a.length === b.length && timingSafeEqual(a, b) ? desafio : null;
}

export type EntradaWebhook = {
  wamid: string;
  telefono: string;
  tipo: string;
  texto: string | null;
  respuestaId: string | null;
  ocurrido: Date;
};

export type EstadoWebhook = {
  wamid: string;
  estado: "sent" | "delivered" | "read" | "failed";
  ocurrido: Date;
  envio: string | null;
  facturable: boolean | null;
  categoria: string | null;
  codigoError: string | null;
};

export type LecturaWebhook = { entradas: EntradaWebhook[]; estados: EstadoWebhook[]; ignorados: number };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function instante(segundos: unknown): Date {
  const n = Number(segundos);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
}

// Lee entradas y estados. Ignora otros números del club y campos que no son
// de mensajería. No sigue enlaces ni descarga adjuntos.
export function leerWebhook(cuerpo: unknown, phoneNumberId: string | null): LecturaWebhook {
  const resultado: LecturaWebhook = { entradas: [], estados: [], ignorados: 0 };
  const datos = cuerpo as { object?: string; entry?: { changes?: { field?: string; value?: Record<string, unknown> }[] }[] };
  if (datos?.object !== "whatsapp_business_account" || !Array.isArray(datos.entry)) return resultado;
  for (const entrada of datos.entry) {
    for (const cambio of entrada.changes ?? []) {
      const valor = cambio.value ?? {};
      const metadatos = valor.metadata as { phone_number_id?: string } | undefined;
      if (cambio.field !== "messages" || !phoneNumberId || metadatos?.phone_number_id !== phoneNumberId) {
        resultado.ignorados += 1;
        continue;
      }
      for (const m of (valor.messages ?? []) as Record<string, unknown>[]) {
        const telefono = typeof m.from === "string" ? desdeMeta(m.from) : null;
        if (!telefono || typeof m.id !== "string") {
          resultado.ignorados += 1;
          continue;
        }
        const tipo = typeof m.type === "string" ? m.type : "desconocido";
        let texto: string | null = null;
        let respuestaId: string | null = null;
        if (tipo === "text") texto = String((m.text as { body?: string })?.body ?? "").slice(0, 1000);
        if (tipo === "interactive") {
          const i = m.interactive as { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
          const r = i?.button_reply ?? i?.list_reply;
          respuestaId = r?.id ? String(r.id).slice(0, 200) : null;
          texto = r?.title ? String(r.title).slice(0, 200) : null;
        }
        if (tipo === "button") {
          const b = m.button as { payload?: string; text?: string };
          respuestaId = b?.payload ? String(b.payload).slice(0, 200) : null;
          texto = b?.text ? String(b.text).slice(0, 200) : null;
        }
        resultado.entradas.push({ wamid: m.id.slice(0, 200), telefono, tipo: tipo.slice(0, 40), texto, respuestaId, ocurrido: instante(m.timestamp) });
      }
      for (const s of (valor.statuses ?? []) as Record<string, unknown>[]) {
        const estado = s.status;
        if (typeof s.id !== "string" || (estado !== "sent" && estado !== "delivered" && estado !== "read" && estado !== "failed")) {
          resultado.ignorados += 1;
          continue;
        }
        const referencia = typeof s.biz_opaque_callback_data === "string" ? s.biz_opaque_callback_data : "";
        const envio = /^envio:([0-9a-f-]{36}):\d+$/.exec(referencia)?.[1] ?? null;
        const precio = s.pricing as { billable?: boolean; category?: string } | undefined;
        const errores = s.errors as { code?: number }[] | undefined;
        resultado.estados.push({
          wamid: s.id.slice(0, 200),
          estado,
          ocurrido: instante(s.timestamp),
          envio: envio && uuid.test(envio) ? envio : null,
          facturable: typeof precio?.billable === "boolean" ? precio.billable : null,
          categoria: typeof precio?.category === "string" ? precio.category.slice(0, 40) : null,
          codigoError: errores?.[0]?.code !== undefined ? String(errores[0].code).slice(0, 40) : null,
        });
      }
    }
  }
  return resultado;
}
