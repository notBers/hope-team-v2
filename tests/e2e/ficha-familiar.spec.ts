import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

// T018: ficha del alumno en el portal familiar. Datos sintéticos de supabase/seed.sql
// y, para los datos parciales, una familia ficticia creada en la prueba.
const password = "prueba-leones-2026";
const andrade = "familia.andrade@ejemplo.test";
const benitez = "familia.benitez@ejemplo.test";
const mateo = "a0000000-0000-4000-8000-0000000000a1";
const lucia = "a0000000-0000-4000-8000-0000000000a2";

async function ingresar(page: Page, email: string) {
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(`${nombre}.png`), fullPage: true });
}

function servicio() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

test("ficha familiar: grupo, plan, documentos y trámites del alumno, con cambio de ficha y teclado", async ({ page }, testInfo) => {
  await ingresar(page, andrade);
  const tarjeta = page.getByRole("list", { name: "Alumnos" }).getByRole("listitem").filter({ hasText: "Mateo Andrade" });
  await tarjeta.getByRole("link", { name: "Ver alumno" }).click();
  await expect(page).toHaveURL(new RegExp(`/familia/alumnos/${mateo}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Mateo Andrade" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Familia", exact: true }).getByRole("link", { name: "Inicio", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );

  const datos = page.getByRole("definition");
  await expect(page.getByLabel("Datos de Mateo Andrade")).toBeVisible();
  await expect(datos).toHaveText(["Sub 12 masculino A", "Mensualidad Sub 10 a Sub 12"]);
  const documentos = page.getByRole("region", { name: "Documentos" });
  await expect(documentos.getByText(/^\d+ (por subir|en revisión|aprobados?|con corrección pedida)/)).toBeVisible();
  await expect(documentos.getByRole("list", { name: "Estado de los documentos de Mateo" }).getByRole("listitem")).not.toHaveCount(0);

  // Los importes siguen en Pagos: la ficha no muestra montos ni saldos.
  await expect(page.locator("main")).not.toContainText("$");
  await expect(page.locator("main")).not.toContainText(/saldo/i);

  const tramites = page.getByRole("navigation", { name: "Trámites" });
  await expect(tramites.getByRole("link")).toHaveText(["Documentos", "Pagos", "Calendario", "Asistencia"]);
  await expect(tramites.getByRole("link", { name: "Documentos" })).toHaveAttribute("href", `/familia/documentos?alumno=${mateo}`);
  await expect(tramites.getByRole("link", { name: "Pagos" })).toHaveAttribute("href", `/familia/pagos#alumno-${mateo}`);
  await expect(tramites.getByRole("link", { name: "Calendario" })).toHaveAttribute("href", "/familia/calendario");
  await expect(tramites.getByRole("link", { name: "Asistencia" })).toHaveAttribute("href", `/familia/asistencia#alumno-${mateo}`);
  await captura(page, testInfo, "01-ficha-completa");

  // Con teclado: después de «Volver al inicio» llegan los alumnos de la cuenta.
  const cambio = page.getByRole("navigation", { name: "Cambiar de alumno" });
  await expect(cambio.getByRole("link", { name: "Mateo Andrade" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Volver al inicio" }).focus();
  await page.keyboard.press("Tab");
  await expect(cambio.getByRole("link", { name: "Lucía Andrade" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/familia/alumnos/${lucia}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Lucía Andrade" })).toBeVisible();
  await expect(datos.first()).toHaveText("Sub 10 femenino A");

  // El acceso a Documentos abre el alumno elegido.
  await page.getByRole("navigation", { name: "Trámites" }).getByRole("link", { name: "Documentos" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/familia/documentos\\?alumno=${lucia}$`));
  await expect(page.getByRole("heading", { level: 2, name: "Lucía Andrade" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Lucía Andrade" })).toBeVisible();

  // Pagos se abre en la sección del alumno; los importes se consultan allí.
  await page.getByRole("navigation", { name: "Trámites" }).getByRole("link", { name: "Pagos" }).click();
  await expect(page).toHaveURL(new RegExp(`/familia/pagos#alumno-${lucia}$`));
  await expect(page.locator(`[id="alumno-${lucia}"]`)).toBeInViewport();
  await page.goBack();

  await page.getByRole("link", { name: "Volver al inicio" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  await expect(page.getByRole("list", { name: "Alumnos" }).getByRole("listitem")).toHaveCount(2);
});

test("ficha familiar: datos parciales, alumno archivado y vínculos revocados o futuros", async ({ page }, testInfo) => {
  const db = servicio();
  const correo = `ficha-${randomUUID()}@ejemplo.test`;
  const usuario = await db.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familia = randomUUID();
  const sufijo = familia.slice(0, 4);
  expect((await db.from("familias").insert({ id: familia, nombre: `Familia Paredes ${sufijo}` })).error).toBeNull();
  expect((await db.from("familia_miembros").insert({ familia_id: familia, user_id: usuario.data.user!.id })).error).toBeNull();
  const { data: categoria } = await db.from("categorias").select("id").eq("nombre", "Sub 10 femenino").single();
  const alumnos = {
    sinGrupo: { id: randomUUID(), nombres: "Paula", apellidos: `Paredes ${sufijo}`, categoria_id: categoria!.id },
    archivado: { id: randomUUID(), nombres: "Ramiro", apellidos: `Paredes ${sufijo}`, categoria_id: categoria!.id },
    revocado: { id: randomUUID(), nombres: "Sara", apellidos: `Paredes ${sufijo}`, categoria_id: categoria!.id },
    futuro: { id: randomUUID(), nombres: "Tobías", apellidos: `Paredes ${sufijo}`, categoria_id: categoria!.id },
  };
  expect((await db.from("alumnos").insert(Object.values(alumnos))).error).toBeNull();
  expect((await db.from("alumnos").update({ archivado_en: new Date().toISOString() }).eq("id", alumnos.archivado.id)).error).toBeNull();
  const ahora = new Date();
  const ayer = new Date(ahora.getTime() - 86_400_000).toISOString();
  const manana = new Date(ahora.getTime() + 86_400_000).toISOString();
  expect(
    (
      await db.from("familia_alumnos").insert([
        { familia_id: familia, alumno_id: alumnos.sinGrupo.id, vigente_desde: ayer, revocado_en: null },
        { familia_id: familia, alumno_id: alumnos.archivado.id, vigente_desde: ayer, revocado_en: null },
        { familia_id: familia, alumno_id: alumnos.revocado.id, vigente_desde: ayer, revocado_en: ahora.toISOString() },
        { familia_id: familia, alumno_id: alumnos.futuro.id, vigente_desde: manana, revocado_en: null },
      ])
    ).error,
  ).toBeNull();

  await ingresar(page, correo);
  const tarjetas = page.getByRole("list", { name: "Alumnos" }).getByRole("listitem");
  await expect(tarjetas.getByRole("heading")).toHaveText([`Paula Paredes ${sufijo}`]);
  await tarjetas.getByRole("link", { name: "Ver alumno" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Paula Paredes ${sufijo}` })).toBeVisible();
  await expect(page.getByRole("definition")).toHaveText(["Sin grupo asignado", "Sin plan asignado"]);
  await expect(page.getByRole("region", { name: "Documentos" }).getByText(/^\d+ por subir\.$/)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Cambiar de alumno" })).toHaveCount(0);
  await captura(page, testInfo, "02-ficha-datos-parciales");

  // Archivado, revocado, futuro, ajeno e inexistente responden igual.
  for (const id of [alumnos.archivado.id, alumnos.revocado.id, alumnos.futuro.id, mateo, randomUUID()]) {
    const respuesta = await page.goto(`/familia/alumnos/${id}`);
    expect(respuesta?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Alumno no disponible" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/Ramiro|Sara|Tobías|Mateo/);
  }
  await captura(page, testInfo, "03-ficha-no-disponible");
});

test("ficha familiar: otra familia no abre la ficha por URL directa y sin sesión se pide acceso", async ({ page }, testInfo) => {
  const anonima = await page.goto(`/familia/alumnos/${mateo}`);
  expect(anonima?.status()).toBe(200);
  await expect(page).toHaveURL(/\/acceso\?siguiente=/);
  await expect(page.getByText(/Mateo|Sub 12 masculino A/)).toHaveCount(0);

  await ingresar(page, benitez);
  for (const id of [mateo, lucia]) {
    const respuesta = await page.goto(`/familia/alumnos/${id}`);
    expect(respuesta?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Alumno no disponible" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/Mateo|Lucía|Sub 12 masculino A|Sub 10 femenino A|Mensualidad/);
  }
  await captura(page, testInfo, "04-ficha-ajena");
});
