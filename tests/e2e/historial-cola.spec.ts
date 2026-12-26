import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";

// T022, tercera entrega (D034): historial de la cola con más de 1.000 envíos,
// avisos de la familia con «Cargar más», período de asistencia y documentos
// por alumno. Datos ficticios en el Supabase local; cada proyecto crea los suyos.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const andrade = "familia.andrade@ejemplo.test";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return { url, publicable: process.env.SUPABASE_PUBLISHABLE_KEY!, secreta: process.env.SUPABASE_SECRET_KEY! };
}

async function ingresar(browser: Browser, email: string, acceso: string, destino: RegExp) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(destino);
  return { page, cerrar: () => contexto.close() };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

// La cola la comparten avisos, caja y tienda: mismo turno que esas pruebas.
async function conTurno<T>(fn: () => Promise<T>): Promise<T> {
  const ruta = join(tmpdir(), "leones-fc-cola-envios.lock");
  for (;;) {
    try {
      mkdirSync(ruta);
      break;
    } catch {
      try {
        if (Date.now() - statSync(ruta).mtimeMs > 300_000) rmSync(ruta, { recursive: true, force: true });
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(ruta, { recursive: true, force: true });
  }
}

test("cola de envíos: filtros y páginas en la base con más de 1.000 envíos, y regreso tras reintentar", async ({ browser }, testInfo) => {
  test.setTimeout(180_000);
  await conTurno(() => cola(browser, testInfo));
});

async function cola(browser: Browser, testInfo: TestInfo) {
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const admin = (await servicio.from("administradores").select("user_id").limit(1).single()).data!.user_id as string;

  // 1.100 recordatorios de 2025 de una familia propia: enviados, omitidos y
  // fallidos (ninguno pendiente, para no entrar en los lotes de otras pruebas).
  const familiaId = randomUUID();
  const familia = `Familia Cola ${marca}`;
  expect((await servicio.from("familias").insert({ id: familiaId, nombre: familia })).error).toBeNull();
  const filas = Array.from({ length: 1100 }, (_, n) => ({
    clave: `e2e-cola:${familiaId}:${n}`,
    tipo: "recordatorio",
    familia_id: familiaId,
    periodo: "2025-01-01",
    estado: n % 10 === 0 ? "fallido" : n % 7 === 0 ? "omitido" : "enviado",
    intentos: n % 10 === 0 ? 3 : 1,
    ultimo_error: n % 10 === 0 ? "Fallo simulado del canal." : null,
    creado_por: admin,
    // Parejas con la misma hora: el orden desempata por id.
    creado_en: new Date(Date.UTC(2025, 5, 1, 12) + Math.floor(n / 2) * 3_600_000).toISOString(),
  }));
  for (let i = 0; i < filas.length; i += 500) expect((await servicio.from("envios").insert(filas.slice(i, i + 500))).error).toBeNull();
  const fallidos = filas.filter((f) => f.estado === "fallido").length;

  const a = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  await a.page.goto("/admin/avisos/envios");
  const busqueda = a.page.getByRole("search", { name: "Buscar por familia o aviso" });
  await busqueda.getByLabel("Buscar por familia o aviso").fill(familia);
  await busqueda.getByRole("button", { name: "Buscar" }).click();
  await expect(a.page).toHaveURL(new RegExp(`q=${encodeURIComponent(familia).replace(/%20/g, "\\+")}`));
  const estados = a.page.getByRole("navigation", { name: "Estado de los envíos" });
  await expect(estados.getByRole("link", { name: "Todos (1100)" })).toBeVisible();
  await expect(estados.getByRole("link", { name: `Fallidos (${fallidos})` })).toBeVisible();
  await expect(a.page.getByRole("status").filter({ hasText: "envíos" })).toHaveText("1–25 de 1100 envíos");
  await captura(a.page, testInfo, "01-admin-cola-busqueda.png");

  // Fallidos, página 2: la URL conserva todo y la base devuelve 25 distintos.
  await estados.getByRole("link", { name: `Fallidos (${fallidos})` }).click();
  await expect(a.page).toHaveURL(/estado=fallido/);
  await expect(a.page.getByRole("status").filter({ hasText: "envíos" })).toHaveText(`1–25 de ${fallidos} envíos`);
  await a.page.getByRole("navigation", { name: "Páginas de envíos" }).getByRole("link", { name: "Siguiente" }).click();
  await expect(a.page).toHaveURL(/estado=fallido/);
  await expect(a.page).toHaveURL(/pagina=2/);
  const lista = a.page.getByRole("list", { name: "Envíos" });
  await expect(lista.getByRole("listitem").filter({ hasText: familia })).toHaveCount(25);
  await expect(a.page.getByRole("status").filter({ hasText: "envíos" })).toHaveText(`26–50 de ${fallidos} envíos`);
  const paginaDos = await lista.locator(":scope > li h3").allTextContents();
  expect(paginaDos.every((t) => t.startsWith(familia))).toBe(true);

  // Reintentar desde la página 2 deja la misma vista y el envío pasa a pendiente.
  const url2 = a.page.url();
  await lista.getByRole("listitem").first().getByRole("button", { name: "Reintentar ahora" }).click();
  await expect(estados.getByRole("link", { name: `Fallidos (${fallidos - 1})` })).toBeVisible();
  await expect(estados.getByRole("link", { name: "Pendientes (1)" })).toBeVisible();
  expect(a.page.url()).toBe(url2);
  await captura(a.page, testInfo, "02-admin-cola-fallidos-pagina-2.png");
  // El pendiente se vuelve a cerrar para no entrar en lotes de otras pruebas.
  expect((await servicio.from("envios").update({ estado: "omitido" }).eq("familia_id", familiaId).eq("estado", "pendiente")).error).toBeNull();

  // Intervalo: la fecha de entrada en la cola, en días de Quito. Las 12:00 UTC
  // son las 07:00 de Quito; el 1 de junio de Quito termina a las 05:00 UTC del 2:
  // entran las horas 0 a 16, es decir 34 envíos.
  await a.page.goto(`/admin/avisos/envios?q=${encodeURIComponent(familia)}&desde=2025-06-01&hasta=2025-06-01`);
  await expect(a.page.getByRole("status").filter({ hasText: "envíos" })).toHaveText("1–25 de 34 envíos");
  // Una URL con valores desconocidos se reescribe en forma canónica.
  await a.page.goto(`/admin/avisos/envios?estado=borrado&tipo=sms&q=${encodeURIComponent(familia)}`);
  await expect(a.page).toHaveURL(new RegExp(`/admin/avisos/envios\\?q=`));
  await a.cerrar();

  // Una familia no abre la cola.
  const f = await ingresar(browser, andrade, "/acceso", /\/familia\/inicio$/);
  expect((await f.page.request.get("/admin/avisos/envios")).status()).toBe(404);
  await f.cerrar();
}

test("avisos de la familia: «Cargar más» conserva lo visto al volver de un aviso", async ({ browser }, testInfo) => {
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const admin = (await servicio.from("administradores").select("user_id").limit(1).single()).data!.user_id as string;
  const correo = `avisos-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familiaId = randomUUID();
  expect((await servicio.from("familias").insert({ id: familiaId, nombre: `Familia Avisos ${marca}` })).error).toBeNull();
  expect((await servicio.from("familia_miembros").insert({ familia_id: familiaId, user_id: usuario.data.user!.id })).error).toBeNull();
  // 26 avisos solo para esta familia, de dos en dos con la misma hora.
  const avisos = Array.from({ length: 26 }, (_, n) => ({
    id: randomUUID(),
    titulo: `Aviso ${String(n + 1).padStart(2, "0")} ${marca}`,
    cuerpo: `Texto del aviso ${n + 1}.`,
    audiencia: "familia",
    audiencia_id: familiaId,
    estado: "publicado",
    creado_por: admin,
    publicado_por: admin,
    publicado_en: new Date(Date.UTC(2026, 0, 1 + Math.floor(n / 2), 15)).toISOString(),
  }));
  expect((await servicio.from("avisos").insert(avisos)).error).toBeNull();
  expect(
    (await servicio.from("aviso_destinatarios").insert(avisos.map((a, n) => ({ aviso_id: a.id, familia_id: familiaId, ...(n < 20 ? { visto_en: a.publicado_en, visto_por: usuario.data.user!.id } : {}) })))).error,
  ).toBeNull();

  const fam = await ingresar(browser, correo, "/acceso", /\/familia\/inicio$/);
  const page = fam.page;
  await page.goto("/familia/avisos");
  const lista = page.getByRole("list", { name: "Avisos del club" });
  await expect(lista.getByRole("listitem")).toHaveCount(20);
  await expect(page.getByText("Tienes 6 avisos sin leer.")).toBeVisible();
  await expect(page.getByText("20 de 26 avisos")).toBeVisible();
  await captura(page, testInfo, "03-familia-avisos.png");
  await page.getByRole("link", { name: "Cargar más" }).click();
  await expect(page).toHaveURL(/\/familia\/avisos\?hasta=\d{4}-\d{2}-\d{2}T\d{2}%3A\d{2}%3A\d{2}\.\d{6}Z_[0-9a-f-]{36}#aviso-/);
  await expect(lista.getByRole("listitem")).toHaveCount(26);
  await expect(page.getByText("26 avisos", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cargar más" })).toHaveCount(0);

  // Abrir el más antiguo y volver: la lista sigue completa y con el foco en él.
  const antiguo = avisos[0];
  await page.getByRole("link", { name: antiguo.titulo }).click();
  await expect(page.getByRole("heading", { level: 1, name: antiguo.titulo })).toBeVisible();
  await page.getByRole("link", { name: "Volver a avisos" }).click();
  await expect(page).toHaveURL(new RegExp(`#aviso-${antiguo.id}$`));
  await expect(lista.getByRole("listitem")).toHaveCount(26);
  await expect(page.locator(`#aviso-${antiguo.id} a`)).toBeFocused();
  await captura(page, testInfo, "04-familia-avisos-cargados.png");
  // Un cursor manipulado se ignora: vuelve a la primera carga.
  await page.goto("/familia/avisos?hasta=no-es-un-cursor");
  await expect(lista.getByRole("listitem")).toHaveCount(20);
  await fam.cerrar();
});

test("asistencia de la familia: período elegido de hasta 92 días", async ({ browser }, testInfo) => {
  const fam = await ingresar(browser, andrade, "/acceso", /\/familia\/inicio$/);
  const page = fam.page;
  await page.goto("/familia/asistencia");
  const periodo = page.getByRole("form", { name: "Período de asistencia" });
  await expect(periodo.getByLabel("Desde")).toBeVisible();
  await periodo.getByLabel("Desde").fill("2020-01-01");
  await periodo.getByLabel("Hasta").fill("2020-12-31");
  await periodo.getByRole("button", { name: "Ver período" }).click();
  await expect(page).toHaveURL(/desde=2020-01-01&hasta=2020-12-31/);
  await expect(page.getByText("Se muestran como máximo 92 días: el período empieza el")).toBeVisible();
  await expect(page.getByText("No hay asistencia registrada en ese período.")).toBeVisible();
  await captura(page, testInfo, "05-familia-asistencia-periodo.png");
  await page.getByRole("link", { name: "Últimas ocho semanas" }).click();
  await expect(page).toHaveURL(/\/familia\/asistencia$/);
  await fam.cerrar();
});
