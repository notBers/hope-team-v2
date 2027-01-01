import type { Page } from "@playwright/test";
import { expect, sql, test } from "./ayudas";

// El protocolo completo: la administración crea el enlace, la persona elige su contraseña,
// la olvida, pide otra y la cambia desde su propia cuenta.
test.describe.configure({ mode: "serial" });

const correo = "externa.prueba@correo.test";
const enlaceDe = async (page: Page, nombre: string) => new URL(await page.getByLabel(nombre, { exact: true }).inputValue()).pathname;

async function elegir(page: Page, contrasena: string) {
  await page.getByLabel(/^(Contraseña|Contraseña nueva)$/).fill(contrasena);
  await page.getByLabel(/^(Repite|Confirma)/).fill(contrasena);
  await page.locator("form button[type=submit]").click();
}

test("Ursu da de alta a un cliente externo y restablece su contraseña", async ({ como, browser, baseURL, viewport }, info) => {
  test.skip(info.project.name !== test.info().config.projects[0].name, "Un solo recorrido basta: crea la cuenta.");
  const ursu = await como("ursu");
  await ursu.goto("/admin/familias/nueva");
  await ursu.getByLabel("Nombre de la cuenta").fill("Elena Externa");
  await ursu.getByLabel("Correo").fill(correo);
  await ursu.getByLabel("Teléfono").fill("55 0000 0009");
  await expect(ursu.getByLabel(/Cliente externo/)).toBeChecked();
  await ursu.locator("main form button[type=submit]").first().click();
  await expect(ursu.getByRole("heading", { level: 1, name: "Elena Externa" })).toBeVisible();
  await expect(ursu.locator("main .status-tag", { hasText: "Cliente externo" })).toBeVisible();

  await ursu.goto("/admin/accesos?ver=sin_invitar");
  await ursu.getByRole("button", { name: "Crear enlace para Elena Externa" }).click();
  const alta = await enlaceDe(ursu, "Enlace de invitación");

  const contexto = await browser.newContext({ baseURL, viewport, locale: "es-MX" });
  const elena = await contexto.newPage();
  await elena.goto(alta);
  await elegir(elena, "sendero-largo-1");
  await elena.waitForURL(/\/portal\/inicio/);
  await expect(elena.getByRole("heading", { name: "Tu bici en el taller" })).toBeVisible();
  await expect(elena.getByRole("heading", { name: "Próximas salidas" })).toHaveCount(0);
  await expect(elena.locator('a[href="/portal/calendario"]')).toHaveCount(0);
  await expect(elena.locator('a[href="/portal/plan"]')).toHaveCount(0);

  // Olvidó su contraseña: Ursu crea otro enlace y la sesión anterior se cierra.
  await ursu.goto("/admin/accesos?ver=con_acceso");
  await ursu.getByRole("button", { name: `Cambiar contraseña de ${correo}` }).click();
  const cambio = await enlaceDe(ursu, "Enlace de contraseña");
  await elena.goto(cambio);
  await elegir(elena, "sendero-largo-2");
  await elena.waitForURL(/\/portal\/inicio\?contrasena=nueva/);
  await elena.goto(cambio);
  await expect(elena.locator("p.form-alert")).toContainText("ya se usó");

  // La cambia por su cuenta.
  await elena.goto("/contrasena");
  await elena.getByLabel("Contraseña actual").fill("equivocada-1");
  await elegir(elena, "sendero-largo-3");
  await expect(elena.getByText("Esa no es tu contraseña actual.")).toBeVisible();
  await elena.getByLabel("Contraseña actual").fill("sendero-largo-2");
  await elegir(elena, "sendero-largo-3");
  await elena.waitForURL(/\/portal\/inicio\?contrasena=nueva/);
  await contexto.close();
  expect(sql(`select externa from public.familias where nombre = 'Elena Externa'`)).toBe("t");
});

test("nadie se registra por su cuenta", async ({ request }) => {
  const respuesta = await request.get("/contrasena/enlace-inventado");
  expect(await respuesta.text()).toContain("No reconocemos este enlace");
});

test("la administración no entra a la vista de familia", async ({ como }) => {
  const page = await como("general");
  await page.goto("/portal/pagos");
  await expect(page).toHaveURL(/\/admin(\?|$)/);
});
