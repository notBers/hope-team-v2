// Reglas del enlace de invitación y de la contraseña que elige la familia. La
// base repite las mismas comprobaciones al aceptar.

// 32 bytes aleatorios en base64url, sin relleno.
const formatoEnlace = /^[A-Za-z0-9_-]{43}$/;

export function enlaceConFormato(valor: unknown): valor is string {
  return typeof valor === "string" && formatoEnlace.test(valor);
}

export const minimoContrasena = 8;
// bcrypt solo usa los primeros 72 bytes.
export const maximoBytesContrasena = 72;

export type ErroresContrasena = { password?: string; confirmacion?: string; formulario?: string };

export function validarContrasenaNueva(form: FormData): { datos: { password: string } } | { errores: ErroresContrasena } {
  const password = String(form.get("password") ?? "");
  const confirmacion = String(form.get("confirmacion") ?? "");
  const errores: ErroresContrasena = {};
  if (password.length < minimoContrasena) errores.password = `Usa al menos ${minimoContrasena} caracteres.`;
  else if (new TextEncoder().encode(password).length > maximoBytesContrasena) errores.password = "Usa una contraseña más corta.";
  if (!errores.password && confirmacion !== password) errores.confirmacion = "Las contraseñas no coinciden.";
  return Object.keys(errores).length > 0 ? { errores } : { datos: { password } };
}

export type EstadoInvitacion = "vigente" | "usada" | "caducada" | "cancelada";

// Igual que privado.estado_invitacion en la base.
export function estadoInvitacion(
  i: { usada_en: string | null; cancelada_en: string | null; caduca_en: string },
  ahora: Date = new Date(),
): EstadoInvitacion {
  if (i.cancelada_en) return "cancelada";
  if (i.usada_en) return "usada";
  if (new Date(i.caduca_en) <= ahora) return "caducada";
  return "vigente";
}

export const etiquetaInvitacion: Record<EstadoInvitacion, string> = {
  vigente: "Pendiente",
  usada: "Aceptada",
  caducada: "Caducada",
  cancelada: "Cancelada",
};
