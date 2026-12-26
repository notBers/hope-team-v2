export type Credenciales = { email: string; password: string };
export type ErroresAcceso = { email?: string; password?: string; formulario?: string };
export type Espacio = "admin" | "entrenador" | "mecanico" | "portal";

const emailCompleto = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validarCredenciales(form: FormData): { datos: Credenciales } | { errores: ErroresAcceso } {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const errores: ErroresAcceso = {};
  if (!emailCompleto.test(email)) errores.email = "Escribe una dirección de correo completa.";
  if (password.length === 0) errores.password = "Escribe tu contraseña.";
  return Object.keys(errores).length > 0 ? { errores } : { datos: { email, password } };
}

export const inicioDe: Record<Espacio, string> = {
  admin: "/admin",
  entrenador: "/entrenador/calendario",
  mecanico: "/mecanico",
  portal: "/portal/inicio",
};

// Tras entrar, cada cuenta va a un espacio que su rol permite. Solo se admiten
// rutas internas de esos espacios: evita redirecciones abiertas y pantallas 404.
export function destinoSeguro(valor: unknown, espacios: Espacio[]): string {
  const inicio = inicioDe[espacios[0] ?? "portal"];
  if (typeof valor !== "string") return inicio;
  const m = /^\/(admin|entrenador|mecanico|portal)(\/[A-Za-z0-9-]+)*$/.exec(valor);
  return m && espacios.includes(m[1] as Espacio) ? valor : inicio;
}

export function siguienteValido(valor: unknown): string {
  return typeof valor === "string" && /^\/(admin|entrenador|mecanico|portal)(\/[A-Za-z0-9-]+)*$/.test(valor) ? valor : "";
}

export const mensajeAccesoFallido = "No pudimos iniciar sesión con esos datos. Revisa el correo y la contraseña, o pide ayuda a la administración.";
