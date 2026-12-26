import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { enviarComprobante, esperarEnvio, esperarValidacion, validarComprobante, registrarPagoOficina } from "./cobro";
import { irA } from "./navegar";

// T006: cargo, comprobante, validación y aplicación con datos sintéticos de
// supabase/seed.sql. Escritorio y móvil comparten la base: cada recorrido crea
// su propio alumno y usa una referencia propia.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const benitez = "familia.benitez@ejemplo.test";

function sufijo(testInfo: TestInfo) {
  const proyecto = testInfo.project.name === "móvil" ? "Movil" : "Escritorio";
  return `${proyecto} ${Date.now().toString(36)}`;
}

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
}

// Primer y último día del mes siguiente. Las tarifas iniciales rigen desde el
// día en que se creó la base, así que el mes en curso puede no estar cubierto.
function mesSiguiente(hoy: string) {
  const [anio, mes] = hoy.split("-").map(Number);
  const primero = new Date(Date.UTC(anio, mes, 1));
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0));
  return { desde: primero.toISOString().slice(0, 10), hasta: ultimo.toISOString().slice(0, 10), vence: `${primero.toISOString().slice(0, 8)}05` };
}

function mesVisible(dia: string) {
  return new Intl.DateTimeFormat("es-EC", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${dia}T00:00:00Z`));
}

async function pdf() {
  const documento = await PDFDocument.create();
  documento.addPage();
  return Buffer.from(await documento.save());
}

async function clienteCon(email: string) {
  process.loadEnvFile(".env.local");
  const cliente = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  expect(error).toBeNull();
  return cliente;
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

test("cargo, comprobante, validación y aplicación con saldo a favor", async ({ browser, page }, testInfo) => {
  // Recorrido largo con tres sesiones: administración, familia y otra familia.
  test.setTimeout(120_000);
  const marca = sufijo(testInfo);
  const nombres = `Joaquín ${marca}`;
  const alumno = `${nombres} Carrera`;
  const referencia = `TRX ${marca}`;
  const periodo = mesSiguiente(hoyEnQuito());
  const concepto = `Mensualidad Sub 10 a Sub 12 · ${mesVisible(periodo.desde)}`;

  // Familia propia de cada recorrido (T021): desde que el saldo a favor se
  // aplica al emitir, una familia compartida podía consumir en un proyecto el
  // saldo que dejó el otro.
  process.loadEnvFile(".env.local");
  const servicio = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const carrera = `carrera-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: carrera, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familiaCarrera = randomUUID();
  const nombreFamilia = `Familia Carrera ${marca}`;
  expect((await servicio.from("familias").insert({ id: familiaCarrera, nombre: nombreFamilia })).error).toBeNull();
  expect((await servicio.from("familia_miembros").insert({ familia_id: familiaCarrera, user_id: usuario.data.user!.id })).error).toBeNull();

  // Alumno de la familia con plan mensual desde el mes siguiente.
  const api = await clienteCon(administracion);
  const categoria = await api.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const alta = await api.rpc("admin_crear_alumno", {
    p_nombres: nombres,
    p_apellidos: "Carrera",
    p_categoria: categoria.data!.id,
    p_familia: familiaCarrera,
    p_grupo: "e0000000-0000-4000-8000-000000000002",
  });
  expect(alta.error).toBeNull();
  const alumnoId = alta.data as string;
  const plan = await api.from("planes").select("id").eq("nombre", "Mensualidad Sub 10 a Sub 12").single();
  expect((await api.rpc("admin_asignar_plan", { p_alumno: alumnoId, p_plan: plan.data!.id, p_desde: periodo.desde })).error).toBeNull();

  // La administración emite el cargo del mes: USD 60 calculados con la tarifa.
  const admin = await ingresar(browser, administracion, "/admin/acceso");
  await admin.page.goto(`/admin/alumnos/${alumnoId}`);
  const seccion = admin.page.getByRole("region", { name: "Cargos", exact: true });
  const emitir = seccion.getByRole("form", { name: "Emitir cargo" });
  await emitir.getByLabel("Período desde").fill(periodo.desde);
  await emitir.getByLabel("Período hasta").fill(periodo.hasta);
  await emitir.getByLabel("Vence el").fill(periodo.vence);
  await emitir.getByRole("button", { name: "Emitir cargo" }).click();
  await expect(emitir.getByRole("status")).toHaveText("Cargo emitido. La familia no tiene saldo a favor; el cargo queda pendiente.");
  const cargos = seccion;
  await expect(cargos.getByRole("row").filter({ hasText: concepto })).toContainText("$60.00");
  await expect(cargos).toContainText("Tarifa $60.00.");

  // Otro envío para el mismo mes no duplica el cargo.
  await emitir.getByLabel("Período desde").fill(periodo.desde);
  await emitir.getByLabel("Período hasta").fill(periodo.hasta);
  await emitir.getByLabel("Vence el").fill(periodo.vence);
  await emitir.getByRole("button", { name: "Emitir cargo" }).click();
  await expect(emitir.getByRole("alert")).toHaveText("Este plan ya tiene un cargo en ese período.");
  await expect(cargos.getByRole("row").filter({ hasText: concepto })).toHaveCount(1);
  await captura(admin.page, testInfo, "admin-cargo-emitido.png");

  // La familia ve el plan y el cargo, y envía un comprobante de USD 100.
  const familia = await ingresar(browser, carrera);
  await irA(familia.page, "Familia", "Pagos");
  await expect(familia.page.getByRole("heading", { name: "Pagos", level: 1 })).toBeVisible();
  const ficha = familia.page.getByRole("region", { name: alumno });
  await expect(ficha.getByRole("list", { name: `Plan de ${alumno}` })).toContainText("Mensualidad Sub 10 a Sub 12");
  await expect(ficha.getByRole("list", { name: `Plan de ${alumno}` })).toContainText("tarifa $60.00");
  await expect(ficha.getByRole("table", { name: `Cargos por pagar de ${alumno}` })).toContainText(concepto);
  // Envía USD 100: 60 para la mensualidad y 40 como saldo a favor.
  await familia.page.getByRole("link", { name: "Enviar comprobante" }).click();
  await enviarComprobante(familia.page, {
    importe: "100",
    referencia,
    archivo: { name: "transferencia.pdf", mimeType: "application/pdf", buffer: await pdf() },
    reparto: { modo: "cargos", cargos: [[concepto, "60"]], aFavor: true },
  });
  await esperarEnvio(familia.page);
  await familia.page.goto("/familia/pagos");
  const enviado = familia.page.getByRole("list", { name: /^(Comprobantes en revisión|Pagos validados y anulados)$/ }).getByRole("listitem").filter({ hasText: referencia });
  await expect(enviado).toContainText("$100.00");
  await expect(enviado).toContainText("En revisión");
  await captura(familia.page, testInfo, "familia-comprobante-enviado.png");

  // La administración revisa y confirma de una vez: recibo, aplicación y saldo.
  await irA(admin.page, "Administración", "Pagos");
  const tarjeta = admin.page.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: referencia });
  await tarjeta.getByRole("link", { name: `${nombreFamilia} · $100.00` }).click();
  await expect(admin.page).toHaveURL(/\/admin\/pagos\/[0-9a-f-]{36}\?volver=/);
  const pagoId = new URL(admin.page.url()).pathname.split("/").pop()!;
  await expect(admin.page.getByRole("link", { name: "Abrir transferencia.pdf en otra pestaña" })).toBeVisible();
  const revision = admin.page.getByRole("form", { name: "Revisar comprobante" });
  await expect(revision.getByLabel("Importe que llegó al banco (USD)")).toHaveValue("100.00");
  // Aprobar más de lo pendiente se marca junto al cargo y no deja confirmar.
  const fila = revision.getByRole("row").filter({ hasText: concepto });
  await fila.getByRole("textbox").fill("70");
  await expect(fila).toContainText("Solo faltan 60.00.");
  await fila.getByRole("button", { name: "Ajustar a 60.00" }).click();
  await validarComprobante(admin.page);
  await esperarValidacion(admin.page);
  const aplicar = admin.page.getByRole("form", { name: "Aplicar pago" });
  const datos = admin.page.getByRole("list", { name: "Datos del pago" });
  await expect(datos.getByRole("listitem").filter({ hasText: "Saldo a favor" })).toContainText("$40.00");

  // Corregir la aplicación conserva ambos movimientos y libera el importe.
  const movimientos = admin.page.getByRole("list", { name: "Aplicaciones del pago" });
  await movimientos.getByText("Corregir").click();
  const corregir = movimientos.getByRole("form", { name: "Corregir aplicación de $60.00" });
  await corregir.getByLabel("Motivo de la corrección").fill("Prueba de corrección");
  await corregir.getByRole("button", { name: "Registrar corrección" }).click();
  await expect(datos.getByRole("listitem").filter({ hasText: "Saldo a favor" })).toContainText("$100.00");
  await expect(movimientos.getByRole("listitem")).toHaveCount(2);
  await expect(movimientos).toContainText("Corrección: -$60.00");
  await expect(movimientos).toContainText("Motivo: Prueba de corrección");

  // Se vuelve a aplicar: quedan USD 40 a favor.
  await aplicar.getByLabel("Cargo").selectOption({ label: `${alumno} · ${concepto} · pendiente $60.00` });
  await aplicar.getByLabel("Importe a aplicar en USD").fill("60");
  await aplicar.getByRole("button", { name: "Aplicar" }).click();
  await expect(datos.getByRole("listitem").filter({ hasText: "Saldo a favor" })).toContainText("$40.00");
  await expect(movimientos.getByRole("listitem")).toHaveCount(3);
  await captura(admin.page, testInfo, "admin-pago-aplicado.png");

  // La familia ve el cargo pagado, su saldo a favor y el recibo.
  await familia.page.reload();
  await expect(familia.page.getByRole("table", { name: "Cargos pagados y anulados" }).getByRole("row").filter({ hasText: concepto })).toContainText("Pagado");
  await expect(enviado).toContainText("Validado");
  await expect(enviado).toContainText("saldo a favor $40.00");
  await captura(familia.page, testInfo, "familia-pago-aplicado.png");
  const [recibo] = await Promise.all([
    familia.page.context().waitForEvent("page"),
    enviado.getByRole("link", { name: /^Recibo R-\d{6}$/ }).click(),
  ]);
  await recibo.waitForLoadState();
  await expect(recibo.getByRole("heading", { name: /^Recibo R-\d{6}$/ })).toBeVisible();
  await expect(recibo.getByRole("list", { name: "Aplicación del pago" })).toContainText(`${alumno} · ${concepto}`);
  await expect(recibo.getByText("Saldo a favor:")).toContainText("$40.00");
  await captura(recibo, testInfo, "recibo.png");
  const comprobante = await familia.page.request.get(`/comprobantes/${pagoId}`);
  expect(comprobante.status()).toBe(200);
  expect(comprobante.headers()["content-disposition"]).toContain("attachment");

  // Otra familia y una sesión sin autenticar no ven nada de esto.
  const otra = await ingresar(browser, benitez);
  expect((await otra.page.request.get(`/comprobantes/${pagoId}`)).status()).toBe(404);
  expect((await otra.page.goto(`/recibos/${pagoId}`))?.status()).toBe(404);
  await otra.page.goto("/familia/pagos");
  await expect(otra.page.getByText(alumno)).toHaveCount(0);
  await expect(otra.page.getByText(referencia)).toHaveCount(0);
  await otra.cerrar();
  expect((await page.request.get(`/comprobantes/${pagoId}`)).status()).toBe(404);
  expect((await page.goto(`/recibos/${pagoId}`))?.status()).toBe(404);

  const clienteBenitez = await clienteCon(benitez);
  expect((await clienteBenitez.from("cargos").select("id").eq("alumno_id", alumnoId)).data).toEqual([]);
  expect((await clienteBenitez.from("pagos").select("id").eq("id", pagoId)).data).toEqual([]);
  expect((await clienteBenitez.from("aplicaciones_pago").select("id").eq("pago_id", pagoId)).data).toEqual([]);
  expect((await clienteBenitez.storage.from("comprobantes-pagos").list(familiaCarrera)).data ?? []).toEqual([]);
  expect((await clienteBenitez.rpc("admin_aplicar_pago", { p_pago: pagoId, p_cargo: pagoId, p_importe_centavos: 1, p_clave: pagoId })).error?.code).toBe("42501");

  await familia.cerrar();
  await admin.cerrar();
});

