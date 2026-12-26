import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { buscarEnListado } from "./datos-listados";
import { irA, cerrarSesion } from "./navegar";

// Datos sintéticos de supabase/seed.sql.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const benitez = "familia.benitez@ejemplo.test";
const carrera = "familia.carrera@ejemplo.test";
const familiaCarrera = "c0000000-0000-4000-8000-0000000000f1";
const bucket = "documentos-familias";

async function pdf() {
  const documento = await PDFDocument.create();
  documento.addPage();
  return Buffer.from(await documento.save());
}

// Cada proyecto (escritorio y móvil) usa nombres propios porque comparten la base.
function sufijo(testInfo: TestInfo) {
  const proyecto = testInfo.project.name === "móvil" ? "movil" : "escritorio";
  return `${proyecto}${Date.now().toString(36)}`;
}

function clienteApi() {
  process.loadEnvFile(".env.local");
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function clienteCon(email: string) {
  const cliente = clienteApi();
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  expect(error).toBeNull();
  return cliente;
}

// Alumno nuevo de la familia Carrera para que cada recorrido empiece sin documentos.
async function crearAlumnoCarrera(admin: SupabaseClient, nombres: string) {
  const categoria = await admin.from("categorias").select("id").eq("nombre", "Sub 11 masculino").single();
  const alta = await admin.rpc("admin_crear_alumno", { p_nombres: nombres, p_apellidos: "Carrera", p_categoria: categoria.data!.id, p_familia: familiaCarrera });
  expect(alta.error).toBeNull();
  return alta.data as string;
}

async function ingresar(browser: Browser, email: string, acceso = "/acceso") {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(acceso === "/acceso" ? /\/familia\/inicio$/ : /\/admin\/alumnos$/);
  return { page, cerrar: () => contexto.close() };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

test("la administración invita a un representante con un enlace de un solo uso", async ({ page, browser }, testInfo) => {
  const email = `representante.${sufijo(testInfo)}@ejemplo.test`;
  const admin = await ingresar(browser, administracion, "/admin/acceso");

  await irA(admin.page, "Administración", "Familias");
  await expect(admin.page.getByRole("heading", { name: "Familias" })).toBeVisible();
  await captura(admin.page, testInfo, "admin-familias.png");
  await buscarEnListado(admin.page, "Benítez");
  await admin.page.getByRole("link", { name: "Familia Benítez" }).click();
  await expect(admin.page.getByRole("heading", { name: "Familia Benítez" })).toBeVisible();
  await expect(admin.page.getByRole("list", { name: "Representantes" })).toContainText(benitez);

  const invitar = admin.page.getByRole("form", { name: "Invitar representante" });
  await invitar.getByLabel("Correo del representante").fill(benitez);
  await invitar.getByRole("button", { name: "Crear invitación" }).click();
  await expect(admin.page.getByRole("main").getByRole("alert")).toContainText("Ese correo ya tiene una cuenta");
  await invitar.getByLabel("Correo del representante").fill(email);
  await invitar.getByRole("button", { name: "Crear invitación" }).click();
  const enlace = await admin.page.getByLabel("Enlace de invitación").inputValue();
  expect(enlace).toMatch(/\/invitacion\/[A-Za-z0-9_-]{43}$/);
  await expect(admin.page.getByRole("list", { name: "Historial de invitaciones" }).getByRole("listitem").filter({ hasText: email })).toContainText("Pendiente");
  await captura(admin.page, testInfo, "admin-invitacion.png");

  if (testInfo.project.name === "móvil") {
    await admin.page.setViewportSize({ width: 320, height: 720 });
    await expect(admin.page.getByRole("button", { name: "Copiar enlace" })).toBeVisible();
    expect(await admin.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.setViewportSize({ width: 320, height: 720 });
  }

  // Sin sesión, quien recibe el enlace elige su contraseña y entra a su familia.
  await page.goto(new URL(enlace).pathname);
  await expect(page.getByRole("heading", { name: "Invitación" })).toBeVisible();
  await expect(page.getByText("Familia Benítez")).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByLabel("Contraseña nueva").fill("clave-nueva-2026");
  await page.getByLabel("Repite la contraseña").fill("clave-distinta");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByText("Las contraseñas no coinciden.")).toBeVisible();
  await captura(page, testInfo, "invitacion-error.png");
  await page.getByLabel("Contraseña nueva").fill("clave-nueva-2026");
  await page.getByLabel("Repite la contraseña").fill("clave-nueva-2026");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  await expect(page.getByRole("heading", { name: "Hola, Familia Benítez." })).toBeVisible();
  await expect(page.getByRole("list", { name: "Alumnos" }).getByRole("heading")).toHaveText(["Tomás Benítez"]);

  // El enlace ya no sirve, ni con otra sesión ni sin ella.
  const otro = await browser.newContext();
  const segunda = await otro.newPage();
  await segunda.goto(new URL(enlace).pathname);
  await expect(segunda.getByRole("main").getByRole("alert")).toHaveText("Esta invitación ya se usó. Si ya creaste tu contraseña, entra desde el acceso de familias.");
  await expect(segunda.getByLabel("Contraseña nueva")).toHaveCount(0);
  await captura(segunda, testInfo, "invitacion-usada.png");
  await segunda.goto("/invitacion/enlace-inventado");
  await expect(segunda.getByRole("main").getByRole("alert")).toContainText("No encontramos esta invitación.");
  await otro.close();

  // La nueva representante entra después con su contraseña.
  await cerrarSesion(page);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill("clave-nueva-2026");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);

  await admin.page.reload();
  await expect(admin.page.getByRole("list", { name: "Representantes" })).toContainText(email);
  await expect(admin.page.getByRole("list", { name: "Historial de invitaciones" }).getByRole("listitem").filter({ hasText: email })).toContainText("Aceptada");
  await admin.cerrar();
});

test("el registro abierto sigue cerrado y una invitación solo la crea la administración", async () => {
  const anonimo = clienteApi();
  const registro = await anonimo.auth.signUp({ email: `abierto.${Date.now()}@ejemplo.test`, password: "clave-abierta-2026" });
  expect(registro.error?.message).toMatch(/signups not allowed|disabled/i);
  expect((await anonimo.rpc("admin_invitar_representante", { p_familia: familiaCarrera, p_email: "x@ejemplo.test" })).error?.code).toBe("42501");
  expect((await anonimo.from("invitaciones").select("id")).error?.code).toBe("42501");

  const familia = await clienteCon(benitez);
  expect((await familia.rpc("admin_invitar_representante", { p_familia: familiaCarrera, p_email: "x@ejemplo.test" })).error?.code).toBe("42501");
  expect((await familia.from("invitaciones").select("id")).data).toEqual([]);
  const consulta = await anonimo.rpc("consultar_invitacion", { p_token: "A".repeat(43) }).single();
  expect(consulta.data).toEqual({ estado: "no_existe", familia: null, email: null, caduca_en: null });
});

test("la familia sube un documento, recibe una corrección y lo sustituye conservando el historial", async ({ browser, request }, testInfo) => {
  const admin = await clienteCon(administracion);
  const nombres = `Doc ${sufijo(testInfo)}`;
  const alumno = `${nombres} Carrera`;
  const alumnoId = await crearAlumnoCarrera(admin, nombres);

  try {
    const familia = await ingresar(browser, carrera);
    const tarjeta = familia.page.getByRole("list", { name: "Alumnos" }).getByRole("listitem").filter({ hasText: alumno });
    await expect(tarjeta).toContainText("Documentos: 3 por subir.");
    await tarjeta.getByRole("link", { name: "Documentos" }).click();
    await expect(familia.page).toHaveURL(new RegExp(`/familia/documentos\\?alumno=${alumnoId}$`));
    await expect(familia.page.getByRole("heading", { name: alumno, level: 2 })).toBeVisible();
    const certificado = familia.page.getByRole("listitem").filter({ has: familia.page.getByRole("heading", { name: "Certificado médico" }) });

    // Un archivo que no es PDF ni imagen se rechaza aunque lo parezca.
    const formulario = familia.page.getByRole("form", { name: `Certificado médico de ${nombres}` });
    await formulario.getByLabel("Archivo").setInputFiles({ name: "falso.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html>no</html>") });
    await formulario.getByRole("button", { name: "Subir documento" }).click();
    await expect(formulario.getByRole("alert")).toHaveText("Sube el documento en PDF, JPG o PNG.");

    const contenido = await pdf();
    await formulario.getByLabel("Archivo").setInputFiles({ name: "certificado.pdf", mimeType: "application/pdf", buffer: contenido });
    await formulario.getByRole("button", { name: "Subir documento" }).click();
    await expect(certificado.getByText("En revisión", { exact: true })).toBeVisible();
    await expect(certificado.getByRole("link", { name: "certificado.pdf" })).toBeVisible();
    const archivoV1 = (await certificado.getByRole("link", { name: "certificado.pdf" }).getAttribute("href"))!;
    expect(archivoV1).toMatch(/^\/archivos\/[0-9a-f-]{36}$/);
    await captura(familia.page, testInfo, "familia-documento-subido.png");

    // La familia abre su archivo; otra familia y una sesión ausente reciben 404.
    const propio = await familia.page.request.get(archivoV1);
    expect(propio.status()).toBe(200);
    expect(propio.headers()["content-type"]).toBe("application/pdf");
    expect(propio.headers()["cache-control"]).toContain("no-store");
    expect(propio.headers()["content-disposition"]).toMatch(/^attachment/);
    expect(await propio.body()).toEqual(contenido);
    expect((await request.get(archivoV1)).status()).toBe(404);
    const otra = await ingresar(browser, benitez);
    expect((await otra.page.request.get(archivoV1)).status()).toBe(404);
    await otra.page.goto(`/familia/documentos?alumno=${alumnoId}`);
    await expect(otra.page.getByText(nombres)).toHaveCount(0);
    await otra.cerrar();

    // La administración pide una corrección.
    const personal = await ingresar(browser, administracion, "/admin/acceso");
    await irA(personal.page, "Administración", "Documentos");
    await buscarEnListado(personal.page, alumno);
    const pendiente = personal.page.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: alumno });
    await expect(pendiente).toContainText("Certificado médico");
    expect((await personal.page.request.get(archivoV1)).status()).toBe(200);
    await captura(personal.page, testInfo, "admin-documentos.png");
    const corregir = personal.page.getByRole("form", { name: `Pedir corrección de Certificado médico de ${alumno}` });
    await corregir.getByRole("button", { name: "Pedir corrección" }).click();
    await expect(corregir.getByRole("alert")).toHaveText("Escribe qué debe corregir la familia.");
    await corregir.getByLabel("Qué debe corregir la familia").fill("La fecha del certificado no se lee.");
    await corregir.getByRole("button", { name: "Pedir corrección" }).click();
    await expect(pendiente).toHaveCount(0);
    await personal.page.getByRole("link", { name: "Corrección pedida" }).click();
    await expect(personal.page.getByRole("listitem").filter({ hasText: alumno })).toContainText("La fecha del certificado no se lee.");

    // La familia ve la observación y sustituye el archivo.
    await familia.page.reload();
    await expect(certificado.getByText("Corrección pedida", { exact: true })).toBeVisible();
    await expect(certificado.getByRole("note")).toContainText("La fecha del certificado no se lee.");
    await captura(familia.page, testInfo, "familia-documento-observado.png");
    const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } }).png().toBuffer();
    await formulario.getByLabel("Archivo nuevo").setInputFiles({ name: "certificado-legible.png", mimeType: "image/png", buffer: png });
    await formulario.getByRole("button", { name: "Sustituir documento" }).click();
    await expect(certificado.getByText("En revisión", { exact: true })).toBeVisible();
    await expect(certificado.getByRole("link", { name: "certificado-legible.png" })).toBeVisible();
    await certificado.getByText("Versiones anteriores (1)").click();
    const anteriores = certificado.getByRole("list", { name: "Versiones anteriores de Certificado médico" });
    await expect(anteriores).toContainText("certificado.pdf");
    await expect(anteriores).toContainText("Corrección pedida: La fecha del certificado no se lee.");
    await captura(familia.page, testInfo, "familia-documento-sustituido.png");
    expect((await familia.page.request.get(archivoV1)).status()).toBe(200);

    // La administración aprueba la versión nueva; la familia ya no puede cambiarla.
    await personal.page.getByRole("link", { name: "Por revisar" }).click();
    await personal.page.getByRole("form", { name: `Aprobar Certificado médico de ${alumno}` }).getByRole("button", { name: "Aprobar" }).click();
    await expect(personal.page.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: alumno })).toHaveCount(0);
    await personal.page.goto(`/admin/alumnos/${alumnoId}`);
    const historial = personal.page.getByRole("list", { name: "Historial de cambios" });
    await expect(historial).toContainText("Documento aprobado: Certificado médico (versión 2)");
    await expect(historial).toContainText("Corrección pedida: Certificado médico (versión 1): La fecha del certificado no se lee.");
    await personal.cerrar();

    await familia.page.reload();
    await expect(certificado.getByText("Aprobado", { exact: true })).toBeVisible();
    await expect(formulario).toHaveCount(0);
    await familia.cerrar();
  } finally {
    await admin.rpc("admin_archivar_alumno", { p_alumno: alumnoId, p_archivar: true });
  }
});

