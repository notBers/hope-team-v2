import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import {
  alumnoSintetico,
  aprobados,
  buscarEnListado,
  cargarDatosListados,
  categoriaId,
  categoriaNombre,
  familiaSintetica,
  pendientes,
  sinTildes,
  totalAlumnos,
  totalFamilias,
} from "./datos-listados";

// T016: búsqueda, filtros y páginas de servidor en alumnos, familias y documentos
// administrativos, con regreso desde la ficha. Datos ficticios de datos-listados.ts.
const password = "prueba-leones-2026";

test.beforeAll(async () => {
  await cargarDatosListados();
});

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

const filasAlumnos = (page: Page) => page.getByRole("table").getByRole("rowheader");
const resumen = (page: Page) => page.locator(".list-summary");

// Esperados calculados con los mismos datos y la misma normalización que la base.
const sinteticos = Array.from({ length: totalAlumnos }, (_, n) => alumnoSintetico(n));
const coinciden = (...palabras: string[]) => sinteticos.filter((a) => palabras.every((p) => sinTildes(`${a.nombres} ${a.apellidos}`).includes(p))).length;

test("alumnos: páginas de 25 sin duplicados, búsqueda sin tildes y regreso desde la ficha", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await ingresarAdministracion(page);

  // Filtro de categoría: los 220 alumnos sintéticos en 9 páginas, sin repetir ninguno.
  await page.getByLabel("Categoría").selectOption({ label: categoriaNombre });
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(`/admin/alumnos?categoria=${categoriaId}`);
  await expect(resumen(page)).toHaveText(`1–25 de ${totalAlumnos} alumnos`);
  await expect(page.getByRole("navigation", { name: "Páginas de alumnos" })).toContainText("Página 1 de 9");
  await captura(page, testInfo, "01-alumnos-categoria.png");

  const vistos = new Set<string>();
  for (let pagina = 1; pagina <= 9; pagina++) {
    if (pagina > 1) {
      await page.getByRole("navigation", { name: "Páginas de alumnos" }).getByRole("link", { name: "Siguiente" }).click();
      await expect(page).toHaveURL(new RegExp(`pagina=${pagina}$`));
      await expect(page.getByRole("navigation", { name: "Páginas de alumnos" })).toContainText(`Página ${pagina} de 9`);
    }
    const enlaces = await filasAlumnos(page).getByRole("link").evaluateAll((a) => a.map((x) => new URL((x as HTMLAnchorElement).href).pathname));
    expect(enlaces).toHaveLength(pagina < 9 ? 25 : 20);
    for (const e of enlaces) vistos.add(e);
  }
  expect(vistos.size).toBe(totalAlumnos);
  await expect(page.getByRole("navigation", { name: "Páginas de alumnos" }).getByText("Siguiente")).toHaveAttribute("aria-disabled", "true");

  // Búsqueda sin tildes ni mayúsculas: «CARDENAS» encuentra Cárdenas y Cardenas.
  await buscarEnListado(page, "CARDENAS");
  expect(new URL(page.url()).searchParams.get("pagina")).toBeNull();
  const conCardenas = coinciden("cardenas");
  expect(conCardenas).toBeGreaterThan(25);
  await expect(resumen(page)).toHaveText(`1–25 de ${conCardenas} alumnos`);
  for (const texto of await filasAlumnos(page).allTextContents()) expect(sinTildes(texto)).toContain("cardenas");

  // Varias palabras en cualquier orden, con tildes.
  await buscarEnListado(page, "núñez SOFÍA");
  await expect(resumen(page)).toHaveText(`${coinciden("nunez", "sofia")} alumnos`);

  // Página 2 de una búsqueda, ficha y regreso al mismo punto.
  await buscarEnListado(page, "cardenas");
  await page.getByRole("navigation", { name: "Páginas de alumnos" }).getByRole("link", { name: "Siguiente" }).click();
  await expect(page).toHaveURL(new RegExp(`categoria=${categoriaId}&pagina=2$`));
  const fila = filasAlumnos(page).nth(3);
  const nombre = (await fila.textContent())!;
  await captura(page, testInfo, "02-alumnos-busqueda-pagina-2.png");
  await fila.getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/alumnos\/[0-9a-f-]{36}\?volver=/);
  const alumno = new URL(page.url()).pathname.split("/").pop()!;
  await page.getByRole("link", { name: "Volver a alumnos" }).click();
  await expect(page).toHaveURL(`/admin/alumnos?q=cardenas&categoria=${categoriaId}&pagina=2#alumno-${alumno}`);
  await expect(page.getByRole("search").getByRole("searchbox")).toHaveValue("cardenas");
  await expect(page.getByLabel("Categoría")).toHaveValue(categoriaId);
  await expect(page.getByRole("navigation", { name: "Páginas de alumnos" })).toContainText("Página 2 de");
  await expect(page.locator(`#alumno-${alumno}`)).toBeInViewport();
  await expect(page.locator(`#alumno-${alumno}`).getByRole("rowheader")).toHaveText(nombre);

  // El botón Atrás del navegador también conserva el estado.
  await fila.getByRole("link").click();
  await expect(page).toHaveURL(/\?volver=/);
  await page.goBack();
  await expect(page).toHaveURL(/pagina=2/);
  await expect(page.getByRole("search").getByRole("searchbox")).toHaveValue("cardenas");

  // Sin coincidencias y restablecer.
  await buscarEnListado(page, "Zzyzx");
  await expect(page.getByText("Ningún alumno coincide con la búsqueda.")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await captura(page, testInfo, "03-alumnos-sin-coincidencias.png");
  await page.getByRole("link", { name: "Restablecer" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
  await expect(page.getByRole("search").getByRole("searchbox")).toHaveValue("");
  await expect(page.getByRole("link", { name: "Restablecer" })).toHaveCount(0);

  // Los comodines se buscan como texto.
  await buscarEnListado(page, "%");
  await expect(page.getByText("Ningún alumno coincide con la búsqueda.")).toBeVisible();

  // Archivados conserva la búsqueda al cambiar de pestaña.
  await buscarEnListado(page, "cardenas");
  await page.getByRole("link", { name: "Archivados" }).click();
  await expect(page).toHaveURL("/admin/alumnos?estado=archivados&q=cardenas");
  await expect(page.getByText("Ningún alumno coincide con la búsqueda.")).toBeVisible();
});

test("alumnos: la URL se valida y una página inexistente lleva a la última", async ({ page }) => {
  await ingresarAdministracion(page);
  const respuesta = await page.goto(`/admin/alumnos?categoria=no-es-un-id&pagina=abc&estado=otro&q=${"a".repeat(300)}`);
  expect(respuesta?.status()).toBe(200);
  await expect(page.getByRole("search").getByRole("searchbox")).toHaveValue("a".repeat(80));
  await expect(page.getByLabel("Categoría")).toHaveValue("");

  await page.goto(`/admin/alumnos?categoria=${categoriaId}&pagina=40`);
  await expect(page).toHaveURL(`/admin/alumnos?categoria=${categoriaId}&pagina=9`);
  await expect(filasAlumnos(page)).toHaveCount(20);

  // Un regreso hacia otro sitio o ruta se ignora.
  const ficha = `/admin/alumnos/f1600000-0000-4000-8000-000000000000`;
  for (const volver of ["https://ejemplo.test/admin/alumnos", "//ejemplo.test/admin/alumnos", "/admin/reportes?x=1"]) {
    await page.goto(`${ficha}?volver=${encodeURIComponent(volver)}`);
    await expect(page.getByRole("link", { name: "Volver a alumnos" })).toHaveAttribute("href", "/admin/alumnos");
  }
});

test("alumnos: se opera con teclado y el recuento se anuncia", async ({ page }) => {
  test.skip(test.info().project.name === "móvil", "Teclado físico solo en escritorio.");
  await ingresarAdministracion(page);
  await page.getByRole("search").getByRole("searchbox").focus();
  await page.keyboard.type("cardenas");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/admin/alumnos?q=cardenas");
  await expect(page.getByRole("status")).toContainText("alumnos");
  // Tab recorre búsqueda, categoría, Buscar y Restablecer en orden.
  await page.getByRole("search").getByRole("searchbox").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Categoría")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Buscar" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Restablecer" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
});

test("familias: búsqueda por nombre, páginas y regreso desde la ficha", async ({ page }, testInfo) => {
  await ingresarAdministracion(page);
  await page.goto("/admin/familias");
  await buscarEnListado(page, "familia");
  const total = Number((await resumen(page).textContent())!.match(/de (\d+) familias/)![1]);
  expect(total).toBeGreaterThanOrEqual(totalFamilias);

  const esperadas = Array.from({ length: totalFamilias }, (_, n) => familiaSintetica(n)).filter((f) => sinTildes(f).includes("cardenas")).length;
  await buscarEnListado(page, "Cardenas");
  await expect(resumen(page)).toHaveText(`${esperadas} familias`);
  const larga = page.getByRole("rowheader", { name: "Familia Cárdenas de la Torre Villavicencio Echeverría y Hermanos" });
  await expect(larga).toBeVisible();
  await captura(page, testInfo, "04-familias-busqueda.png");

  await buscarEnListado(page, "familia");
  await page.getByRole("navigation", { name: "Páginas de familias" }).getByRole("link", { name: "Siguiente" }).click();
  await expect(page).toHaveURL("/admin/familias?q=familia&pagina=2");
  const fila = page.getByRole("table").getByRole("rowheader").first();
  const nombre = (await fila.getByRole("link").textContent())!;
  await fila.getByRole("link").click();
  await expect(page.getByRole("heading", { name: nombre, level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Volver a familias" }).click();
  await expect(page).toHaveURL(/\/admin\/familias\?q=familia&pagina=2#familia-[0-9a-f-]{36}$/);
  await expect(page.getByRole("table").getByRole("rowheader").first()).toHaveText(nombre);
});

test("documentos: bandejas con búsqueda por alumno, tipo y páginas", async ({ page }, testInfo) => {
  await ingresarAdministracion(page);
  await page.goto("/admin/documentos");
  const porRevisar = page.getByRole("list", { name: "Por revisar" }).getByRole("listitem");
  const totalPendientes = Number((await resumen(page).textContent())!.match(/de (\d+) documentos/)![1]);
  expect(totalPendientes).toBeGreaterThanOrEqual(pendientes);
  await expect(porRevisar).toHaveCount(25);

  // Los pendientes sintéticos son los más antiguos: abren la bandeja en orden de envío.
  await expect(porRevisar.first()).toContainText("documento-1.pdf");
  await expect(porRevisar.nth(1)).toContainText("documento-2.pdf");

  // Búsqueda por alumno y tipo en la bandeja de aprobados.
  await page.getByRole("link", { name: "Aprobados" }).click();
  await expect(page).toHaveURL("/admin/documentos?estado=aprobada");
  await buscarEnListado(page, "cardenas");
  const aprobadosCardenas = Array.from({ length: aprobados }, (_, n) => alumnoSintetico(pendientes + n)).filter((a) =>
    sinTildes(`${a.nombres} ${a.apellidos}`).includes("cardenas"),
  ).length;
  const lista = page.getByRole("list", { name: "Aprobados" }).getByRole("listitem");
  await expect(resumen(page)).toHaveText(`${aprobadosCardenas} documentos`);
  await expect(lista).toHaveCount(aprobadosCardenas);
  for (const texto of await lista.getByRole("heading").allTextContents()) expect(sinTildes(texto)).toContain("cardenas");

  await page.getByLabel("Tipo de documento").selectOption({ label: "Certificado médico" });
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(/estado=aprobada&q=cardenas&tipo=[0-9a-f-]{36}$/);
  await expect(page.locator(".loading-note")).toHaveCount(0);
  await expect(lista.first()).toBeVisible();
  for (const texto of await lista.getByRole("heading").allTextContents()) expect(texto).toContain("Certificado médico");
  await captura(page, testInfo, "05-documentos-filtros.png");

  // Página 2 de pendientes, ficha del alumno y regreso a la bandeja.
  await page.goto("/admin/documentos?estado=pendiente&pagina=2");
  await expect(page).toHaveURL("/admin/documentos?pagina=2");
  await expect(porRevisar.first()).toContainText("documento-26.pdf");
  const tarjeta = porRevisar.first();
  await tarjeta.getByRole("heading").getByRole("link").click();
  await page.getByRole("link", { name: "Volver a documentos" }).click();
  await expect(page).toHaveURL(/\/admin\/documentos\?pagina=2#documento-[0-9a-f-]{36}$/);
  await expect(porRevisar.first()).toContainText("documento-26.pdf");

  await buscarEnListado(page, "Zzyzx");
  await expect(page.getByText("Ningún documento de esta bandeja coincide con la búsqueda.")).toBeVisible();
});

test("familias y entrenadores no amplían su acceso con los listados ni la búsqueda", async ({ browser }) => {
  const rutas = [
    "/admin/alumnos?q=cardenas",
    `/admin/alumnos?categoria=${categoriaId}&pagina=2`,
    "/admin/familias?q=cardenas",
    "/admin/documentos?estado=aprobada&q=cardenas",
    `/admin/alumnos/f1600000-0000-4000-8000-000000000000?volver=${encodeURIComponent("/admin/alumnos?q=cardenas")}`,
  ];
  const familia = await ingresar(browser, "familia.andrade@ejemplo.test", "/acceso", /\/familia\/inicio$/);
  for (const ruta of rutas) {
    expect((await familia.page.goto(ruta))?.status(), ruta).toBe(404);
    await expect(familia.page.getByText("Cárdenas")).toHaveCount(0);
  }
  // Su inicio sigue mostrando solo a sus dos alumnos.
  await familia.page.goto("/familia/inicio");
  await expect(familia.page.getByRole("list", { name: "Alumnos" }).getByRole("heading")).toHaveText(["Lucía Andrade", "Mateo Andrade"]);
  await familia.cerrar();

  const entrenador = await ingresar(browser, "entrenador.ruiz@ejemplo.test", "/entrenador/acceso", /\/entrenador\/calendario/);
  for (const ruta of rutas) {
    expect((await entrenador.page.goto(ruta))?.status(), ruta).toBe(404);
  }
  await entrenador.cerrar();

  // La API con la sesión de cada rol tampoco encuentra registros ajenos buscando.
  process.loadEnvFile(".env.local");
  for (const email of ["familia.andrade@ejemplo.test", "entrenador.ruiz@ejemplo.test"]) {
    const cliente = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    expect((await cliente.auth.signInWithPassword({ email, password })).error).toBeNull();
    for (const [tabla, columna] of [
      ["alumnos", "busqueda"],
      ["familias", "busqueda"],
    ] as const) {
      const r = await cliente.from(tabla).select("id", { count: "exact" }).ilike(columna, "%cardenas%");
      expect(r.error, `${email} ${tabla}`).toBeNull();
      expect(r.count, `${email} ${tabla}`).toBe(0);
    }
    const docs = await cliente
      .from("documento_versiones")
      .select("id, documento:documentos!inner(alumno:alumnos!inner(id))", { count: "exact" })
      .ilike("documento.alumno.busqueda", "%cardenas%");
    expect(docs.error).toBeNull();
    expect(docs.count).toBe(0);
  }
});
