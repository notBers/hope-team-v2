import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

// T016 (segunda PR): las bandejas de avisos filtran el estado en la base antes
// de paginar. Con más de 200 avisos publicados recientes, un borrador antiguo
// sigue en «Borradores». Datos ficticios con identificadores fijos; ningún aviso
// tiene destinatarios, así que no aparece a ninguna familia ni entra en la cola.
const password = "prueba-leones-2026";
const administracionId = "d0000000-0000-4000-8000-000000000001";
const publicados = 210;
const id = (n: number) => `f1650000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const borradorAntiguo = id(9999);
const tituloBorrador = "Borrador antiguo: uniformes de la temporada";

test.beforeAll(async () => {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  const servicio = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const filas = [
    {
      id: borradorAntiguo,
      titulo: tituloBorrador,
      cuerpo: "Texto de prueba.",
      audiencia: "academia",
      audiencia_nombre: null,
      estado: "borrador",
      creado_por: administracionId,
      creado_en: "2025-06-01T12:00:00Z",
      publicado_por: null,
      publicado_en: null,
    },
    ...Array.from({ length: publicados }, (_, n) => {
      const fecha = new Date(Date.UTC(2026, 0, 1, 8, n)).toISOString();
      return {
        id: id(n),
        titulo: `Aviso publicado de prueba ${String(n + 1).padStart(3, "0")}`,
        cuerpo: "Texto de prueba.",
        audiencia: "academia",
        audiencia_nombre: "Toda la academia",
        estado: "publicado",
        creado_por: administracionId,
        creado_en: fecha,
        publicado_por: administracionId,
        publicado_en: fecha,
      };
    }),
  ];
  const { error } = await servicio.from("avisos").upsert(filas, { onConflict: "id", ignoreDuplicates: true });
  expect(error).toBeNull();
});

async function ingresarAdministracion(page: Page) {
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill("administracion@ejemplo.test");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

const resumen = (page: Page) => page.locator(".list-summary");

// Los recorridos de avisos, caja y piloto publican avisos: se comparte su turno
// para recorrer las páginas con datos estables.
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

test("avisos: el borrador antiguo sigue en su bandeja con más de 200 publicados y las páginas no repiten", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await ingresarAdministracion(page);
  await conTurno(() => recorrer(page, testInfo));
});

async function recorrer(page: Page, testInfo: TestInfo) {
  await page.goto("/admin/avisos");
  const borradores = page.getByRole("list", { name: "Borradores" }).getByRole("listitem");
  await expect(borradores.filter({ hasText: tituloBorrador })).toHaveCount(1);
  for (const texto of await borradores.getByRole("heading").allTextContents()) expect(texto).not.toContain("Aviso publicado de prueba");

  await page.getByRole("link", { name: "Publicados" }).click();
  await expect(page).toHaveURL("/admin/avisos?estado=publicado");
  const total = Number((await resumen(page).textContent())!.match(/de (\d+) avisos/)![1]);
  expect(total).toBeGreaterThanOrEqual(publicados);
  const paginas = Math.ceil(total / 25);
  await expect(page.getByRole("navigation", { name: "Páginas de avisos" })).toContainText(`Página 1 de ${paginas}`);
  await captura(page, testInfo, "06-avisos-publicados.png");

  const vistos = new Set<string>();
  for (let pagina = 1; pagina <= paginas; pagina++) {
    if (pagina > 1) {
      await page.getByRole("navigation", { name: "Páginas de avisos" }).getByRole("link", { name: "Siguiente" }).click();
      await expect(page).toHaveURL(`/admin/avisos?estado=publicado&pagina=${pagina}`);
      await expect(page.getByRole("navigation", { name: "Páginas de avisos" })).toContainText(`Página ${pagina} de ${paginas}`);
    }
    const lista = page.getByRole("list", { name: "Publicados" }).getByRole("listitem");
    await expect(lista).toHaveCount(pagina < paginas ? 25 : total - 25 * (paginas - 1));
    for (const href of await lista.getByRole("heading").getByRole("link").evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).getAttribute("href")!))) {
      expect(vistos.has(href), href).toBe(false);
      vistos.add(href);
    }
    await expect(lista.filter({ hasText: tituloBorrador })).toHaveCount(0);
  }
  expect(vistos.size).toBe(total);

  // Del más reciente al más antiguo: el último sintético publicado va antes que el primero.
  await page.goto("/admin/avisos?estado=publicado&pagina=999");
  await expect(page).toHaveURL(`/admin/avisos?estado=publicado&pagina=${paginas}`);
  await expect(page.getByRole("list", { name: "Publicados" }).getByRole("listitem").last()).toContainText("Aviso publicado de prueba 001");

  // Volver desde la ficha del borrador lleva a su bandeja.
  await page.goto("/admin/avisos?estado=borrador&pagina=abc");
  await expect(page).toHaveURL("/admin/avisos");
  await page.getByRole("link", { name: tituloBorrador }).click();
  await page.getByRole("link", { name: "Volver a avisos" }).click();
  await expect(page).toHaveURL("/admin/avisos");
  await captura(page, testInfo, "07-avisos-borradores.png");
}

test("avisos: familias y entrenadores no ven las bandejas administrativas", async ({ browser }) => {
  for (const [email, acceso, destino] of [
    ["familia.andrade@ejemplo.test", "/acceso", /\/familia\/inicio$/],
    ["entrenador.ruiz@ejemplo.test", "/entrenador/acceso", /\/entrenador\/calendario/],
  ] as const) {
    const contexto = await browser.newContext();
    const page = await contexto.newPage();
    await page.goto(acceso);
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña").fill(password);
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page).toHaveURL(destino);
    for (const ruta of ["/admin/avisos", "/admin/avisos?estado=publicado&pagina=2", `/admin/avisos/${borradorAntiguo}`]) {
      expect((await page.goto(ruta))?.status(), `${email} ${ruta}`).toBe(404);
    }
    await contexto.close();

    const cliente = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    expect((await cliente.auth.signInWithPassword({ email, password })).error).toBeNull();
    const avisos = await cliente.from("avisos").select("id", { count: "exact" }).in("estado", ["borrador", "publicado"]).like("titulo", "%de prueba%");
    expect(avisos.error).toBeNull();
    expect(avisos.count).toBe(0);
  }
});
