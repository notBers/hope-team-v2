import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";

// Navegación autenticada por rol (T015, D020). Datos sintéticos de supabase/seed.sql.
const password = "prueba-leones-2026";
const mateo = "a0000000-0000-4000-8000-0000000000a1";
const tomas = "b0000000-0000-4000-8000-0000000000a1";

const destinosAdministracion = [
  ["Alumnos", "/admin/alumnos"],
  ["Familias", "/admin/familias"],
  ["Categorías y grupos", "/admin/organizacion"],
  ["Documentos", "/admin/documentos"],
  ["Calendario", "/admin/calendario"],
  ["Avisos", "/admin/avisos"],
  ["WhatsApp", "/admin/whatsapp"],
  ["Galería", "/admin/galeria"],
  ["Planes", "/admin/planes"],
  ["Emisión", "/admin/emision"],
  ["Pagos", "/admin/pagos"],
  ["Caja y bancos", "/admin/caja-bancos"],
  ["Tienda", "/admin/tienda"],
  ["Reportes", "/admin/reportes"],
];
const destinosFamilia = [
  ["Inicio", "/familia/inicio"],
  ["Avisos", "/familia/avisos"],
  ["Calendario", "/familia/calendario"],
  ["Asistencia", "/familia/asistencia"],
  ["Documentos", "/familia/documentos"],
  ["Pagos", "/familia/pagos"],
  ["Galería", "/familia/galeria"],
  ["Tienda", "/familia/tienda"],
  ["WhatsApp", "/familia/whatsapp"],
];

const esMovil = (testInfo: TestInfo) => testInfo.project.name === "móvil";

async function ingresar(browser: Browser, acceso: string, email: string, destino: RegExp) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use;
  const contexto = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL });
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(destino);
  return { page, cerrar: () => contexto.close() };
}

const administracion = (b: Browser) => ingresar(b, "/admin/acceso", "administracion@ejemplo.test", /\/admin\/alumnos$/);
const familia = (b: Browser) => ingresar(b, "/acceso", "familia.andrade@ejemplo.test", /\/familia\/inicio$/);
const entrenador = (b: Browser) => ingresar(b, "/entrenador/acceso", "entrenador.ruiz@ejemplo.test", /\/entrenador\/calendario$/);

async function sinDesborde(page: Page) {
  const documento = await page.evaluate(() => document.documentElement.scrollWidth);
  const ventana = page.viewportSize()!.width;
  expect(documento, `${page.url()} desborda`).toBeLessThanOrEqual(ventana);
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre) });
}

