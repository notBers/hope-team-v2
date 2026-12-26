export type Credenciales = { email: string; password: string };
export type ErroresAcceso = { email?: string; password?: string; formulario?: string };

const emailCompleto = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validarCredenciales(form: FormData): { datos: Credenciales } | { errores: ErroresAcceso } {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const errores: ErroresAcceso = {};
  if (!emailCompleto.test(email)) errores.email = "Escribe una dirección de correo completa.";
  if (password.length === 0) errores.password = "Escribe tu contraseña.";
  return Object.keys(errores).length > 0 ? { errores } : { datos: { email, password } };
}

export const destinoPredeterminado = "/familia/inicio";
export const destinoAdministracion = "/admin/alumnos";

// Solo se admiten rutas internas del espacio familiar para evitar redirecciones abiertas.
export function destinoSeguro(valor: unknown): string {
  if (typeof valor !== "string") return destinoPredeterminado;
  if (!/^\/familia(\/[A-Za-z0-9-]*)*$/.test(valor)) return destinoPredeterminado;
  return valor;
}

// Igual para el espacio administrativo; la propia página de acceso no es un destino.
export function destinoAdministracionSeguro(valor: unknown): string {
  if (typeof valor !== "string") return destinoAdministracion;
  if (!/^\/admin(\/[A-Za-z0-9-]+)*$/.test(valor) || /^\/admin\/acceso(\/|$)/.test(valor)) return destinoAdministracion;
  return valor;
}

export const destinoEntrenador = "/entrenador/calendario";

// Igual para el espacio de responsables de actividades.
export function destinoEntrenadorSeguro(valor: unknown): string {
  if (typeof valor !== "string") return destinoEntrenador;
  if (!/^\/entrenador(\/[A-Za-z0-9-]+)+$/.test(valor) || /^\/entrenador\/acceso(\/|$)/.test(valor)) return destinoEntrenador;
  return valor;
}

export const mensajeSinPermisoEntrenador =
  "Esta cuenta no tiene acceso como responsable de actividades. Si eres familia, entra por el acceso de familias.";

export const mensajeSinPermisoAdministracion =
  "Esta cuenta no tiene acceso a la administración. Si eres familia, entra por el acceso de familias.";

export const mensajeAccesoFallido =
  "No pudimos iniciar sesión con esos datos. Revisa el correo y la contraseña, o pide ayuda a la administración del club.";
