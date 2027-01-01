import { appendFile } from "node:fs/promises";
import nodemailer from "nodemailer";
import type { Transporte } from "./config";
import type { Mensaje } from "./plantillas";

// enviado: el proveedor lo aceptó. reintentar: fallo pasajero. pausar: la clave o el tope; afecta a todos.
// fallido: esa dirección no se puede, o no se sabe si llegó.
export type Resultado = { resultado: "enviado" } | { resultado: "reintentar" | "pausar" | "fallido"; motivo: string };
export type Entregar = (destino: string, mensaje: Mensaje) => Promise<Resultado>;

const incierto = "Se cortó la conexión y no sabemos si llegó.";

export function resultadoGmail(error: { code?: string; command?: string; responseCode?: number; response?: string }): Resultado {
  const respuesta = error.response ?? "";
  if (error.code === "EAUTH" || error.responseCode === 534 || error.responseCode === 535)
    return { resultado: "pausar", motivo: "Gmail no acepta la cuenta o la clave. Revisa GMAIL_USUARIO y GMAIL_CLAVE_APP en Vercel." };
  if (/\b(5\.4\.5|4\.7\.\d+|4\.2\.1)\b/.test(respuesta) || error.responseCode === 421 || error.responseCode === 454)
    return { resultado: "pausar", motivo: "Gmail llegó a su tope de envíos. Se reanuda solo." };
  if (error.responseCode && error.responseCode >= 500) return { resultado: "fallido", motivo: "El servidor rechazó esa dirección. Revisa que esté bien escrita." };
  if (error.responseCode && error.responseCode >= 400) return { resultado: "reintentar", motivo: "Gmail pidió esperar un momento." };
  if (error.code === "EENVELOPE") return { resultado: "fallido", motivo: "La dirección no es válida." };
  if (error.command === "CONN" || error.code === "EDNS" || error.code === "ECONNECTION") return { resultado: "reintentar", motivo: "No hubo conexión con Gmail." };
  return { resultado: "fallido", motivo: incierto };
}

export function resultadoResend(estado: number, cuerpo: { name?: string } | null): Resultado {
  if (estado >= 200 && estado < 300) return { resultado: "enviado" };
  if (estado === 401 || estado === 403) return { resultado: "pausar", motivo: "Resend no acepta la clave o el dominio todavía no está comprobado." };
  if (estado === 429) return cuerpo?.name?.includes("quota") ? { resultado: "pausar", motivo: "Resend llegó a su tope de envíos. Se reanuda solo." } : { resultado: "reintentar", motivo: "Resend pidió esperar un momento." };
  if (estado >= 500) return { resultado: "reintentar", motivo: "Resend no está disponible." };
  return { resultado: "fallido", motivo: "Resend rechazó esa dirección. Revisa que esté bien escrita." };
}

// Abre la conexión una vez por tanda y la cierra al terminar.
export function abrirTransporte(t: Transporte): { entregar: Entregar; cerrar: () => void } {
  if (t.tipo === "prueba") {
    return {
      entregar: async (destino, mensaje) => {
        if (destino.startsWith("falla")) return { resultado: "fallido", motivo: "El servidor rechazó esa dirección. Revisa que esté bien escrita." };
        await appendFile(t.archivo, `${JSON.stringify({ destino, ...mensaje })}\n`);
        return { resultado: "enviado" };
      },
      cerrar: () => {},
    };
  }
  if (t.tipo === "gmail") {
    const conexion = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      pool: true,
      maxConnections: 1,
      auth: { user: t.usuario, pass: t.clave },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    return {
      entregar: async (destino, mensaje) => {
        try {
          await conexion.sendMail({ from: t.remitente, to: destino, subject: mensaje.asunto, html: mensaje.html, text: mensaje.texto, headers: { "Auto-Submitted": "auto-generated" } });
          return { resultado: "enviado" };
        } catch (e) {
          return resultadoGmail(e as Parameters<typeof resultadoGmail>[0]);
        }
      },
      cerrar: () => conexion.close(),
    };
  }
  return {
    entregar: async (destino, mensaje) => {
      try {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${t.clave}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: t.remitente, to: [destino], subject: mensaje.asunto, html: mensaje.html, text: mensaje.texto, ...(t.responder ? { reply_to: t.responder } : {}) }),
          signal: AbortSignal.timeout(20_000),
        });
        return resultadoResend(r.status, (await r.json().catch(() => null)) as { name?: string } | null);
      } catch {
        return { resultado: "fallido", motivo: incierto };
      }
    },
    cerrar: () => {},
  };
}
