// Recuperación de contraseña: validación pura, sin Supabase, para probarla aparte.

const emailCompleto = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const minimoContrasena = 8;
export const maximoContrasena = 72; // límite en bytes de bcrypt en Supabase Auth

export const mensajeSolicitud =
  "Si ese correo tiene una cuenta en el club, te llegará un enlace para elegir una contraseña nueva. Revisa también la carpeta de correo no deseado.";
export const mensajeEnlaceInvalido = "Ese enlace ya se usó o venció. Pide uno nuevo y ábrelo en la siguiente hora.";

export function leerCorreo(form: FormData): { email: string } | { error: string } {
  const email = String(form.get("email") ?? "").trim();
  return emailCompleto.test(email) && email.length <= 254 ? { email } : { error: "Escribe una dirección de correo completa." };
}

export type ErroresContrasena = { password?: string; confirmacion?: string };

export function leerNuevaContrasena(form: FormData): { password: string } | { errores: ErroresContrasena } {
  const password = String(form.get("password") ?? "");
  const confirmacion = String(form.get("confirmacion") ?? "");
  const errores: ErroresContrasena = {};
  if (password.length < minimoContrasena) errores.password = `Usa al menos ${minimoContrasena} caracteres.`;
  else if (password.length > maximoContrasena) errores.password = `Usa como máximo ${maximoContrasena} caracteres.`;
  else if (new TextEncoder().encode(password).length > maximoContrasena) errores.password = "Acorta la contraseña si usas emojis o caracteres especiales.";
  else if (password.trim().length === 0) errores.password = "La contraseña no puede ser solo espacios.";
  if (!errores.password && confirmacion !== password) errores.confirmacion = "Las dos contraseñas no coinciden.";
  return Object.keys(errores).length > 0 ? { errores } : { password };
}

// Origen al que vuelve el enlace del correo. En un entorno alojado es siempre
// URL_APLICACION; sin ella solo se acepta un servidor local. Nunca se usa un
// origen que llegue en la petición sin comprobarlo: Supabase además descarta
// cualquier destino que no esté en su lista de redirecciones.
export function origenPermitido(env: Record<string, string | undefined>, host: string | null, proto: string | null): string | null {
  const configurado = env.URL_APLICACION?.trim();
  if (configurado) {
    try {
      const url = new URL(configurado);
      if (url.username || url.password) return null;
      if (url.protocol !== "https:" && !(url.protocol === "http:" && esLocal(url.hostname))) return null;
      return url.origin;
    } catch {
      return null;
    }
  }
  if (!host) return null;
  const nombre = host.replace(/:\d+$/, "");
  if (!esLocal(nombre) || !/^[A-Za-z0-9.:[\]-]+$/.test(host)) return null;
  return `${proto === "https" ? "https" : "http"}://${host}`;
}

function esLocal(nombre: string) {
  return nombre === "127.0.0.1" || nombre === "localhost";
}

// Tras cambiar la contraseña se entra al espacio que corresponde a la cuenta.
export function destinoPorRol(rol: { administrador: boolean; entrenador: boolean }): string {
  if (rol.administrador) return "/admin/alumnos";
  if (rol.entrenador) return "/entrenador/calendario";
  return "/familia/inicio";
}