test("el saldo a favor se muestra por cuenta familiar", async ({ page }, testInfo) => {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  const servicio = createClient(url, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const correo = `cuentas-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const cuentas = [
    { id: randomUUID(), nombre: "Familia Río", centavos: 4000, saldo: "$40.00" },
    { id: randomUUID(), nombre: "Familia Sol", centavos: 2500, saldo: "$25.00" },
  ];
  const familias = cuentas.map(({ id, nombre }) => ({ id, nombre }));
  expect((await servicio.from("familias").insert(familias)).error).toBeNull();
  const miembros = cuentas.map(({ id }) => ({ familia_id: id, user_id: usuario.data.user!.id }));
  expect((await servicio.from("familia_miembros").insert(miembros)).error).toBeNull();

  const admin = await clienteCon(administracion);
  for (const { id, centavos, nombre } of cuentas) {
    const pago = await registrarPagoOficina(admin, { familia: id, centavos: centavos, fecha: hoyEnQuito(), medio: "efectivo", referencia: nombre, clave: randomUUID() });
    expect(pago.error).toBeNull();
  }

  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(correo);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  await page.goto("/familia/pagos");
  const resumen = page.locator("dl.balance-summary");
  for (const { nombre, saldo } of cuentas) {
    const etiqueta = resumen.getByText(`Saldo a favor · ${nombre}`, { exact: true });
    await expect(etiqueta.locator("..").locator("dd")).toHaveText(saldo);
  }
  await expect(resumen).not.toContainText("$65.00");
  await captura(page, testInfo, "familia-saldo-por-cuenta.png");
});
