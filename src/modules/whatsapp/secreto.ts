import { createHash, timingSafeEqual } from "node:crypto";

// Autoriza las llamadas del programador y de los scripts locales con
// `Authorization: Bearer <WA_PROGRAMADOR_SECRETO>`. Null si no está configurado.
export function autorizadoProgramador(cabecera: string | null, secreto = process.env.WA_PROGRAMADOR_SECRETO): boolean | null {
  if (!secreto || secreto.length < 32) return null;
  const recibido = /^Bearer (.+)$/.exec(cabecera ?? "")?.[1] ?? "";
  const a = createHash("sha256").update(recibido).digest();
  const b = createHash("sha256").update(secreto).digest();
  return timingSafeEqual(a, b);
}
