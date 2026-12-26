// Números en formato E.164 (+593991234567). Un número local ecuatoriano
// (09…) se convierte con el prefijo del país; cualquier otro necesita «+».
// Los móviles de México se guardan sin el «1» antiguo tras +52: WhatsApp los
// envía como +521 y diez dígitos, y el portal suele recibirlos como +52 y diez.
// Sin esta forma única, el código de vínculo nunca coincidía (D040).

export const patronE164 = /^\+[1-9]\d{7,14}$/;

export function normalizarTelefono(valor: string): string | null {
  const limpio = valor.trim().replace(/[\s().-]/g, "");
  if (limpio === "") return null;
  let numero: string;
  if (/^\+\d+$/.test(limpio)) numero = limpio;
  else if (/^00\d+$/.test(limpio)) numero = `+${limpio.slice(2)}`;
  else if (/^0\d{9}$/.test(limpio)) numero = `+593${limpio.slice(1)}`;
  else if (/^593\d{9}$/.test(limpio)) numero = `+${limpio}`;
  else return null;
  const mexico = /^\+521(\d{10})$/.exec(numero);
  if (mexico) numero = `+52${mexico[1]}`;
  return patronE164.test(numero) ? numero : null;
}

// El webhook trae el número sin «+».
export function desdeMeta(valor: string): string | null {
  return /^\d{8,15}$/.test(valor) ? normalizarTelefono(`+${valor}`) : null;
}

export function paraMeta(e164: string): string {
  return e164.replace(/^\+/, "");
}

// Para listados y registros: muestra el prefijo y los dos últimos dígitos.
export function enmascarar(e164: string): string {
  if (!patronE164.test(e164)) return "número no válido";
  return `${e164.slice(0, 4)} ••• ${e164.slice(-2)}`;
}

// Lista de destinatarios de prueba autorizados (variable del servidor,
// separada por comas). Las entradas no válidas se ignoran.
export function listaAutorizada(valor: string | undefined): string[] {
  if (!valor) return [];
  return [...new Set(valor.split(",").map((v) => normalizarTelefono(v)).filter((v): v is string => v !== null))];
}
