import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";

// T019: foto privada de perfil. Familia y alumno ficticios creados en la prueba
// para cada proyecto; la otra familia y la administración son las de supabase/seed.sql.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const benitez = "familia.benitez@ejemplo.test";
const bucket = "fotos-perfil";

function servicio() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Ilustración sintética apaisada, con datos de cámara y ubicación ficticios
// que el servidor debe eliminar.
async function ilustracion(fondo: string, figura: string, texto: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">
    <rect width="1200" height="900" fill="${fondo}"/>
    <circle cx="600" cy="330" r="150" fill="${figura}"/>
    <rect x="400" y="500" width="400" height="400" rx="180" fill="${figura}"/>
    <text x="40" y="80" font-family="sans-serif" font-size="48" fill="#ffffff">${texto}</text>
  </svg>`;
  return sharp(Buffer.from(svg))
    .jpeg({ quality: 90 })
    .withExifMerge({
      IFD0: { Make: "Camara ficticia", Model: "Modelo de prueba" },
      IFD3: { GPSLatitudeRef: "S", GPSLatitude: "0/1 13/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "78/1 21/1 0/1" },
    })
    .toBuffer();
}

async function ingresar(browser: Browser, email: string, acceso = "/acceso") {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(acceso === "/acceso" ? /\/familia\/inicio$/ : /\/admin\/alumnos$/);
  return { page, contexto };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(`${nombre}.png`), fullPage: true });
}

async function familiaFicticia(db: SupabaseClient, testInfo: TestInfo) {
  const correo = `foto-${randomUUID()}@ejemplo.test`;
  const usuario = await db.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familia = randomUUID();
  const alumno = randomUUID();
  const apellidos = `Salazar ${testInfo.project.name === "móvil" ? "Móvil" : "Escritorio"} ${familia.slice(0, 4)}`;
  expect((await db.from("familias").insert({ id: familia, nombre: `Familia ${apellidos}` })).error).toBeNull();
  expect((await db.from("familia_miembros").insert({ familia_id: familia, user_id: usuario.data.user!.id })).error).toBeNull();
  const { data: categoria } = await db.from("categorias").select("id").eq("nombre", "Sub 10 femenino").single();
  expect((await db.from("alumnos").insert({ id: alumno, nombres: "Valentina", apellidos, categoria_id: categoria!.id })).error).toBeNull();
  expect((await db.from("familia_alumnos").insert({ familia_id: familia, alumno_id: alumno })).error).toBeNull();
  return { correo, familia, alumno, nombre: `Valentina ${apellidos}` };
}

// Guarda una foto desde la tarjeta y devuelve la URL de la versión nueva.
async function guardar(page: Page, archivo: Buffer, nombre: string, mensaje: string, boton: string) {
  const tarjeta = page.getByRole("region", { name: "Foto de perfil" });
  await tarjeta.getByLabel(/^Foto( nueva)?$/).setInputFiles({ name: nombre, mimeType: "image/jpeg", buffer: archivo });
  await expect(tarjeta.getByRole("group", { name: "Vista previa del recorte" })).toBeVisible();
  await tarjeta.getByRole("button", { name: boton }).click();
  await expect(tarjeta.getByRole("status")).toHaveText(mensaje);
  return srcFoto(tarjeta.getByRole("img", { name: /^Foto de / }));
}

async function srcFoto(imagen: ReturnType<Page["getByRole"]>) {
  await expect(imagen).toBeVisible();
  const src = await imagen.getAttribute("src");
  expect(src).toMatch(/^\/fotos\/[0-9a-f-]{36}$/);
  return src!;
}

async function estado(page: Page, url: string) {
  return (await page.request.get(url)).status();
}

test("foto de perfil: carga con recorte, fichas, sustitución, retiro, vínculo revocado y acceso ajeno", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const db = servicio();
  const datos = await familiaFicticia(db, testInfo);
  const familia = await ingresar(browser, datos.correo);
  const page = familia.page;

  await page.goto(`/familia/documentos?alumno=${datos.alumno}`);
  const tarjeta = page.getByRole("region", { name: "Foto de perfil" });
  await expect(tarjeta.getByText("Sin foto", { exact: true })).toBeVisible();
  await expect(tarjeta.getByRole("img", { name: `${datos.nombre} sin foto` })).toHaveText("VS");
  await captura(page, testInfo, "01-familia-sin-foto");

  // Errores del selector: archivo que no es una imagen y foto demasiado pesada. El campo queda vacío para reintentar.
  const campo = tarjeta.getByLabel("Foto", { exact: true });
  await campo.setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<html><script>alert(1)</script>") });
  await expect(tarjeta.getByRole("alert")).toHaveText("No pudimos abrir la foto. Elige otra imagen.");
  await campo.setInputFiles({ name: "grande.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(4 * 1024 * 1024 + 1) });
  await expect(tarjeta.getByRole("alert")).toHaveText("La foto pesa más de 4 MB. Elige una más liviana.");
  await campo.setInputFiles({ name: "animacion.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(tarjeta.getByRole("alert")).toHaveText("Elige una foto en JPG, PNG o WebP.");
  await expect(campo).toHaveValue("");
  await expect(tarjeta.getByRole("group", { name: "Vista previa del recorte" })).toHaveCount(0);
  // Guardar sin foto: el servidor responde sin cambiar nada.
  await tarjeta.getByRole("button", { name: "Guardar foto" }).click();
  await expect(tarjeta.getByRole("alert")).toHaveText("Elige una foto.");

  // Carga con recorte: acercar y mover con teclado.
  await campo.setInputFiles({ name: "valentina.jpg", mimeType: "image/jpeg", buffer: await ilustracion("#151719", "#B5121B", "Foto de prueba 1") });
  const marco = tarjeta.getByRole("group", { name: "Vista previa del recorte" });
  await expect(marco).toBeVisible();
  await expect(tarjeta.getByRole("alert")).toHaveCount(0);
  await tarjeta.getByLabel("Acercar").fill("1.5");
  await marco.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await expect(marco).toBeFocused();
  const recorte = await tarjeta.locator('input[name^="recorte_"]').evaluateAll((campos) =>
    Object.fromEntries(campos.map((c) => [(c as HTMLInputElement).name, Number((c as HTMLInputElement).value)])),
  );
  // 1200 × 900 a 1,5×: 3:4 de 450 × 600 px, desplazado a la izquierda y arriba del centro.
  expect(recorte.recorte_ancho).toBeCloseTo(0.375, 3);
  expect(recorte.recorte_alto).toBeCloseTo(0.6667, 3);
  expect(recorte.recorte_x).toBeLessThan(0.3125);
  expect(recorte.recorte_y).toBeLessThan(0.1667);
  await captura(page, testInfo, "02-familia-recorte");
  await tarjeta.getByRole("button", { name: "Guardar foto" }).click();
  await expect(tarjeta.getByRole("status")).toHaveText("Foto guardada.");
  await expect(marco).toHaveCount(0);
  const v1 = await srcFoto(tarjeta.getByRole("img", { name: `Foto de ${datos.nombre}` }));
  await expect(tarjeta.getByText("Visible en la ficha")).toBeVisible();

  const respuesta = await page.request.get(v1);
  expect(respuesta.status()).toBe(200);
  expect(respuesta.headers()["content-type"]).toBe("image/jpeg");
  expect(respuesta.headers()["cache-control"]).toBe("private, no-store");
  const guardada = await sharp(await respuesta.body()).metadata();
  expect(guardada).toMatchObject({ format: "jpeg", width: 450, height: 600 });
  expect(guardada.exif).toBeUndefined();
  expect((await respuesta.body()).includes("Camara ficticia")).toBe(false);
  await captura(page, testInfo, "03-familia-foto-guardada");

  // Ficha familiar con la misma versión.
  await page.goto(`/familia/alumnos/${datos.alumno}`);
  expect(await srcFoto(page.getByRole("img", { name: `Foto de ${datos.nombre}` }))).toBe(v1);
  await captura(page, testInfo, "04-familia-ficha");

  // Ficha administrativa con la misma versión.
  const admin = await ingresar(browser, administracion, "/admin/acceso");
  await admin.page.goto(`/admin/alumnos/${datos.alumno}`);
  expect(await srcFoto(admin.page.getByRole("img", { name: `Foto de ${datos.nombre}` }))).toBe(v1);
  expect(await estado(admin.page, v1)).toBe(200);
  await captura(admin.page, testInfo, "05-admin-ficha");

  // Otra familia, sin sesión, identificador inventado o no válido: 404.
  const otra = await ingresar(browser, benitez);
  expect(await estado(otra.page, v1)).toBe(404);
  const anonimo = await browser.newContext();
  expect((await anonimo.request.get(v1)).status()).toBe(404);
  expect(await estado(page, `/fotos/${randomUUID()}`)).toBe(404);
  expect(await estado(page, "/fotos/..%2F..%2Fetc")).toBe(404);

  // Sustitución: la URL anterior deja de servir para todos y su objeto se elimina.
  await page.goto(`/familia/documentos?alumno=${datos.alumno}`);
  const v2 = await guardar(page, await ilustracion("#555B63", "#F5F6F7", "Foto de prueba 2"), "valentina-2.jpg", "Foto sustituida.", "Sustituir foto");
  expect(v2).not.toBe(v1);
  expect(await estado(page, v1)).toBe(404);
  expect(await estado(admin.page, v1)).toBe(404);
  expect(await estado(page, v2)).toBe(200);
  const objetos = async () => (await db.storage.from(bucket).list(datos.alumno)).data!.map((o) => o.name);
  const { data: vigente } = await db.from("fotos_perfil").select("ruta").eq("id", v2.split("/").pop()!).single();
  expect((await objetos()).map((nombre) => `${datos.alumno}/${nombre}`)).toEqual([vigente!.ruta]);
  await admin.page.reload();
  expect(await srcFoto(admin.page.getByRole("img", { name: `Foto de ${datos.nombre}` }))).toBe(v2);
  await captura(page, testInfo, "06-familia-foto-sustituida");

  // Retiro por la familia: vuelven las iniciales en ambas fichas.
  await tarjeta.getByRole("button", { name: "Retirar foto" }).click();
  await expect(tarjeta.getByRole("status")).toHaveText("Foto retirada.");
  await expect(tarjeta.getByRole("img", { name: `${datos.nombre} sin foto` })).toBeVisible();
  expect(await estado(page, v2)).toBe(404);
  expect(await objetos()).toEqual([]);
  await admin.page.reload();
  await expect(admin.page.getByRole("img", { name: `${datos.nombre} sin foto` })).toBeVisible();
  await expect(admin.page.getByRole("region", { name: "Foto de perfil" })).toContainText("Todavía no tiene foto. La familia puede subirla desde Documentos.");

  // Retiro por la administración, con motivo obligatorio y en el historial.
  const v3 = await guardar(page, await ilustracion("#B5121B", "#151719", "Foto de prueba 3"), "valentina-3.jpg", "Foto guardada.", "Guardar foto");
  await admin.page.reload();
  const seccion = admin.page.getByRole("region", { name: "Foto de perfil" });
  await seccion.getByRole("button", { name: "Retirar foto" }).click();
  await expect(seccion.getByRole("alert")).toHaveText("Escribe el motivo del retiro.");
  await seccion.getByLabel("Motivo del retiro").fill("Pedido de la familia");
  await seccion.getByRole("button", { name: "Retirar foto" }).click();
  await expect(seccion.getByRole("status")).toHaveText("Foto retirada.");
  expect(await estado(page, v3)).toBe(404);
  const historial = admin.page.getByRole("list", { name: "Historial de cambios" });
  await expect(historial).toContainText("Foto de perfil retirada por la administración. Motivo: Pedido de la familia");
  await expect(historial).toContainText("Foto de perfil retirada por la familia");
  await expect(historial).toContainText("Foto de perfil sustituida por la familia");
  await captura(admin.page, testInfo, "07-admin-retiro");
  await page.reload();
  await expect(tarjeta.getByRole("img", { name: `${datos.nombre} sin foto` })).toBeVisible();

  // Vínculo revocado: la familia deja de ver la foto y al alumno; la administración la conserva.
  const v4 = await guardar(page, await ilustracion("#151719", "#B5121B", "Foto de prueba 4"), "valentina-4.jpg", "Foto guardada.", "Guardar foto");
  expect(
    (await db.from("familia_alumnos").update({ revocado_en: new Date().toISOString() }).eq("familia_id", datos.familia).eq("alumno_id", datos.alumno))
      .error,
  ).toBeNull();
  expect(await estado(page, v4)).toBe(404);
  await page.goto("/familia/documentos");
  await expect(page.getByText("Tu cuenta todavía no tiene alumnos vinculados.")).toBeVisible();
  expect(await estado(admin.page, v4)).toBe(200);

  // Pérdida de sesión: la misma URL deja de servirse.
  await familia.contexto.clearCookies();
  expect(await estado(page, v4)).toBe(404);

  await Promise.all([familia.contexto.close(), admin.contexto.close(), otra.contexto.close(), anonimo.close()]);
});
