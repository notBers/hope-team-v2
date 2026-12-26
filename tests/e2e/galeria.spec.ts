import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";

// T026: galería privada. Grupo, familias y alumnos ficticios creados en la
// prueba para cada proyecto; la administración y el entrenador son los de
// supabase/seed.sql. Las fotos son ilustraciones sintéticas.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const entrenador = "entrenador.ruiz@ejemplo.test";
const bucket = "galeria";

function servicio() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Ilustración sintética con datos de cámara y ubicación ficticios que el
// servidor debe eliminar.
async function ilustracion(n: number) {
  const colores = ["#B5121B", "#151719", "#555B63", "#1F6B3A", "#2D4F8A"];
  const fondo = colores[n % colores.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200">
    <rect width="1600" height="1200" fill="${fondo}"/>
    <circle cx="${400 + (n % 5) * 200}" cy="520" r="220" fill="#F5F6F7"/>
    <rect x="200" y="860" width="1200" height="120" rx="60" fill="#F5F6F7" opacity="0.6"/>
    <text x="60" y="120" font-family="sans-serif" font-size="96" fill="#ffffff">Foto ficticia ${n}</text>
  </svg>`;
  return sharp(Buffer.from(svg))
    .jpeg({ quality: 80 })
    .withExifMerge({
      IFD0: { Make: "Camara ficticia", Model: "Modelo de prueba" },
      IFD3: { GPSLatitudeRef: "S", GPSLatitude: "0/1 13/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "78/1 21/1 0/1" },
    })
    .toBuffer();
}

async function ingresar(browser: Browser, email: string, acceso = "/acceso", destino = /\/familia\/inicio$/) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(destino);
  return { page, contexto };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Recorre la página para que carguen las miniaturas diferidas y espera a todas.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 50));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0));
  await page.screenshot({ path: testInfo.outputPath(`${nombre}.png`), fullPage: true });
}

async function estado(page: Page, url: string) {
  return (await page.request.get(url)).status();
}

type Familia = { correo: string; familia: string; alumno: string; matricula: string; nombre: string };

async function familiaFicticia(db: SupabaseClient, etiqueta: string, grupo: string): Promise<Familia> {
  const correo = `galeria-${randomUUID()}@ejemplo.test`;
  const usuario = await db.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familia = randomUUID();
  const alumno = randomUUID();
  const matricula = randomUUID();
  const nombre = `Familia ${etiqueta}`;
  expect((await db.from("familias").insert({ id: familia, nombre })).error).toBeNull();
  expect((await db.from("familia_miembros").insert({ familia_id: familia, user_id: usuario.data.user!.id })).error).toBeNull();
  const { data: categoria } = await db.from("categorias").select("id").eq("nombre", "Sub 10 femenino").single();
  expect((await db.from("alumnos").insert({ id: alumno, nombres: "Camila", apellidos: etiqueta, categoria_id: categoria!.id })).error).toBeNull();
  expect((await db.from("familia_alumnos").insert({ familia_id: familia, alumno_id: alumno })).error).toBeNull();
  const { data: sede } = await db.from("sedes").select("id").eq("nombre", "Puembo").single();
  expect((await db.from("matriculas").insert({ id: matricula, alumno_id: alumno, sede_id: sede!.id })).error).toBeNull();
  expect((await db.from("asignaciones_grupo").insert({ matricula_id: matricula, grupo_id: grupo })).error).toBeNull();
  return { correo, familia, alumno, matricula, nombre };
}

async function grupoFicticio(db: SupabaseClient, nombre: string) {
  const id = randomUUID();
  const { data: sede } = await db.from("sedes").select("id").eq("nombre", "Puembo").single();
  const { data: categoria } = await db.from("categorias").select("id").eq("nombre", "Sub 10 femenino").single();
  expect((await db.from("grupos").insert({ id, sede_id: sede!.id, categoria_id: categoria!.id, nombre })).error).toBeNull();
  return id;
}

test("galería: borrador, carga con fallo parcial, audiencia, publicación, permisos, páginas, retiro y archivo", async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const db = servicio();
  const sufijo = `${testInfo.project.name === "móvil" ? "Móvil" : "Escritorio"} ${randomUUID().slice(0, 4)}`;
  const grupo = await grupoFicticio(db, `Galería ${sufijo}`);
  const otroGrupo = await grupoFicticio(db, `Galería otro ${sufijo}`);
  const andrade = await familiaFicticia(db, `Paredes ${sufijo}`, grupo);
  const ajena = await familiaFicticia(db, `Ortiz ${sufijo}`, otroGrupo);

  // ─── Borrador ────────────────────────────────────────────────────────────
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  const a = admin.page;
  await a.goto("/admin/galeria");
  await a.getByText("Nuevo álbum", { exact: true }).click();
  const alta = a.getByRole("form", { name: "Nuevo álbum" });
  await alta.getByRole("button", { name: "Crear álbum" }).click();
  await expect(alta.getByRole("alert")).toHaveText("Escribe el título del álbum.");
  const titulo = `Festival de fin de año ${sufijo}`;
  await alta.getByLabel("Título").fill(titulo);
  await alta.getByLabel("Fecha del evento").fill("2026-12-13");
  await alta.getByLabel("Descripción (opcional)").fill("Fotos del festival con las familias de la categoría.");
  await alta.getByRole("button", { name: "Crear álbum" }).click();
  await expect(a).toHaveURL(/\/admin\/galeria\/[0-9a-f-]{36}$/);
  const albumId = a.url().split("/").pop()!;
  await expect(a.getByRole("heading", { level: 1 })).toHaveText(titulo);
  await expect(a.getByText("Borrador: las familias no lo ven hasta que lo publiques.")).toBeVisible();

  // Carga múltiple con un archivo que no es una foto: el resto se sube.
  const fotos = await Promise.all(Array.from({ length: 26 }, (_, i) => ilustracion(i + 1)));
  const archivos = [
    ...fotos.slice(0, 13).map((buffer, i) => ({ name: `festival-${i + 1}.jpg`, mimeType: "image/jpeg", buffer })),
    { name: "no-es-foto.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<html><script>alert(1)</script>") },
    ...fotos.slice(13).map((buffer, i) => ({ name: `festival-${i + 14}.jpg`, mimeType: "image/jpeg", buffer })),
  ];
  const cargador = a.getByRole("form", { name: "Añadir fotos" });
  await cargador.getByLabel("Fotos").setInputFiles(archivos);
  await cargador.getByRole("button", { name: "Subir fotos" }).click();
  await expect(cargador.getByRole("status")).toHaveText("26 fotos subidas; 1 con error. Revisa la lista.", { timeout: 120_000 });
  const resultados = cargador.getByRole("list", { name: "Resultado de cada foto" });
  await expect(resultados.getByRole("listitem").filter({ hasText: "no-es-foto.jpg" })).toContainText("El archivo no es una foto JPG, PNG o WebP.");
  await expect(resultados.getByRole("listitem").filter({ hasText: "Subida" })).toHaveCount(26);
  await expect(a.getByText("26 fotos", { exact: true })).toBeVisible();
  const cuadricula = a.getByRole("list", { name: "Fotos del álbum" });
  await expect(cuadricula.getByRole("listitem")).toHaveCount(24);
  await expect(cuadricula.getByRole("listitem").first()).toContainText("Portada");

  // Portada: la tercera foto.
  const tercera = cuadricula.getByRole("listitem").nth(2);
  await tercera.getByRole("button", { name: "Usar de portada" }).click();
  await expect(tercera).toContainText("Portada");
  const { data: filas } = await db.from("galeria_fotos").select("id, orden, ruta, ruta_miniatura").eq("album_id", albumId).order("orden");
  expect(filas).toHaveLength(26);
  const portada = filas![2].id;

  // Antes de publicar, la familia no lo ve ni por URL directa.
  const familia = await ingresar(browser, andrade.correo);
  const f = familia.page;
  await f.goto("/familia/galeria");
  await expect(f.getByText("Todavía no hay álbumes para tu familia.")).toBeVisible();
  expect(await estado(f, `/galeria/miniatura/${portada}`)).toBe(404);
  await f.goto(`/familia/galeria/${albumId}`);
  await expect(f.getByRole("heading", { name: "Álbum no disponible" })).toBeVisible();

  // ─── Audiencia y vista previa ────────────────────────────────────────────
  await a.reload();
  const publicar = a.getByRole("form", { name: "Publicar álbum" });
  await expect(publicar).toHaveCount(0);
  await expect(a.getByText("Elige la audiencia para ver qué familias recibirán el álbum.")).toBeVisible();
  const audiencia = a.getByRole("form", { name: "Audiencia" });
  await audiencia.getByLabel("Un grupo").check();
  await audiencia.getByLabel("Grupo", { exact: true }).selectOption({ label: `Galería ${sufijo}` });
  await audiencia.getByRole("button", { name: "Guardar audiencia" }).click();
  await expect(audiencia.getByRole("status")).toHaveText("Audiencia guardada. Revisa las familias en la vista previa.");
  const previa = a.getByRole("region", { name: "Vista previa y publicación" });
  await expect(previa.getByText("1 familia lo verá según los vínculos vigentes de hoy.")).toBeVisible();
  await expect(previa.getByRole("table")).toContainText(andrade.nombre);
  await expect(previa.getByRole("table")).not.toContainText(ajena.nombre);
  await expect(previa.getByRole("article", { name: "Álbum como lo verá la familia" })).toContainText(titulo);
  await captura(a, testInfo, "01-admin-vista-previa");

  // Publicar exige revisar y confirmar la autorización de imagen.
  await publicar.getByRole("button", { name: "Publicar para 1 familia" }).click();
  await expect(publicar.getByRole("alert")).toHaveText("Confirma que revisaste las fotos y las familias.");
  await publicar.getByLabel("Revisé las fotos, la portada y las familias").check();
  await publicar.getByRole("button", { name: "Publicar para 1 familia" }).click();
  await expect(publicar.getByRole("alert")).toHaveText("Confirma que las fotos cuentan con la autorización de uso de imagen.");
  await publicar.getByLabel("Las personas que aparecen cuentan con la autorización de uso de imagen del club").check();
  await publicar.getByRole("button", { name: "Publicar para 1 familia" }).click();
  // Sin cambios pendientes, el formulario deja paso al estado publicado.
  await expect(a.getByText(/^Publicado .* para Grupo Galería /)).toBeVisible();
  await expect(publicar).toHaveCount(0);
  await a.reload();
  await expect(a.getByText(/^Publicado .* para Grupo Galería /)).toBeVisible();
  await expect(a.getByRole("region", { name: "Familias con la publicación vigente" })).toContainText(andrade.nombre);
  await expect(a.getByText("No hay cambios por publicar.")).toBeVisible();
  await expect(a.getByText("Cambios sin publicar")).toHaveCount(0);
  await captura(a, testInfo, "02-admin-publicado");

  // ─── Familia autorizada ──────────────────────────────────────────────────
  await f.goto("/familia/galeria");
  const tarjeta = f.getByRole("list", { name: "Álbumes" }).getByRole("link", { name: new RegExp(titulo) });
  await expect(tarjeta).toContainText("13 de diciembre de 2026 · 26 fotos");
  expect(await tarjeta.locator("img").getAttribute("src")).toBe(`/galeria/miniatura/${portada}`);
  await captura(f, testInfo, "03-familia-galeria");
  await tarjeta.click();
  await expect(f.getByRole("heading", { level: 1 })).toHaveText(titulo);
  const lista = f.getByRole("list", { name: `Fotos de ${titulo}` });
  await expect(lista.getByRole("listitem")).toHaveCount(24);
  await expect(f.getByText("24 de 26 fotos")).toBeVisible();
  await captura(f, testInfo, "04-familia-album");
  // Página siguiente: todas, sin repetir, y el foco en la última vista.
  await f.getByRole("link", { name: "Cargar más" }).click();
  await expect(lista.getByRole("listitem")).toHaveCount(26);
  await expect(f.getByText("26 fotos", { exact: true })).toBeVisible();
  await expect(lista.getByRole("listitem").nth(23).getByRole("link")).toBeFocused();
  const enlaces = await lista.getByRole("link").evaluateAll((l) => l.map((e) => e.getAttribute("href")));
  expect(new Set(enlaces).size).toBe(26);

  // Visor: posición, vecinas y teclado.
  await lista.getByRole("link").nth(24).click();
  await expect(f.getByText("Foto 25 de 26", { exact: true })).toBeVisible();
  // Flechas del teclado en escritorio; botón en móvil.
  // La flecha responde cuando la página terminó de hidratarse; en la última foto no avanza más.
  if (testInfo.project.name === "escritorio") {
    await expect(async () => {
      await f.keyboard.press("ArrowRight");
      await expect(f.getByText("Foto 26 de 26", { exact: true })).toBeVisible({ timeout: 1000 });
    }).toPass();
  } else await f.getByRole("link", { name: "Siguiente" }).click();
  await expect(f.getByText("Foto 26 de 26", { exact: true })).toBeVisible();
  await expect(f.getByRole("link", { name: "Siguiente" })).toHaveCount(0);
  await f.getByRole("link", { name: "Anterior" }).click();
  await expect(f.getByText("Foto 25 de 26", { exact: true })).toBeVisible();
  await captura(f, testInfo, "05-familia-foto");
  await f.getByRole("link", { name: `Volver a ${titulo}` }).click();
  await expect(lista.getByRole("listitem").nth(24).getByRole("link")).toBeFocused();

  // La imagen se sirve sin EXIF ni GPS, sin caché compartida y sin descarga.
  const grande = await f.request.get(`/galeria/foto/${portada}`);
  expect(grande.status()).toBe(200);
  expect(grande.headers()["content-type"]).toBe("image/jpeg");
  expect(grande.headers()["cache-control"]).toBe("private, no-store");
  expect(grande.headers()["content-disposition"]).toBe("inline");
  const meta = await sharp(await grande.body()).metadata();
  expect(meta).toMatchObject({ format: "jpeg", width: 1600, height: 1200 });
  expect(meta.exif).toBeUndefined();
  expect((await grande.body()).includes("Camara ficticia")).toBe(false);
  const mini = await f.request.get(`/galeria/miniatura/${portada}`);
  const metaMini = await sharp(await mini.body()).metadata();
  expect(metaMini).toMatchObject({ width: 480, height: 480 });
  expect(metaMini.exif).toBeUndefined();
  await expect(f.getByRole("link", { name: /descargar/i })).toHaveCount(0);

  // ─── Otras cuentas ───────────────────────────────────────────────────────
  const otra = await ingresar(browser, ajena.correo);
  await otra.page.goto("/familia/galeria");
  await expect(otra.page.getByText("Todavía no hay álbumes para tu familia.")).toBeVisible();
  await otra.page.goto(`/familia/galeria/${albumId}`);
  await expect(otra.page.getByRole("heading", { name: "Álbum no disponible" })).toBeVisible();
  await otra.page.goto(`/familia/galeria/${albumId}/${portada}`);
  await expect(otra.page.getByRole("heading", { name: "Foto no disponible" })).toBeVisible();
  expect(await estado(otra.page, `/galeria/miniatura/${portada}`)).toBe(404);
  expect(await estado(otra.page, `/galeria/foto/${portada}`)).toBe(404);

  const coach = await ingresar(browser, entrenador, "/entrenador/acceso", /\/entrenador\/calendario$/);
  expect(await estado(coach.page, `/galeria/miniatura/${portada}`)).toBe(404);
  expect(await estado(coach.page, `/galeria/foto/${portada}`)).toBe(404);
  const anonimo = await browser.newContext();
  expect((await anonimo.request.get(`/galeria/foto/${portada}`)).status()).toBe(404);
  expect((await anonimo.request.get(`/galeria/miniatura/${portada}`)).status()).toBe(404);
  expect(await estado(f, `/galeria/foto/${randomUUID()}`)).toBe(404);
  expect(await estado(f, "/galeria/foto/..%2F..%2Fetc")).toBe(404);
  // Una familia no puede subir fotos.
  const subida = await f.request.post(`/api/galeria/${albumId}/fotos`, { multipart: { foto: { name: "x.jpg", mimeType: "image/jpeg", buffer: fotos[0] } } });
  expect(subida.status()).toBe(404);

  // ─── Vínculo revocado y cambio de grupo ──────────────────────────────────
  const revocar = (valor: string | null) =>
    db.from("familia_alumnos").update({ revocado_en: valor }).eq("familia_id", andrade.familia).eq("alumno_id", andrade.alumno);
  expect((await revocar(new Date().toISOString())).error).toBeNull();
  expect(await estado(f, `/galeria/miniatura/${portada}`)).toBe(404);
  await f.goto(`/familia/galeria/${albumId}`);
  await expect(f.getByRole("heading", { name: "Álbum no disponible" })).toBeVisible();
  expect((await revocar(null)).error).toBeNull();
  expect(await estado(f, `/galeria/miniatura/${portada}`)).toBe(200);

  // La familia ajena entra al grupo: no lo ve hasta que se vuelva a publicar.
  expect((await db.from("asignaciones_grupo").update({ vigente_hasta: new Date().toISOString() }).eq("matricula_id", ajena.matricula)).error).toBeNull();
  expect((await db.from("asignaciones_grupo").insert({ matricula_id: ajena.matricula, grupo_id: grupo })).error).toBeNull();
  expect(await estado(otra.page, `/galeria/miniatura/${portada}`)).toBe(404);

  // ─── Cambios después de publicar ─────────────────────────────────────────
  await a.reload();
  await expect(a.getByText("Las familias de hoy no son las de la publicación vigente. Vuelve a publicar para actualizar la audiencia.")).toBeVisible();
  await expect(a.getByRole("form", { name: "Publicar álbum" })).toBeVisible();
  // Retiro de una foto publicada: deja de servirse y se elimina del bucket.
  const retirada = filas![25];
  await a.getByRole("link", { name: "Cargar más" }).click();
  const ultima = a.locator(`#foto-${retirada.id}`);
  await ultima.getByText("Retirar", { exact: true }).click();
  const formRetiro = ultima.getByRole("form", { name: "Retirar la foto 26" });
  await formRetiro.getByRole("button", { name: "Retirar foto" }).click();
  await expect(formRetiro.getByRole("alert")).toHaveText("Escribe el motivo del retiro.");
  await formRetiro.getByLabel("Motivo").fill("Lo pidió una familia");
  await formRetiro.getByRole("button", { name: "Retirar foto" }).click();
  await expect(a.locator(`#foto-${retirada.id}`)).toHaveCount(0);
  expect(await estado(f, `/galeria/foto/${retirada.id}`)).toBe(404);
  expect(await estado(a, `/galeria/foto/${retirada.id}`)).toBe(404);
  const objetos = (await db.storage.from(bucket).list(albumId, { limit: 100 })).data!.map((o) => `${albumId}/${o.name}`);
  expect(objetos).not.toContain(retirada.ruta);
  expect(objetos).not.toContain(retirada.ruta_miniatura);
  expect(objetos).toHaveLength(50);
  await expect(a.getByRole("list", { name: "Fotos retiradas" })).toContainText("festival-26.jpg. Motivo: Lo pidió una familia");

  // Una foto nueva y otro título quedan pendientes hasta publicar los cambios.
  await a.getByRole("form", { name: "Añadir fotos" }).getByLabel("Fotos").setInputFiles({ name: "festival-27.jpg", mimeType: "image/jpeg", buffer: await ilustracion(27) });
  await a.getByRole("form", { name: "Añadir fotos" }).getByRole("button", { name: "Subir fotos" }).click();
  await expect(a.getByRole("form", { name: "Añadir fotos" }).getByRole("status")).toHaveText("1 foto subida.");
  // La página se refresca con la versión nueva antes de editar los datos.
  await expect(a.getByText("26 fotos · 1 pendiente de publicar")).toBeVisible();
  const datos = a.getByRole("form", { name: "Datos del álbum" });
  await datos.getByLabel("Título").fill(`${titulo} (final)`);
  await datos.getByRole("button", { name: "Guardar datos" }).click();
  await expect(datos.getByRole("status")).toHaveText("Datos guardados. Revisa la vista previa antes de publicar.");
  await a.reload();
  await expect(a.getByText("Cambios sin publicar").first()).toBeVisible();
  await expect(a.getByText("26 fotos · 1 pendiente de publicar")).toBeVisible();
  const { data: nueva } = await db.from("galeria_fotos").select("id").eq("album_id", albumId).eq("publicada", false).single();
  expect(await estado(f, `/galeria/miniatura/${nueva!.id}`)).toBe(404);
  await f.goto("/familia/galeria");
  await expect(f.getByRole("link", { name: new RegExp(titulo) })).toContainText("25 fotos");
  await expect(f.getByText(`${titulo} (final)`)).toHaveCount(0);
  const previa2 = a.getByRole("region", { name: "Vista previa y publicación" });
  await expect(previa2.getByText("2 familias lo verán según los vínculos vigentes de hoy.")).toBeVisible();
  await captura(a, testInfo, "06-admin-cambios-sin-publicar");
  const publicar2 = a.getByRole("form", { name: "Publicar álbum" });
  await publicar2.getByLabel("Revisé las fotos, la portada y las familias").check();
  await publicar2.getByLabel("Las personas que aparecen cuentan con la autorización de uso de imagen del club").check();
  await publicar2.getByRole("button", { name: "Publicar cambios" }).click();
  await expect(a.getByText("No hay cambios por publicar.")).toBeVisible();
  await expect(a.getByRole("region", { name: "Familias con la publicación vigente" })).toContainText(ajena.nombre);
  await f.reload();
  await expect(f.getByRole("link", { name: new RegExp(`${titulo} \\(final\\)`) })).toContainText("26 fotos");
  expect(await estado(f, `/galeria/miniatura/${nueva!.id}`)).toBe(200);
  expect(await estado(otra.page, `/galeria/miniatura/${portada}`)).toBe(200);

  // ─── Retiro y archivo del álbum ──────────────────────────────────────────
  await a.reload();
  await a.locator("summary", { hasText: "Retirar álbum" }).click();
  const retiro = a.getByRole("form", { name: "Retirar álbum" });
  await retiro.getByLabel("Motivo").fill("Revisión de autorizaciones");
  await retiro.getByRole("button", { name: "Retirar álbum" }).click();
  await expect(a.getByText("Retirado: las familias no lo ven. Puedes corregirlo y volver a publicarlo.")).toBeVisible();
  expect(await estado(f, `/galeria/miniatura/${portada}`)).toBe(404);
  await f.reload();
  await expect(f.getByText("Todavía no hay álbumes para tu familia.")).toBeVisible();
  await a.reload();
  await expect(a.getByRole("list", { name: "Historial del álbum" })).toContainText("Álbum retirado. Motivo: Revisión de autorizaciones");
  await a.getByRole("button", { name: "Archivar álbum" }).click();
  await expect(a.getByText("Álbum archivado. Restáuralo para editarlo o publicarlo.")).toBeVisible();
  await a.goto("/admin/galeria?estado=archivados");
  await expect(a.locator(`#album-${albumId}`)).toContainText("Archivado");
  await captura(a, testInfo, "07-admin-archivados");

  // Pérdida de sesión: la misma URL deja de servirse.
  await familia.contexto.clearCookies();
  expect(await estado(f, `/galeria/miniatura/${portada}`)).toBe(404);

  await Promise.all([admin.contexto.close(), familia.contexto.close(), otra.contexto.close(), coach.contexto.close(), anonimo.close()]);
});
