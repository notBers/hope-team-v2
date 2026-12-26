import { execFileSync, spawn } from "node:child_process";
import { setTimeout as esperar } from "node:timers/promises";
import { devices, expect, test, type Browser, type BrowserContextOptions, type TestInfo } from "@playwright/test";

// T018: carga lenta y fallo inducidos en la base local. Cambian permisos y
// bloqueos de toda la base, por eso este archivo corre en su propio proyecto
// de Playwright, después de los demás (ver playwright.config.ts).
const password = "prueba-leones-2026";
const mateo = "a0000000-0000-4000-8000-0000000000a1";
const baseDatos = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

function sql(orden: string) {
  expect(new URL(baseDatos).hostname).toBe("127.0.0.1");
  execFileSync("psql", [baseDatos, "-v", "ON_ERROR_STOP=1", "-qc", orden]);
}

const anchos: [string, BrowserContextOptions][] = [
  ["movil", { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }],
  ["escritorio", { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }],
];

async function familia(browser: Browser, opciones: BrowserContextOptions) {
  const contexto = await browser.newContext(opciones);
  const page = await contexto.newPage();
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill("familia.andrade@ejemplo.test");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  return { page, cerrar: () => contexto.close() };
}

async function captura(page: import("@playwright/test").Page, testInfo: TestInfo, nombre: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(`${nombre}.png`), fullPage: true });
}

test.afterEach(() => {
  // Deja la base como estaba aunque la prueba falle a mitad.
  sql("grant execute on function public.familia_ficha_alumno(uuid) to authenticated");
});

for (const [ancho, opciones] of anchos) {
  test(`ficha familiar ${ancho}: carga anunciada mientras la consulta espera`, async ({ browser }, testInfo) => {
    const { page, cerrar } = await familia(browser, opciones);
    // Retiene la tabla de grupos: la ficha queda esperando a la base.
    const bloqueo = spawn("psql", [baseDatos, "-qc", "begin; lock table public.asignaciones_grupo in access exclusive mode; select pg_sleep(4); commit;"]);
    const terminado = new Promise((resolver) => bloqueo.on("exit", resolver));
    await esperar(500);
    const tarjeta = page.getByRole("list", { name: "Alumnos" }).getByRole("listitem").filter({ hasText: "Mateo Andrade" });
    await tarjeta.getByRole("link", { name: "Ver alumno" }).click();
    // El encabezado llega enseguida; grupo, planes y documentos se anuncian como carga.
    const estado = page.getByRole("status").filter({ hasText: "Cargando la ficha del alumno…" });
    await expect(estado).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Mateo Andrade" })).toBeVisible();
    await expect(page.getByRole("definition")).toHaveCount(0);
    await captura(page, testInfo, `${ancho}-01-cargando`);
    await terminado;
    await expect(page.getByRole("definition").first()).toHaveText("Sub 12 masculino A");
    await expect(estado).toHaveCount(0);
    await cerrar();
  });

  test(`ficha familiar ${ancho}: fallo de la consulta con reintento y sin detalles internos`, async ({ browser }, testInfo) => {
    const { page, cerrar } = await familia(browser, opciones);
    sql("revoke execute on function public.familia_ficha_alumno(uuid) from authenticated");
    await page.goto(`/familia/alumnos/${mateo}`);
    await expect(page.getByRole("heading", { level: 1, name: "No se pudo cargar la ficha" })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveText("Hubo un problema al consultar los datos. Vuelve a intentarlo en unos segundos.");
    await expect(page.locator("main")).not.toContainText(/familia_ficha_alumno|permission|denied|42501|Mateo/);
    await expect(page.getByRole("link", { name: "Volver al inicio" })).toBeVisible();
    await captura(page, testInfo, `${ancho}-02-error`);

    sql("grant execute on function public.familia_ficha_alumno(uuid) to authenticated");
    await page.getByRole("button", { name: "Reintentar" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Mateo Andrade" })).toBeVisible();
    await expect(page.getByRole("definition").first()).toHaveText("Sub 12 masculino A");
    await captura(page, testInfo, `${ancho}-03-reintento`);
    await cerrar();
  });
}