// Abre el menú móvil por teclado desde el principio de la página.
async function abrirMenuConTeclado(page: Page, boton: string) {
  await page.reload();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Saltar al contenido" })).toBeFocused();
  const disparador = page.getByRole("button", { name: boton, exact: true });
  for (let i = 0; i < 20 && !(await disparador.evaluate((e) => e === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(disparador).toBeFocused();
  await expect(disparador).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toBeVisible();
  await expect(disparador).toHaveAttribute("aria-expanded", "true");
  await expect(dialogo.getByRole("button", { name: "Cerrar", exact: true })).toBeFocused();
  return { disparador, dialogo };
}

test("administración: catorce destinos reales, sección activa en fichas y salida junto a la cuenta", async ({ browser }, testInfo) => {
  const { page, cerrar } = await administracion(browser);
  const movil = esMovil(testInfo);

  if (movil) {
    await expect(page.getByRole("navigation", { name: "Administración" })).toHaveCount(0);
    await page.getByRole("button", { name: "Menú", exact: true }).click();
  }
  const ambito = movil ? page.getByRole("dialog") : page.locator(".lateral");
  const nav = ambito.getByRole("navigation", { name: "Administración" });
  await expect(nav.getByRole("link")).toHaveCount(destinosAdministracion.length);
  for (const [texto, href] of destinosAdministracion) {
    await expect(nav.getByRole("link", { name: texto, exact: true })).toHaveAttribute("href", href);
  }
  for (const grupo of ["Academia", "Comunicación", "Finanzas"]) await expect(nav.getByText(grupo, { exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Alumnos", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(ambito.getByText("administracion@ejemplo.test")).toBeVisible();
  await expect(ambito.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  await captura(page, testInfo, "admin-navegacion.png");

  // En una ficha sigue marcada la sección de origen.
  await page.goto(`/admin/alumnos/${mateo}`);
  if (movil) await page.getByRole("button", { name: "Menú", exact: true }).click();
  await expect(ambito.getByRole("navigation", { name: "Administración" }).getByRole("link", { name: "Alumnos", exact: true })).toHaveAttribute("aria-current", "page");
  await page.goto("/admin/avisos/envios");
  if (movil) await page.getByRole("button", { name: "Menú", exact: true }).click();
  await expect(ambito.getByRole("navigation", { name: "Administración" }).getByRole("link", { name: "Avisos", exact: true })).toHaveAttribute("aria-current", "page");
  await cerrar();
});

test("familias: nueve destinos, accesos fijos en móvil y «Más» con el resto y la cuenta", async ({ browser }, testInfo) => {
  const { page, cerrar } = await familia(browser);
  const nav = page.getByRole("navigation", { name: "Familia", exact: true });

  if (!esMovil(testInfo)) {
    await expect(nav.getByRole("link")).toHaveCount(destinosFamilia.length);
    for (const [texto, href] of destinosFamilia) await expect(nav.getByRole("link", { name: texto, exact: true })).toHaveAttribute("href", href);
    await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
    await page.goto(`/familia/alumnos/${mateo}`);
    await expect(nav.getByRole("link", { name: "Inicio", exact: true })).toHaveAttribute("aria-current", "page");
    await cerrar();
    return;
  }

  await expect(nav.getByRole("link")).toHaveCount(3);
  for (const texto of ["Inicio", "Calendario", "Pagos"]) await expect(nav.getByRole("link", { name: texto, exact: true })).toBeVisible();
  const mas = nav.getByRole("button", { name: "Más", exact: true });
  await expect(mas).toBeVisible();

  // La ficha de un alumno cuelga de Inicio.
  await page.goto(`/familia/alumnos/${mateo}`);
  await expect(nav.getByRole("link", { name: "Inicio", exact: true })).toHaveAttribute("aria-current", "page");

  // Una sección dentro de «Más» marca el botón.
  await page.goto("/familia/documentos");
  await expect(mas).toHaveAttribute("aria-current", "true");
  await mas.click();
  const dialogo = page.getByRole("dialog");
  const resto = dialogo.getByRole("navigation", { name: "Más secciones" });
  await expect(resto.getByRole("link")).toHaveCount(6);
  for (const texto of ["Avisos", "Asistencia", "Documentos", "Galería", "Tienda", "WhatsApp"]) await expect(resto.getByRole("link", { name: texto, exact: true })).toBeVisible();
  await expect(resto.getByRole("link", { name: "Documentos", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(dialogo.getByText("familia.andrade@ejemplo.test")).toBeVisible();
  await expect(dialogo.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  await captura(page, testInfo, "familia-mas.png");
  await cerrar();
});

test("entrenador: cabecera compacta con rol y salida; la ficha vuelve a la semana", async ({ browser }, testInfo) => {
  const { page, cerrar } = await entrenador(browser);
  const cabecera = page.getByRole("banner");
  await expect(cabecera.getByText("Responsable", { exact: true })).toBeVisible();
  await expect(cabecera.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  await expect(cabecera.getByRole("link", { name: "Leones FC, ir a mi calendario" })).toHaveAttribute("href", "/entrenador/calendario");
  await expect(cabecera.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await captura(page, testInfo, "entrenador-cabecera.png");
  await cabecera.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/entrenador\/acceso$/);
  await cerrar();
});

test("menú móvil por teclado: foco inicial, Escape, botón Cerrar, retorno del foco y título al navegar", async ({ browser }, testInfo) => {
  test.skip(!esMovil(testInfo), "El menú desplegable solo existe por debajo de 1001 px.");
  const admin = await administracion(browser);
  const page = admin.page;

  // Escape cierra y devuelve el foco a «Menú».
  let { disparador, dialogo } = await abrirMenuConTeclado(page, "Menú");
  await page.keyboard.press("Escape");
  await expect(dialogo).toBeHidden();
  await expect(disparador).toBeFocused();
  await expect(disparador).toHaveAttribute("aria-expanded", "false");

  // El botón Cerrar, con teclado, también.
  ({ disparador, dialogo } = await abrirMenuConTeclado(page, "Menú"));
  await page.keyboard.press("Enter");
  await expect(dialogo).toBeHidden();
  await expect(disparador).toBeFocused();

  // El foco no sale del diálogo con Tab y al elegir una sección pasa a su título.
  ({ disparador, dialogo } = await abrirMenuConTeclado(page, "Menú"));
  const familias = dialogo.getByRole("link", { name: "Familias", exact: true });
  for (let i = 0; i < 6 && !(await familias.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(familias).toBeFocused();
  await captura(page, testInfo, "menu-teclado.png");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/familias$/);
  await expect(dialogo).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "Familias" })).toBeFocused();
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(false);
    if (await page.evaluate(() => document.activeElement?.tagName === "BODY")) break;
  }
  await admin.cerrar();

  // Familias: «Más» por teclado y título enfocado al llegar.
  const fam = await familia(browser);
  ({ disparador, dialogo } = await abrirMenuConTeclado(fam.page, "Más"));
  await fam.page.keyboard.press("Escape");
  await expect(disparador).toBeFocused();
  ({ dialogo } = await abrirMenuConTeclado(fam.page, "Más"));
  await dialogo.getByRole("link", { name: "Avisos", exact: true }).focus();
  await fam.page.keyboard.press("Enter");
  await expect(fam.page).toHaveURL(/\/familia\/avisos$/);
  await expect(fam.page.getByRole("heading", { level: 1, name: "Avisos" })).toBeFocused();
  await fam.cerrar();
});

test("escritorio por teclado: saltar al contenido y orden de la lateral", async ({ browser }, testInfo) => {
  test.skip(esMovil(testInfo), "La lateral solo aparece desde 1001 px.");
  const { page, cerrar } = await administracion(browser);
  await page.reload();
  await page.keyboard.press("Tab");
  const saltar = page.getByRole("link", { name: "Saltar al contenido" });
  await expect(saltar).toBeFocused();
  await expect(saltar).toBeInViewport();

  // Tras el enlace de salto, los catorce destinos en orden y después la salida.
  const orden: string[] = [];
  for (let i = 0; i <= destinosAdministracion.length; i++) {
    await page.keyboard.press("Tab");
    orden.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ""));
  }
  expect(orden).toEqual([...destinosAdministracion.map(([t]) => t), "Cerrar sesión"]);
  await page.keyboard.press("Shift+Tab");
  await captura(page, testInfo, "foco-lateral.png");

  // El enlace de salto lleva el foco al contenido.
  await page.reload();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#contenido")).toBeFocused();

  // Elegir una sección con teclado lleva el foco a su título.
  await page.getByRole("navigation", { name: "Administración" }).getByRole("link", { name: "Pagos", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/pagos$/);
  await expect(page.getByRole("heading", { level: 1, name: "Pagos" })).toBeFocused();
  await cerrar();
});

// Cada combinación tiene su diagnóstico y su captura. El ancho de 640
// también representa 1280 px al 200 % de zoom en escritorio.
for (const ancho of [320, 640]) {
  for (const [rol, entrar, rutas] of [
    ["admin", administracion, [...destinosAdministracion.map(([, ruta]) => ruta), `/admin/alumnos/${mateo}`]],
    ["familia", familia, [...destinosFamilia.map(([, ruta]) => ruta), `/familia/alumnos/${mateo}`]],
    ["entrenador", entrenador, ["/entrenador/calendario"]],
  ] as const) {
    test(`sin desborde a ${ancho} px en ${rol}`, async ({ browser }, testInfo) => {
      const { page, cerrar } = await entrar(browser);
      try {
        await page.setViewportSize({ width: ancho, height: 720 });
        for (const ruta of rutas) {
          await page.goto(ruta);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await sinDesborde(page);
        }
        await captura(page, testInfo, `${rol}-${ancho}.png`);
      } finally {
        await cerrar();
      }
    });
  }
}

test("la raíz de cada panel lleva a su inicio, también como destino tras iniciar sesión", async ({ browser, page }) => {
  // Sin sesión, la raíz pide acceso y conserva el destino.
  for (const [ruta, acceso] of [["/familia", "/acceso"], ["/entrenador", "/entrenador/acceso"], ["/admin", "/admin/acceso"]]) {
    await page.goto(ruta);
    await expect(page).toHaveURL(new RegExp(`${acceso}\\?siguiente=`));
  }
  // Con `siguiente=/familia` y `siguiente=/entrenador`, el acceso termina en el inicio y no en 404.
  const fam = await ingresar(browser, "/acceso?siguiente=/familia", "familia.andrade@ejemplo.test", /\/familia\/inicio$/);
  await expect(fam.page.getByRole("heading", { level: 1, name: /^Hola,/ })).toBeVisible();
  const respuesta = await fam.page.goto("/familia");
  expect(respuesta?.status()).toBe(200);
  await expect(fam.page).toHaveURL(/\/familia\/inicio$/);
  await fam.cerrar();
  const ent = await ingresar(browser, "/entrenador/acceso?siguiente=/entrenador", "entrenador.ruiz@ejemplo.test", /\/entrenador\/calendario$/);
  await ent.cerrar();
});

test("los enlaces directos a paneles de otro rol no muestran su navegación ni sus datos", async ({ browser, page }) => {
  // Sin sesión, cada panel pide su propio acceso.
  for (const [ruta, acceso] of [["/admin/pagos", "/admin/acceso"], ["/familia/pagos", "/acceso"], ["/entrenador/calendario", "/entrenador/acceso"]]) {
    await page.goto(ruta);
    await expect(page).toHaveURL(new RegExp(`${acceso}\\?siguiente=`));
  }

  const fam = await familia(browser);
  for (const ruta of ["/admin/pagos", "/admin/alumnos", "/entrenador/calendario", `/familia/alumnos/${tomas}`]) {
    const respuesta = await fam.page.goto(ruta);
    expect(respuesta?.status(), ruta).toBe(404);
    await expect(fam.page.getByRole("navigation", { name: "Administración" })).toHaveCount(0);
    await expect(fam.page.getByText("Tomás")).toHaveCount(0);
  }
  await fam.cerrar();

  const coach = await entrenador(browser);
  for (const ruta of ["/admin/pagos", "/admin/alumnos"]) {
    expect((await coach.page.goto(ruta))?.status(), ruta).toBe(404);
    await expect(coach.page.getByRole("navigation", { name: "Administración" })).toHaveCount(0);
  }
  await coach.cerrar();

  const admin = await administracion(browser);
  expect((await admin.page.goto("/entrenador/calendario"))?.status()).toBe(404);
  await admin.cerrar();
});

test("el control detecta un elemento que desborda el dispositivo", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.setContent('<meta name="viewport" content="width=device-width"><div style="width:450px">Prueba</div>');
  await expect(sinDesborde(page)).rejects.toThrow(/desborda/);
  await page.locator("div").evaluate((elemento) => elemento.style.width = "auto");
  await sinDesborde(page);
});
