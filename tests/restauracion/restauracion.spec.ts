import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser } from "@playwright/test";
import { enviarComprobante, esperarEnvio, esperarValidacion, validarComprobante } from "../e2e/cobro";

// Ensayo de restauración (T014). Lo orquesta scripts/ensayo-restauracion.mjs:
// «preparar» deja una familia con un comprobante validado y guarda lo que ve
// cada perfil; después el script copia base y Storage, vacía la base local,
// restaura y lanza «verificar», que repite las mismas lecturas con las mismas
// contraseñas. Nunca corre en la suite normal: borra la base local.

const fase = process.env.RESTAURACION_FASE;
const carpeta = process.env.RESTAURACION_DIR ?? "";
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const estado = () => join(carpeta, "estado-app.json");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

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

// Todas las celdas de todas las hojas, como texto, para comparar dos libros.
async function celdas(contenido: Buffer) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(contenido as unknown as ArrayBuffer);
  const salida: string[] = [];
  // Se omite la hora de «Generado», que cambia en cada descarga.
  libro.eachSheet((hoja) =>
    hoja.eachRow((fila, i) => {
      const generado = fila.getCell(1).value === "Generado";
      fila.eachCell((c, j) => {
        if (!(generado && j > 1)) salida.push(`${hoja.name}!${i}:${j}=${JSON.stringify(c.value)}`);
      });
    }),
  );
  return salida;
}

async function lecturas(browser: Browser, d: { correo: string; pagoId: string; corte: string; ajeno: string }) {
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  const excel = await admin.page.request.get(`/admin/reportes/excel?corte=${d.corte}`);
  expect(excel.status()).toBe(200);
  const libro = await celdas(await excel.body());
  await admin.page.goto(`/admin/reportes?corte=${d.corte}`);
  const reporte = (await admin.page.locator("main").innerText()).replace(/\s+/g, " ");
  await admin.cerrar();

  const familia = await ingresar(browser, d.correo, "/acceso", /\/familia\/inicio$/);
  const propio = await familia.page.request.get(`/comprobantes/${d.pagoId}`);
  expect(propio.status()).toBe(200);
  const comprobante = sha(await propio.body());
  const ajeno = await familia.page.request.get(`/comprobantes/${d.ajeno}`);
  await familia.page.goto("/portal/pagos");
  const pagos = (await familia.page.getByLabel("Resumen de pagos").innerText()).replace(/\s+/g, " ");
  await familia.cerrar();

  // Sin sesión, el archivo no se entrega, y Storage no se puede leer con la
  // clave publicable aunque se conozca la ruta.
  const { url, publicable, secreta } = entorno();
  const anonimo = await (await browser.newContext()).request.get(`/comprobantes/${d.pagoId}`);
  const ruta = (await createClient(url, secreta, opciones).from("pagos").select("ruta").eq("id", d.pagoId).single()).data!.ruta as string;
  const directo = await createClient(url, publicable, opciones).storage.from("comprobantes-pagos").download(ruta);

  return {
    excel: libro,
    reporte,
    comprobante,
    ajenoEstado: ajeno.status(),
    anonimoEstado: anonimo.status(),
    directoBloqueado: directo.data === null,
    pagos,
  };
}

test.skip(!fase || !carpeta, "Solo con scripts/ensayo-restauracion.mjs.");

test("preparar: familia con comprobante validado y lecturas de referencia", async ({ browser }) => {
  test.skip(fase !== "preparar");
  test.setTimeout(180_000);
  const { url, publicable, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const api = createClient(url, publicable, opciones);
  expect((await api.auth.signInWithPassword({ email: administracion, password })).error).toBeNull();
  const corte = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());

  const archivo = readFileSync("supabase/entornos/pruebas/comprobante_sintetico.pdf");
  // Dos familias con su representante y un comprobante cada una: el de A se
  // valida en Banco del club; el de B queda en revisión y A no debe verlo.
  async function familiaConComprobante(letra: string, importe: string) {
    const correo = `restauracion-${letra.toLowerCase()}-${randomUUID()}@ejemplo.test`;
    const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
    expect(usuario.error).toBeNull();
    const familiaId = randomUUID();
    expect((await api.rpc("admin_crear_familia", { p_id: familiaId, p_nombre: `Familia Restauración ${letra} ${Date.now().toString(36)}` })).error).toBeNull();
    expect((await servicio.from("familia_miembros").insert({ familia_id: familiaId, user_id: usuario.data.user!.id })).error).toBeNull();
    const familia = await ingresar(browser, correo, "/acceso", /\/familia\/inicio$/);
    await enviarComprobante(familia.page, {
      importe,
      referencia: `REST-${letra}-${Date.now()}`,
      archivo: { name: `restauracion-${letra}.pdf`, mimeType: "application/pdf", buffer: archivo },
      reparto: { modo: "anticipo" },
    });
    await esperarEnvio(familia.page);
    await familia.cerrar();
    const pagoId = (await servicio.from("pagos").select("id").eq("familia_id", familiaId).single()).data!.id as string;
    return { correo, pagoId };
  }
  const { correo, pagoId } = await familiaConComprobante("A", "37.25");
  const { pagoId: ajeno } = await familiaConComprobante("B", "12.00");

  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  await admin.page.goto(`/admin/pagos/${pagoId}`);
  // El mismo PDF ya está en la base: la revisión pide el motivo para
  // registrarlo como pago distinto.
  await expect(admin.page.getByRole("form", { name: "Revisar comprobante" })).toBeVisible();
  const parecido = await admin.page.getByLabel("Motivo para registrarlo como pago distinto").count();
  await validarComprobante(admin.page, { cuenta: "Banco del club", ...(parecido ? { motivoCoincidencia: "Ensayo de restauración con el PDF sintético" } : {}) });
  await esperarValidacion(admin.page);
  await admin.cerrar();

  const d = { correo, pagoId, corte, ajeno };
  const antes = await lecturas(browser, d);
  expect(antes.comprobante).toBe(sha(archivo));
  expect(antes.ajenoEstado).toBe(404);
  expect(antes.anonimoEstado).toBe(404);
  expect(antes.directoBloqueado).toBe(true);
  expect(antes.pagos).toContain("Saldo a favor $37.25");
  writeFileSync(estado(), JSON.stringify({ d, antes }, null, 2));
});

test("verificar: las mismas lecturas después de restaurar", async ({ browser }) => {
  test.skip(fase !== "verificar");
  test.setTimeout(180_000);
  const { d, antes } = JSON.parse(readFileSync(estado(), "utf8"));
  const despues = await lecturas(browser, d);
  writeFileSync(join(carpeta, "estado-app-despues.json"), JSON.stringify(despues, null, 2));
  expect(despues.comprobante).toBe(antes.comprobante);
  expect(despues.ajenoEstado).toBe(404);
  expect(despues.anonimoEstado).toBe(404);
  expect(despues.directoBloqueado).toBe(true);
  expect(despues.pagos).toBe(antes.pagos);
  expect(despues.reporte).toBe(antes.reporte);
  expect(despues.excel).toEqual(antes.excel);
});
