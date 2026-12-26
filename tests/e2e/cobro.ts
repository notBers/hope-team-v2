import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, type Locator, type Page } from "@playwright/test";

// Pasos de cobro de T027 (PR B) para los recorridos que antes enviaban un
// comprobante sin reparto y lo validaban y aplicaban en dos pasos.

export type Reparto =
  | { modo: "cargos"; cargos: [concepto: string | RegExp, importe: string][]; aFavor?: boolean }
  | { modo: "anticipo" }
  | { modo: "ayuda" };

const etiquetaModo = { cargos: "Elijo qué pago", anticipo: "Déjalo como saldo a favor", ayuda: "No sé cómo repartirlo" } as const;

// La familia envía un comprobante desde su página de envío. Con `cargos`, marca
// cada cargo cuyo texto contiene el concepto y escribe el importe; con `aFavor`
// deja lo que sobra como saldo a favor.
export async function enviarComprobante(
  page: Page,
  d: { importe: string; referencia?: string; archivo: { name: string; mimeType: string; buffer: Buffer }; reparto: Reparto; familia?: string; fecha?: string },
) {
  await page.goto(d.familia ? `/familia/pagos/enviar?familia=${d.familia}` : "/familia/pagos/enviar");
  const envio = page.getByRole("form", { name: "Enviar comprobante" });
  await envio.getByLabel("Importe transferido (USD)").fill(d.importe);
  if (d.fecha) await envio.getByLabel("Fecha de la transferencia").fill(d.fecha);
  if (d.referencia) await envio.getByLabel("Número de transacción").fill(d.referencia);
  await page.locator("#envio-archivo").setInputFiles(d.archivo);
  await envio.getByLabel(etiquetaModo[d.reparto.modo]).check();
  if (d.reparto.modo === "cargos") {
    for (const [concepto, importe] of d.reparto.cargos) {
      const item = envio.getByRole("listitem").filter({ hasText: concepto });
      await item.getByRole("checkbox").check();
      await item.getByLabel("Pagar", { exact: true }).fill(importe);
    }
    if (d.reparto.aFavor) await envio.getByRole("button", { name: /^Dejar .* a favor$/ }).click();
  }
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  return envio;
}

export async function esperarEnvio(page: Page) {
  await expect(page.getByRole("status").filter({ hasText: "Comprobante enviado" })).toHaveText(/Comprobante enviado/);
}

// Con una sola cuenta del tipo del medio viene elegida; otras pruebas crean
// más, así que se elige la indicada o la primera.
export async function elegirCuenta(formulario: Locator, nombre?: string) {
  const cuenta = formulario.getByLabel("Cuenta donde entró");
  if (nombre) return void (await cuenta.selectOption({ label: nombre }));
  if ((await cuenta.inputValue()) !== "") return;
  // Las cuentas de los datos de prueba del club, nunca las que crean otras pruebas
  // para medir saldos.
  const propias = await cuenta.locator("option").filter({ hasText: /^(Banco del club|Caja .*)$/ }).allTextContents();
  await cuenta.selectOption(propias.length > 0 ? { label: propias[0] } : { index: 1 });
}

// La administración revisa en la página del pago y confirma de una vez. Las
// líneas cambian lo aprobado por destino (texto del destino → importe).
export async function validarComprobante(
  page: Page,
  d: { recibido?: string; lineas?: [destino: string | RegExp, importe: string][]; credito?: string; explicacion?: string; motivoCoincidencia?: string; cuenta?: string } = {},
) {
  const revision = page.getByRole("form", { name: "Revisar comprobante" });
  if (d.recibido) await revision.getByLabel("Importe que llegó al banco (USD)").fill(d.recibido);
  for (const [destino, importe] of d.lineas ?? []) {
    await revision.getByRole("row").filter({ hasText: destino }).getByRole("textbox").fill(importe);
  }
  if (d.credito !== undefined) await revision.getByLabel("Saldo a favor").fill(d.credito);
  if (d.explicacion) await revision.getByLabel(/Explica el cambio a la familia|Mensaje para la familia/).fill(d.explicacion);
  if (d.motivoCoincidencia) await revision.getByLabel("Motivo para registrarlo como pago distinto").fill(d.motivoCoincidencia);
  await elegirCuenta(revision, d.cuenta);
  await revision.getByRole("button", { name: /^Validar y aplicar USD/ }).click();
  return revision;
}

export async function esperarValidacion(page: Page) {
  await expect(page.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toBeVisible();
}

// Pago recibido en oficina para preparar datos: el mismo cobro único que usa
// la pantalla, todo como saldo a favor y sin asiento, como hacía el registro
// anterior a T027 D. Devuelve el id del pago, igual que aquel.
export async function registrarPagoOficina(
  api: SupabaseClient,
  d: { familia: string; centavos: number; fecha: string; medio: string; referencia: string | null; clave: string },
) {
  const r = await api.rpc("admin_cobrar", {
    p_familia: d.familia,
    p_medio: d.medio,
    p_fecha: d.fecha,
    p_referencia: d.referencia,
    p_recibido_centavos: d.centavos,
    p_credito_centavos: d.centavos,
    p_lineas: [],
    p_cuenta: null,
    p_fecha_ingreso: null,
    p_motivo_sin_asiento: "Se registra en caja después",
    p_explicacion: null,
    p_nota: null,
    p_motivo_coincidencia: null,
    p_clave: d.clave,
  });
  return { data: (r.data as { pago_id?: string } | null)?.pago_id ?? null, error: r.error };
}
