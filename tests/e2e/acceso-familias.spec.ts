import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { cerrarSesion } from "./navegar";

// Datos sintéticos de supabase/seed.sql.
const password = "prueba-leones-2026";
const andrade = { email: "familia.andrade@ejemplo.test", familia: "Familia Andrade" };
const benitez = { email: "familia.benitez@ejemplo.test", familia: "Familia Benítez" };
const mateo = "a0000000-0000-4000-8000-0000000000a1";
const tomas = "b0000000-0000-4000-8000-0000000000a1";

async function ingresar(page: Page, email: string) {
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
}

async function sinDesbordeHorizontal(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test("sin sesión, las rutas familiares llevan al acceso sin mostrar alumnos", async ({ page }, testInfo) => {
  for (const ruta of ["/familia/inicio", `/familia/alumnos/${tomas}`]) {
    await page.goto(ruta);
    await expect(page).toHaveURL(new RegExp(`/acceso\\?siguiente=${encodeURIComponent(ruta).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(page.getByRole("heading", { name: "Acceso familias" })).toBeVisible();
    await expect(page.getByText(/Mateo|Lucía|Tomás/)).toHaveCount(0);
  }
  await sinDesbordeHorizontal(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath("acceso.png"), fullPage: true });
});

test("el acceso explica errores sin revelar si la cuenta existe", async ({ page }, testInfo) => {
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill("nombre@");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.getByText("Escribe una dirección de correo completa.")).toBeVisible();
  await expect(page.getByText("Escribe tu contraseña.")).toBeVisible();

  const mensaje = "No pudimos iniciar sesión con esos datos.";
  for (const email of [andrade.email, "nadie@ejemplo.test"]) {
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña").fill("incorrecta");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page.getByRole("alert").filter({ hasText: mensaje })).toBeVisible();
    await expect(page.getByLabel("Correo electrónico")).toHaveValue(email);
    await expect(page).toHaveURL(/\/acceso$/);
  }
  await page.screenshot({ path: testInfo.outputPath("acceso-error.png"), fullPage: true });
});

test("la familia Andrade ve solo a sus dos alumnos y no abre un detalle ajeno", async ({ page }, testInfo) => {
  await ingresar(page, andrade.email);
  await expect(page.getByRole("heading", { name: `Hola, ${andrade.familia}.` })).toBeVisible();
  const alumnos = page.getByRole("list", { name: "Alumnos" }).getByRole("listitem");
  await expect(alumnos).toHaveCount(2);
  await expect(alumnos.getByRole("heading")).toHaveText(["Lucía Andrade", "Mateo Andrade"]);
  await expect(page.getByText("Tomás")).toHaveCount(0);
  await sinDesbordeHorizontal(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath("inicio-andrade.png"), fullPage: true });

  await alumnos.filter({ hasText: "Mateo Andrade" }).getByRole("link", { name: "Ver alumno" }).click();
  await expect(page).toHaveURL(new RegExp(`/familia/alumnos/${mateo}$`));
  await expect(page.getByRole("heading", { name: "Mateo Andrade" })).toBeVisible();
  await expect(page.getByText("Sub 12 masculino", { exact: true })).toBeVisible();

  for (const ruta of [`/familia/alumnos/${tomas}`, "/familia/alumnos/no-es-un-id"]) {
    const respuesta = await page.goto(ruta);
    expect(respuesta?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Alumno no disponible" })).toBeVisible();
    await expect(page.getByText("Tomás")).toHaveCount(0);
  }
  await page.screenshot({ path: testInfo.outputPath("detalle-ajeno.png"), fullPage: true });

  process.loadEnvFile(".env.local");
  const otraSesion = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ingreso = await otraSesion.auth.signInWithPassword({ email: andrade.email, password });
  expect(ingreso.error).toBeNull();

  await cerrarSesion(page);
  expect((await otraSesion.auth.refreshSession()).error).toBeNull();
  await expect(page).toHaveURL(/\/acceso$/);
  await page.goto("/familia/inicio");
  await expect(page).toHaveURL(/\/acceso\?siguiente=/);
});

test("la familia Benítez ve solo a su alumno", async ({ page }) => {
  await ingresar(page, benitez.email);
  await expect(page.getByRole("heading", { name: `Hola, ${benitez.familia}.` })).toBeVisible();
  const alumnos = page.getByRole("list", { name: "Alumnos" }).getByRole("listitem");
  await expect(alumnos.getByRole("heading")).toHaveText(["Tomás Benítez"]);
  const respuesta = await page.goto(`/familia/alumnos/${mateo}`);
  expect(respuesta?.status()).toBe(404);
  await expect(page.getByText(/Mateo|Lucía/)).toHaveCount(0);
});

test("la API de datos aplica el aislamiento a la identidad de cada familia", async () => {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  const clave = process.env.SUPABASE_PUBLISHABLE_KEY!;
  const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

  const anonimo = createClient(url, clave, opciones);
  const sinSesion = await anonimo.from("alumnos").select("id");
  expect(sinSesion.data ?? []).toEqual([]);
  expect(sinSesion.error?.code).toBe("42501");

  const familia = createClient(url, clave, opciones);
  const { error } = await familia.auth.signInWithPassword({ email: andrade.email, password });
  expect(error).toBeNull();
  const propios = await familia.from("alumnos").select("nombres").order("nombres");
  expect(propios.data).toEqual([{ nombres: "Lucía" }, { nombres: "Mateo" }]);
  const ajeno = await familia.from("alumnos").select("id").eq("id", tomas);
  expect(ajeno.data).toEqual([]);
  const vinculos = await familia.from("familia_alumnos").select("alumno_id");
  expect(vinculos.data).toHaveLength(2);
  const intento = await familia.from("familia_alumnos").insert({ familia_id: "a0000000-0000-4000-8000-0000000000f1", alumno_id: tomas });
  expect(intento.error?.code).toBe("42501");
});
