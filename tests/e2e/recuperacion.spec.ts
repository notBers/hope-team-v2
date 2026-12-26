import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

// T027 D: recuperación de contraseña con el correo capturado por Mailpit (Supabase
// local). Cuentas ficticias propias de la prueba; las del seed no se tocan.
const baseDatos = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (orden: string) => execFileSync("psql", [baseDatos, "-v", "ON_ERROR_STOP=1", "-qAtc", orden]).toString().trim();
const mailpit = "http://127.0.0.1:54324";
const uniforme = "Si ese correo tiene una cuenta en el club, te llegará un enlace";

process.loadEnvFile(".env.local");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, opciones);

async function familiaNueva() {
  const email = `recuperar-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email, password: "contrasena-inicial-1", email_confirm: true });
  const id = randomUUID();
  await servicio.from("familias").insert({ id, nombre: `Familia Recupera ${Date.now().toString(36)}` });
  await servicio.from("familia_miembros").insert({ familia_id: id, user_id: usuario.data.user!.id });
  return email;
}

// Último enlace de recuperación enviado a ese correo.
async function enlaceDe(email: string): Promise<string> {
  let enlace: string | null = null;
  await expect(async () => {
    const lista = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    expect(lista.messages.length).toBeGreaterThan(0);
    const mensaje = await (await fetch(`${mailpit}/api/v1/message/${lista.messages[0].ID}`)).json();
    enlace = /href="([^"]+)"/.exec(mensaje.HTML)![1].replaceAll("&amp;", "&");
  }).toPass({ timeout: 15_000 });
  return enlace!;
}

async function pedirEnlace(page: Page, email: string) {
  await page.goto("/acceso");
  await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Recuperar contraseña");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByRole("status")).toContainText(uniforme);
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

test("una familia recupera su contraseña y vuelve a su cuenta; el enlace no sirve dos veces", async ({ page, browser }, testInfo) => {
  const email = await familiaNueva();
  await pedirEnlace(page, email);
  await captura(page, testInfo, "01-solicitud-enviada.png");
  const enlace = await enlaceDe(email);
  // El enlace vuelve al origen permitido, nunca a otro sitio.
  expect(new URL(enlace).origin).toBe(new URL(page.url()).origin);
  expect(new URL(enlace).pathname).toBe("/auth/confirmar");

  // Se abre en otro navegador, como quien lee el correo en el teléfono.
  const otro = await browser.newContext();
  const telefono = await otro.newPage();
  await telefono.goto(enlace);
  await expect(telefono).toHaveURL(/\/recuperar\/nueva$/);
  await expect(telefono.getByRole("heading", { level: 1 })).toHaveText("Elige una contraseña nueva");
  await expect(telefono.getByText(`Es para la cuenta ${email}.`)).toBeVisible();
  // Errores antes de guardar: corta y distinta.
  const formulario = telefono.getByRole("form", { name: "Elegir contraseña" });
  await formulario.getByLabel("Contraseña nueva").fill("corta");
  await formulario.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(formulario.getByText("Usa al menos 8 caracteres.")).toBeVisible();
  await expect(formulario.getByLabel("Contraseña nueva")).toHaveAttribute("aria-invalid", "true");
  await formulario.getByLabel("Contraseña nueva").fill("una frase nueva 2027");
  await formulario.getByLabel("Repite la contraseña").fill("una frase distinta");
  await formulario.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(formulario.getByText("Las dos contraseñas no coinciden.")).toBeVisible();
  await captura(telefono, testInfo, "02-contrasena-errores.png");
  await formulario.getByLabel("Contraseña nueva").fill("una frase nueva 2027");
  await formulario.getByLabel("Repite la contraseña").fill("una frase nueva 2027");
  await formulario.getByRole("button", { name: "Guardar contraseña" }).click();
  // Regreso a la aplicación: el inicio de su cuenta familiar.
  await expect(telefono).toHaveURL(/\/familia\/inicio\?contrasena=nueva$/);
  await expect(telefono.getByRole("heading", { level: 1 })).toHaveText(/^Hola,/);
  await expect(telefono.getByRole("status").filter({ hasText: "Tu contraseña nueva quedó guardada." })).toBeVisible();
  await captura(telefono, testInfo, "04-regreso-a-la-cuenta.png");
  await otro.close();

  // El mismo enlace ya no sirve.
  await page.goto(enlace);
  await expect(page).toHaveURL(/\/recuperar\?enlace=invalido$/);
  await expect(page.locator(".form-alert")).toHaveText("Ese enlace ya se usó o venció. Pide uno nuevo y ábrelo en la siguiente hora.");
  await captura(page, testInfo, "03-enlace-usado.png");

  // La contraseña anterior ya no entra y la nueva sí.
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill("contrasena-inicial-1");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.locator(".form-alert")).toContainText("No pudimos iniciar sesión");
  await page.getByLabel("Contraseña").fill("una frase nueva 2027");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
});

test("la respuesta es la misma para un correo sin cuenta, y no se envía nada", async ({ page }) => {
  const email = `nadie-${randomUUID()}@ejemplo.test`;
  await pedirEnlace(page, email);
  await page.waitForTimeout(1500);
  const lista = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
  expect(lista.messages).toHaveLength(0);
  // Un correo incompleto sí se corrige en el formulario.
  await page.goto("/recuperar");
  await page.getByLabel("Correo electrónico").fill("nombre@");
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByText("Escribe una dirección de correo completa.")).toBeVisible();
});

test("un enlace vencido o manipulado lleva a pedir otro, y la pantalla nueva no se abre con una sesión normal", async ({ page }) => {
  const email = await familiaNueva();
  await pedirEnlace(page, email);
  const enlace = await enlaceDe(email);
  // Vence una hora después de enviarlo.
  sql(`update auth.users set recovery_sent_at = now() - interval '2 hours' where email = '${email}'`);
  await page.goto(enlace);
  await expect(page).toHaveURL(/\/recuperar\?enlace=invalido$/);
  await page.goto("/auth/confirmar?token_hash=inventado-123456&type=recovery");
  await expect(page).toHaveURL(/\/recuperar\?enlace=invalido$/);
  await page.goto("/auth/confirmar?token_hash=x&type=signup&next=https://ejemplo.test");
  await expect(page).toHaveURL(/\/recuperar\?enlace=invalido$/);

  // Con la sesión de un inicio normal no se puede cambiar la contraseña sin la actual.
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill("contrasena-inicial-1");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  await page.goto("/recuperar/nueva");
  await expect(page).toHaveURL(/\/recuperar\?enlace=invalido$/);
});

test("administración y responsables también recuperan desde su acceso y vuelven a su espacio", async ({ page }) => {
  const email = `recuperar-admin-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email, password: "contrasena-inicial-1", email_confirm: true });
  sql(`insert into public.administradores (user_id) values ('${usuario.data.user!.id}')`);
  for (const acceso of ["/admin/acceso", "/entrenador/acceso"]) {
    await page.goto(acceso);
    await expect(page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toHaveAttribute("href", "/recuperar");
  }
  await page.goto("/recuperar");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByRole("status")).toContainText(uniforme);
  await page.goto(await enlaceDe(email));
  await page.getByLabel("Contraseña nueva").fill("personal del club 2027");
  await page.getByLabel("Repite la contraseña").fill("personal del club 2027");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos\?contrasena=nueva$/);
  await expect(page.getByRole("status").filter({ hasText: "Tu contraseña nueva quedó guardada." })).toBeVisible();
  sql(`delete from public.administradores where user_id = '${usuario.data.user!.id}'`);
});
