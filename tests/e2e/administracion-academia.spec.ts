import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { buscarEnListado } from "./datos-listados";
import { irA } from "./navegar";

// Datos sintéticos de supabase/seed.sql.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const carrera = "familia.carrera@ejemplo.test";
const benitez = "familia.benitez@ejemplo.test";
const andrade = "familia.andrade@ejemplo.test";

// Cada proyecto (escritorio y móvil) usa nombres propios porque comparten la base.
function sufijo(testInfo: TestInfo) {
  const proyecto = testInfo.project.name === "móvil" ? "Movil" : "Escritorio";
  return `${proyecto} ${Date.now().toString(36)}`;
}

async function ingresarAdministracion(page: Page) {
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill(administracion);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
}

async function alumnosDeFamilia(browser: Browser, email: string) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  return { page, cerrar: () => contexto.close() };
}

async function sinDesbordeHorizontal(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  await sinDesbordeHorizontal(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

test("sin sesión o con una cuenta familiar no hay acceso administrativo", async ({ page }, testInfo) => {
  for (const ruta of ["/admin", "/admin/alumnos", "/admin/organizacion"]) {
    await page.goto(ruta);
    await expect(page).toHaveURL(/\/admin\/acceso\?siguiente=/);
    await expect(page.getByRole("heading", { name: "Acceso administración" })).toBeVisible();
  }

  // Una familia no entra por el acceso del personal y no conserva sesión.
  await page.getByLabel("Correo electrónico").fill(andrade);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Esta cuenta no tiene acceso a la administración.");
  await captura(page, testInfo, "admin-acceso-familia.png");

  // Con sesión familiar, las rutas administrativas responden 404 sin navegación ni datos.
  const familia = await alumnosDeFamilia(page.context().browser()!, andrade);
  for (const ruta of ["/admin/alumnos", "/admin/organizacion", "/admin/alumnos/b0000000-0000-4000-8000-0000000000a1"]) {
    const respuesta = await familia.page.goto(ruta);
    expect(respuesta?.status()).toBe(404);
    await expect(familia.page.getByRole("heading", { name: "Página no disponible" })).toBeVisible();
    await expect(familia.page.getByRole("navigation", { name: "Administración" })).toHaveCount(0);
    await expect(familia.page.getByText("Tomás")).toHaveCount(0);
  }
  await familia.cerrar();
});

test("la API rechaza las funciones administrativas sin rol de administración", async () => {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  const clave = process.env.SUPABASE_PUBLISHABLE_KEY!;
  const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

  const anonimo = createClient(url, clave, opciones);
  const sinSesion = await anonimo.rpc("admin_guardar_categoria", { p_id: null, p_nombre: "Intrusa", p_orden: 1 });
  expect(sinSesion.error?.code).toBe("42501");

  const familia = createClient(url, clave, opciones);
  expect((await familia.auth.signInWithPassword({ email: andrade, password })).error).toBeNull();
  expect((await familia.rpc("es_administrador")).data).toBe(false);
  const categorias = await familia.from("categorias").select("id").limit(1).single();
  const alta = await familia.rpc("admin_crear_alumno", { p_nombres: "Intruso", p_apellidos: "Andrade", p_categoria: categorias.data!.id });
  expect(alta.error?.code).toBe("42501");
  const archivo = await familia.rpc("admin_archivar_alumno", { p_alumno: "a0000000-0000-4000-8000-0000000000a1", p_archivar: true });
  expect(archivo.error?.code).toBe("42501");
  expect((await familia.from("grupos").select("id")).data).toEqual([]);
  expect((await familia.from("registro_cambios").select("id")).data).toEqual([]);
});

test("alta, vínculo familiar, cambio de grupo y archivo/restauración", async ({ page, browser }, testInfo) => {
  const nombres = `Emilia ${sufijo(testInfo)}`;
  const nombreCompleto = `${nombres} Carrera`;

  await ingresarAdministracion(page);
  // Escritorio: lateral visible. Móvil: la navegación está tras «Menú».
  await expect(page.getByRole("navigation", { name: "Administración" }).or(page.getByRole("button", { name: "Menú" }))).toBeVisible();
  await buscarEnListado(page, "andrade");
  await expect(page.getByRole("rowheader", { name: "Andrade, Mateo" })).toBeVisible();
  await captura(page, testInfo, "admin-alumnos.png");

  // Alta con familia y grupo.
  await page.getByRole("link", { name: "Nuevo alumno" }).click();
  await expect(page.getByRole("heading", { name: "Nuevo alumno" })).toBeVisible();
  await page.getByRole("button", { name: "Crear alumno" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Escribe los nombres.");
  await expect(page.getByLabel("Nombres")).toBeFocused();
  await page.getByLabel("Nombres").fill(nombres);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await page.getByLabel("Apellidos").fill("Carrera");
  await page.getByLabel("Categoría").selectOption({ label: "Sub 12 masculino" });
  await page.getByLabel("Familia").selectOption({ label: "Familia Carrera" });
  await page.getByLabel("Grupo en Puembo").selectOption({ label: "Sub 12 masculino A" });
  await captura(page, testInfo, "admin-nuevo-alumno.png");
  await page.getByRole("button", { name: "Crear alumno" }).click();

  await expect(page).toHaveURL(/\/admin\/alumnos\/[0-9a-f-]{36}(\?creado=1)?$/);
  const ficha = new URL(page.url()).pathname;
  const alumnoId = ficha.split("/").pop()!;
  await expect(page.getByRole("heading", { name: nombreCompleto })).toBeVisible();
  await expect(page.getByText("Alumno creado.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${ficha}$`));
  await expect(page.getByRole("list", { name: "Familias vinculadas" })).toContainText("Familia Carrera");
  await expect(page.getByText("Grupo actual: Sub 12 masculino A.")).toBeVisible();

  // La familia vinculada lo ve; otra familia no lo ve ni por enlace directo.
  const vinculada = await alumnosDeFamilia(browser, carrera);
  await expect(vinculada.page.getByRole("list", { name: "Alumnos" }).getByRole("heading", { name: nombreCompleto })).toBeVisible();
  const otra = await alumnosDeFamilia(browser, benitez);
  await expect(otra.page.getByText(nombres)).toHaveCount(0);
  expect((await otra.page.goto(`/familia/alumnos/${alumnoId}`))?.status()).toBe(404);
  await otra.cerrar();

  // Corrección de datos.
  const datos = page.getByRole("form", { name: "Datos del alumno" });
  await datos.getByLabel("Nombres").fill(`${nombres} Sofía`);
  await datos.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(datos.getByRole("status")).toHaveText("Datos guardados.");
  await expect(page.getByRole("heading", { name: `${nombres} Sofía Carrera` })).toBeVisible();

  // Cambio de grupo con historial.
  const grupo = page.getByRole("form", { name: "Grupo" });
  await grupo.getByLabel("Nuevo grupo").selectOption({ label: "Sub 12 masculino B" });
  await grupo.getByRole("button", { name: "Cambiar de grupo" }).click();
  await expect(page.getByText("Grupo actual: Sub 12 masculino B.")).toBeVisible();
  const historialGrupos = page.getByRole("list", { name: "Historial de grupos" }).getByRole("listitem");
  await expect(historialGrupos).toHaveCount(2);
  await expect(historialGrupos.nth(0)).toContainText("Sub 12 masculino B");
  await expect(historialGrupos.nth(0)).toContainText("actual");
  await expect(historialGrupos.nth(1)).toContainText("Sub 12 masculino A");
  await expect(page.getByRole("list", { name: "Historial de cambios" })).toContainText("Cambio de grupo: Sub 12 masculino A → Sub 12 masculino B");

  // Archivar: la familia deja de verlo; el identificador no cambia.
  await page.getByRole("button", { name: "Archivar alumno" }).click();
  await expect(page.getByText("Archivado", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Restaurar alumno" })).toBeVisible();
  await expect(datos.getByRole("button", { name: "Guardar corrección" })).toBeDisabled();
  await captura(page, testInfo, "admin-alumno-archivado.png");
  await vinculada.page.reload();
  await expect(vinculada.page.getByText(nombres)).toHaveCount(0);
  expect((await vinculada.page.goto(`/familia/alumnos/${alumnoId}`))?.status()).toBe(404);

  await page.goto("/admin/alumnos?estado=archivados");
  await buscarEnListado(page, nombres);
  await page.getByRole("link", { name: `Carrera, ${nombres} Sofía` }).click();
  await expect(page).toHaveURL(new RegExp(`${ficha}\\?volver=`));
  await page.getByRole("link", { name: "Volver a alumnos" }).click();
  await expect(page.getByRole("search").getByRole("searchbox")).toHaveValue(nombres);
  await page.getByRole("link", { name: `Carrera, ${nombres} Sofía` }).click();
  await page.getByRole("button", { name: "Restaurar alumno" }).click();
  await expect(page.getByRole("button", { name: "Archivar alumno" })).toBeVisible();
  await expect(page.getByText("Grupo actual: Sub 12 masculino B.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Historial de grupos" }).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("list", { name: "Historial de cambios" }).getByRole("listitem")).toHaveCount(8);
  await captura(page, testInfo, "admin-alumno-restaurado.png");

  // Tras restaurar, la familia lo vuelve a ver con el mismo identificador y los datos corregidos.
  const detalle = await vinculada.page.goto(`/familia/alumnos/${alumnoId}`);
  expect(detalle?.status()).toBe(200);
  await expect(vinculada.page.getByRole("heading", { name: `${nombres} Sofía Carrera` })).toBeVisible();
  await vinculada.cerrar();
});

test("la administración edita categorías y grupos", async ({ page }, testInfo) => {
  const marca = sufijo(testInfo);
  const categoria = `Sub 9 ${marca}`;
  const grupo = `Grupo ${marca}`;

  await ingresarAdministracion(page);
  await irA(page, "Administración", "Categorías y grupos");
  await expect(page.getByRole("heading", { name: "Categorías y grupos", level: 1 })).toBeVisible();

  const nuevaCategoria = page.getByRole("form", { name: "Nueva categoría" });
  await nuevaCategoria.getByLabel("Nombre").fill("sub 12 MASCULINO");
  await nuevaCategoria.getByRole("button", { name: "Crear categoría" }).click();
  await expect(nuevaCategoria.getByRole("alert")).toHaveText("Ya existe una categoría con ese nombre.");
  await nuevaCategoria.getByLabel("Nombre").fill(categoria);
  await nuevaCategoria.getByLabel("Orden").fill("5");
  await nuevaCategoria.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.getByRole("form", { name: `Categoría ${categoria}` })).toBeVisible();

  const nuevoGrupo = page.getByRole("form", { name: "Nuevo grupo" });
  await nuevoGrupo.getByLabel("Nombre").fill(grupo);
  await nuevoGrupo.getByLabel("Categoría").selectOption({ label: categoria });
  await nuevoGrupo.getByRole("button", { name: "Crear grupo" }).click();
  const filaGrupo = page.getByRole("form", { name: `Grupo ${grupo}` });
  await expect(filaGrupo).toBeVisible();

  await filaGrupo.getByLabel("Nombre").fill(`${grupo} martes`);
  await filaGrupo.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("form", { name: `Grupo ${grupo} martes` })).toBeVisible();

  // Una categoría con grupos activos no se archiva; el grupo sí, y se restaura.
  await page.getByRole("form", { name: `Archivar ${categoria}` }).getByRole("button", { name: "Archivar" }).click();
  await expect(page.getByRole("form", { name: `Archivar ${categoria}` }).getByRole("alert")).toHaveText(
    "Archiva o mueve primero los grupos activos de esta categoría.",
  );
  await page.getByRole("form", { name: `Archivar ${grupo} martes` }).getByRole("button", { name: "Archivar" }).click();
  await expect(page.getByRole("form", { name: `Restaurar ${grupo} martes` })).toBeVisible();
  await expect(page.getByRole("form", { name: `Grupo ${grupo} martes` }).getByLabel("Nombre")).toBeDisabled();
  await captura(page, testInfo, "admin-organizacion.png");
  await page.getByRole("form", { name: `Restaurar ${grupo} martes` }).getByRole("button", { name: "Restaurar" }).click();
  await expect(page.getByRole("form", { name: `Archivar ${grupo} martes` })).toBeVisible();

  // El grupo nuevo aparece al dar de alta un alumno.
  await page.goto("/admin/alumnos/nuevo");
  await expect(page.getByLabel("Grupo en Puembo").locator("option", { hasText: `${grupo} martes` })).toHaveCount(1);
});
