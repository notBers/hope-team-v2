// Qué transporte entrega los correos y desde qué dirección. Lógica pura para probarla aparte.

type Entorno = Record<string, string | undefined>;

export type Transporte =
  | { tipo: "gmail"; nombre: string; usuario: string; clave: string; remitente: string; dia: number; mes: null }
  | { tipo: "resend"; nombre: string; clave: string; remitente: string; responder: string | null; dia: number; mes: number }
  | { tipo: "prueba"; nombre: string; archivo: string; remitente: string; dia: number; mes: null };

const correo = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const dominio = /^(?=.{4,190}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const limpio = (v: string | undefined) => (v ?? "").trim();

export const esDominio = (v: string) => dominio.test(v);

// Resend manda cuando su dominio ya está comprobado (RESEND_DOMINIO); mientras tanto sigue Gmail.
// Los topes quedan un poco por debajo de los del proveedor: 500 al día en Gmail; 100 al día y 3,000 al mes en Resend.
export function transporteDe(env: Entorno): Transporte | null {
  // El transporte de prueba escribe en un archivo y no existe en un servidor alojado.
  if (env.CORREO_ARCHIVO_PRUEBA && !env.VERCEL) return { tipo: "prueba", nombre: "Prueba", archivo: env.CORREO_ARCHIVO_PRUEBA, remitente: "Hope Team <prueba@hope.test>", dia: 400, mes: null };
  const usuario = limpio(env.GMAIL_USUARIO).toLowerCase();
  const clave = limpio(env.RESEND_API_KEY);
  const propio = limpio(env.RESEND_DOMINIO).toLowerCase();
  if (clave && dominio.test(propio))
    return { tipo: "resend", nombre: "Resend", clave, remitente: `Hope Team <hola@${propio}>`, responder: correo.test(usuario) ? usuario : null, dia: 95, mes: 2900 };
  // Google muestra la clave en cuatro grupos separados por espacios.
  const claveApp = (env.GMAIL_CLAVE_APP ?? "").replace(/\s+/g, "");
  if (correo.test(usuario) && claveApp) return { tipo: "gmail", nombre: "Gmail", usuario, clave: claveApp, remitente: `Hope Team <${usuario}>`, dia: 450, mes: null };
  return null;
}

// Dirección pública que va en los enlaces. Nunca sale de la petición: URL_APLICACION o, sin ella,
// el dominio de producción que declara Vercel.
export function direccionPublica(env: Entorno): string | null {
  const valor = limpio(env.URL_APLICACION) || (limpio(env.VERCEL_PROJECT_PRODUCTION_URL) && `https://${limpio(env.VERCEL_PROJECT_PRODUCTION_URL)}`);
  if (!valor) return null;
  try {
    const url = new URL(valor);
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && local))) return null;
    return url.origin;
  } catch {
    return null;
  }
}

// Sin transporte o sin dirección la aplicación funciona con enlaces a mano.
export function correoListo(env: Entorno): boolean {
  return transporteDe(env) !== null && direccionPublica(env) !== null;
}

// Clave de una operación de envío, para los formularios que también crean enlaces. Sin correo no ofrecen enviarlo.
export const claveDeCorreo = (env: Entorno): string | undefined => (correoListo(env) ? crypto.randomUUID() : undefined);