test("Storage bloquea el acceso directo y la descarga verifica la relación vigente", async ({ request, browser }, testInfo) => {
  const admin = await clienteCon(administracion);
  const nombres = `Api ${sufijo(testInfo)}`;
  const alumnoId = await crearAlumnoCarrera(admin, nombres);
  const familia = await ingresar(browser, carrera);

  try {
    await familia.page.goto(`/familia/documentos?alumno=${alumnoId}`);
    const formulario = familia.page.getByRole("form", { name: `Documento de identidad de ${nombres}` });
    await formulario.getByLabel("Archivo").setInputFiles({ name: "identidad.pdf", mimeType: "application/pdf", buffer: await pdf() });
    await formulario.getByRole("button", { name: "Subir documento" }).click();
    const archivo = familia.page.getByRole("link", { name: "identidad.pdf" });
    await expect(archivo).toBeVisible();
    const enlace = (await archivo.getAttribute("href"))!;
    const id = enlace.split("/").at(-1)!;
    const propia = await clienteCon(carrera);
    const version = await propia.from("documento_versiones").select("ruta").eq("id", id).single();
    expect(version.error).toBeNull();
    const ruta = version.data!.ruta;

    const otra = await clienteCon(benitez);
    for (const cliente of [propia, otra, admin, clienteApi()]) {
      expect((await cliente.storage.from(bucket).download(ruta)).error).not.toBeNull();
      expect((await cliente.storage.from(bucket).createSignedUrl(ruta, 60)).error).not.toBeNull();
      expect((await cliente.storage.from(bucket).list(alumnoId)).data ?? []).toEqual([]);
    }
    expect((await otra.from("documento_versiones").select("id").eq("id", id)).data).toEqual([]);
    expect((await otra.from("documentos").select("id").eq("alumno_id", alumnoId)).data).toEqual([]);
    expect((await propia.storage.from(bucket).upload(`${alumnoId}/${crypto.randomUUID()}.pdf`, await pdf(), {
      contentType: "application/pdf",
    })).error).not.toBeNull();
    expect((await propia.rpc("familia_registrar_documento", {
      p_usuario: (await propia.auth.getUser()).data.user!.id, p_alumno: alumnoId,
      p_tipo: crypto.randomUUID(), p_ruta: ruta, p_nombre: "identidad.pdf",
    })).error?.code).toBe("42501");

    expect((await request.get(enlace)).status()).toBe(404);
    expect((await familia.page.request.get(enlace)).status()).toBe(200);
    expect((await admin.rpc("admin_desvincular_familia", { p_alumno: alumnoId, p_familia: familiaCarrera })).error).toBeNull();
    expect((await familia.page.request.get(enlace)).status()).toBe(404);
  } finally {
    await familia.cerrar();
    await admin.rpc("admin_archivar_alumno", { p_alumno: alumnoId, p_archivar: true });
  }
});
