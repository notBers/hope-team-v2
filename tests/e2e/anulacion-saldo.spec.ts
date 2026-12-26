import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { registrarPagoOficina } from "./cobro";

// T021 (primera entrega): saldo a favor aplicado al emitir y anulación de un
// pago validado por error. Datos ficticios en el Supabase local; escritorio y
// móvil crean cada uno su familia, su banco y su representante.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const benitez = "familia.benitez@ejemplo.test";
const entrenador = "entrenador.ruiz@ejemplo.test";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return { url, publicable: process.env.SUPABASE_PUBLISHABLE_KEY!, secreta: process.env.SUPABASE_SECRET_KEY! };
}

async function clienteCon(email: string) {
  const { url, publicable } = entorno();
  const cliente = createClient(url, publicable, opciones);
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  expect(error).toBeNull();
  return cliente;
}

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
}

// Mes siguiente completo: las tarifas iniciales rigen desde que se creó la base.
function mesSiguiente(hoy: string) {
  const [anio, mes] = hoy.split("-").map(Number);
  const desde = new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10);
  const hasta = new Date(Date.UTC(anio, mes + 1, 0)).toISOString().slice(0, 10);
  return { desde, hasta, vence: `${desde.slice(0, 8)}05` };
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

// La familia queda con deuda y alumnos en un grupo: entraría en la vista
// previa de avisos.spec.ts. Usa el mismo turno que esa prueba y la de caja.
async function conTurno<T>(fn: () => Promise<T>): Promise<T> {
  const ruta = join(tmpdir(), "hope-team-cola-envios.lock");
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

async function emitirDesdeFicha(page: Page, alumnoId: string, periodo: { desde: string; hasta: string; vence: string }) {
  await page.goto(`/admin/alumnos/${alumnoId}`);
  const formulario = page.getByRole("form", { name: "Emitir cargo" });
  await formulario.getByLabel("Período desde").fill(periodo.desde);
  await formulario.getByLabel("Período hasta").fill(periodo.hasta);
  await formulario.getByLabel("Vence el").fill(periodo.vence);
  await formulario.getByRole("button", { name: "Emitir cargo" }).click();
  return formulario.getByRole("status");
}

async function pendienteDe(api: SupabaseClient, cargoId: string) {
  const { data } = await api.from("cargos").select("importe_centavos, aplicaciones_pago(importe_centavos)").eq("id", cargoId).single();
  return data!.importe_centavos - data!.aplicaciones_pago.reduce((t: number, a: { importe_centavos: number }) => t + a.importe_centavos, 0);
}

test("el saldo a favor cubre los cargos nuevos y anular un pago validado por error los reabre", async ({ browser }, testInfo) => {
  test.setTimeout(300_000);
  await conTurno(() => recorrido(browser, testInfo));
});

async function recorrido(browser: Browser, testInfo: TestInfo) {
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const api = await clienteCon(administracion);
  const hoy = hoyEnQuito();
  const periodo = mesSiguiente(hoy);

  // Familia con representante propio, dos alumnos con plan desde el mes
  // siguiente, un banco y una transferencia de USD 100 ya en el banco.
  const correo = `saldo-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familiaId = randomUUID();
  const familia = `Familia Saldo ${marca}`;
  expect((await api.rpc("admin_crear_familia", { p_id: familiaId, p_nombre: familia })).error).toBeNull();
  expect((await servicio.from("familia_miembros").insert({ familia_id: familiaId, user_id: usuario.data.user!.id })).error).toBeNull();
  const categoria = await api.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const plan = await api.from("planes").select("id").eq("nombre", "Mensualidad Sub 10 a Sub 12").single();
  const alumnos: Record<string, string> = {};
  for (const nombre of ["Ana", "Bruno"]) {
    const alta = await api.rpc("admin_crear_alumno", {
      p_nombres: `${nombre} ${marca}`,
      p_apellidos: "Saldo",
      p_categoria: categoria.data!.id,
      p_familia: familiaId,
      p_grupo: "e0000000-0000-4000-8000-000000000002",
    });
    expect(alta.error).toBeNull();
    expect((await api.rpc("admin_asignar_plan", { p_alumno: alta.data, p_plan: plan.data!.id, p_desde: periodo.desde })).error).toBeNull();
    alumnos[nombre] = alta.data as string;
  }
  const banco = `Banco ${marca}`;
  const bancoId = await api.rpc("admin_crear_cuenta_financiera", { p_nombre: banco, p_tipo: "banco" });
  expect(bancoId.error).toBeNull();
  const pago = await registrarPagoOficina(api, { familia: familiaId, centavos: 10000, fecha: hoy, medio: "transferencia", referencia: `SALDO ${marca}`, clave: randomUUID() });
  expect(pago.error).toBeNull();
  const pagoId = pago.data as string;
  expect((await api.rpc("admin_registrar_pago_en_cuenta", { p_pago: pagoId, p_cuenta: bancoId.data, p_fecha: hoy, p_clave: randomUUID() })).error).toBeNull();
  const recibo = (await api.from("pagos").select("recibo_numero").eq("id", pagoId).single()).data!.recibo_numero as number;
  const numeroRecibo = `R-${String(recibo).padStart(6, "0")}`;

  // 1. La administración emite los cargos desde la ficha: el saldo cubre a Ana
  // y parte de Bruno.
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  await expect(await emitirDesdeFicha(admin.page, alumnos.Ana, periodo)).toHaveText(
    "Cargo emitido. Se aplicaron $60.00 del saldo a favor y el cargo quedó pagado.",
  );
  await expect(admin.page.getByRole("table", { name: "Cargos pagados y anulados" })).toContainText("Pagado");
  await captura(admin.page, testInfo, "01-admin-cargo-con-saldo.png");
  await expect(await emitirDesdeFicha(admin.page, alumnos.Bruno, periodo)).toHaveText(
    "Cargo emitido. Se aplicaron $40.00 del saldo a favor; quedan $20.00 pendientes.",
  );
  await expect(admin.page.getByRole("table", { name: "Cargos por cobrar" })).toContainText("Pago parcial");
  const cargos = Object.fromEntries(
    await Promise.all(
      Object.entries(alumnos).map(async ([n, id]) => [n, (await api.from("cargos").select("id").eq("alumno_id", id).single()).data!.id as string]),
    ),
  );
  // Aplicar el saldo no registra otro ingreso.
  expect((await api.from("movimientos_financieros").select("id").eq("pago_id", pagoId)).data).toHaveLength(1);

  // 2. La familia ve el saldo aplicado.
  const representante = await ingresar(browser, correo, "/acceso", /\/familia\/inicio$/);
  await representante.page.goto("/portal/pagos");
  const resumen = representante.page.getByLabel("Resumen de pagos");
  await expect(resumen).toContainText("Saldo pendiente$20.00");
  await expect(resumen).toContainText("Saldo a favor$0.00");
  await expect(representante.page.getByRole("table", { name: "Cargos pagados y anulados" }).getByRole("row").filter({ hasText: `Ana ${marca} Saldo` })).toContainText("Pagado");
  await captura(representante.page, testInfo, "02-familia-saldo-aplicado.png");

  // 3. Vista previa de la anulación: dos cargos reabiertos y la reversión del banco.
  await admin.page.goto(`/admin/pagos/${pagoId}`);
  const seccion = admin.page.getByRole("region", { name: "Anular la validación" });
  await seccion.getByText("Anular este pago por error de validación").click();
  const efectos = seccion.getByRole("list", { name: "Efectos de la anulación" });
  await expect(efectos.getByRole("listitem")).toHaveCount(4);
  await expect(efectos).toContainText(`Se reabre $60.00 de Ana ${marca} Saldo`);
  await expect(efectos).toContainText(`Se reabre $40.00 de Bruno ${marca} Saldo`);
  await expect(efectos).toContainText(`Se revierte el ingreso de $100.00 en ${banco}`);
  const formulario = seccion.getByRole("form", { name: "Anular pago" });
  await formulario.getByLabel("Motivo de la anulación").fill("La transferencia no llegó al banco: se validó por error");
  await captura(admin.page, testInfo, "03-admin-vista-previa-anulacion.png");

  // Sin la confirmación explícita no se anula.
  await formulario.getByRole("button", { name: "Anular pago" }).click();
  await expect(formulario.getByRole("alert")).toContainText("Confirma que el pago se validó por error");
  expect((await api.from("pagos").select("estado").eq("id", pagoId).single()).data!.estado).toBe("validado");

  await formulario.getByLabel("Confirmo que este pago se validó por error y no es una devolución").check();
  await formulario.getByRole("button", { name: "Anular pago" }).click();
  await expect(admin.page.getByText("Anulado el")).toBeVisible();
  await expect(admin.page.locator(".admin-lead .status-tag")).toHaveText("Anulado");
  await expect(admin.page.getByRole("region", { name: "Anular la validación" })).toHaveCount(0);
  const aplicaciones = admin.page.getByRole("list", { name: "Aplicaciones del pago" });
  await expect(aplicaciones.getByText(/^Compensación por anulación/)).toHaveCount(2);
  await expect(aplicaciones.getByText(/^Saldo a favor aplicado al emitir/)).toHaveCount(2);
  await captura(admin.page, testInfo, "04-admin-pago-anulado.png");

  // La base quedó coherente: cargos reabiertos, banco en cero, recibo conservado.
  expect(await pendienteDe(api, cargos.Ana)).toBe(6000);
  expect(await pendienteDe(api, cargos.Bruno)).toBe(6000);
  const saldoBanco = await api.rpc("saldos_cuentas");
  expect((saldoBanco.data as { cuenta_id: string; saldo: number }[]).find((c) => c.cuenta_id === bancoId.data)!.saldo).toBe(0);
  const anulado = (await api.from("pagos").select("estado, recibo_numero, motivo_anulacion").eq("id", pagoId).single()).data!;
  expect(anulado).toEqual({ estado: "anulado", recibo_numero: recibo, motivo_anulacion: "La transferencia no llegó al banco: se validó por error" });

  // Un segundo intento con otra clave se rechaza y no compensa otra vez.
  const repetido = await api.rpc("admin_anular_pago", { p_pago: pagoId, p_motivo: "Otra vez", p_clave: randomUUID() });
  expect(repetido.error?.message).toBe("El pago ya está anulado. Recarga la página.");
  expect((await api.from("aplicaciones_pago").select("id").eq("pago_id", pagoId)).data).toHaveLength(4);

  // Otras cuentas no anulan ni aplican saldo.
  for (const email of [benitez, entrenador, correo]) {
    const otro = await clienteCon(email);
    const intento = await otro.rpc("admin_anular_pago", { p_pago: pagoId, p_motivo: "x", p_clave: randomUUID() });
    expect(intento.error?.code).toBe("42501");
    const saldo = await otro.rpc("admin_aplicar_saldo", { p_cargo: cargos.Ana, p_clave: randomUUID() });
    expect(saldo.error?.code).toBe("42501");
  }

  // 4. El recibo conserva su número y se identifica como anulado.
  await admin.page.goto(`/recibos/${pagoId}`);
  await expect(admin.page.getByRole("heading", { level: 1 })).toHaveText(`Recibo ${numeroRecibo}Anulado`);
  await expect(admin.page.getByRole("note")).toContainText("Este recibo se anuló");
  await captura(admin.page, testInfo, "05-recibo-anulado.png");

  // 5. La familia ve el pago anulado y sus cargos pendientes otra vez.
  await representante.page.reload();
  await expect(resumen).toContainText("Saldo pendiente$120.00");
  const tarjeta = representante.page.getByRole("list", { name: /^(Comprobantes en revisión|Pagos validados y anulados)$/ }).getByRole("listitem").first();
  await expect(tarjeta).toContainText("Anulado");
  await expect(tarjeta).toContainText("La transferencia no llegó al banco");
  await expect(tarjeta.getByRole("link", { name: `Recibo ${numeroRecibo}` })).toBeVisible();
  await captura(representante.page, testInfo, "06-familia-pago-anulado.png");
  await representante.cerrar();

  // 6. Caja, reporte y Excel: el pago no suma, el banco queda en cero y el
  // pago anulado aparece con su motivo.
  await admin.page.goto("/admin/caja-bancos");
  await expect(admin.page.getByRole("list", { name: "Cuentas del club" }).getByRole("listitem").filter({ hasText: banco })).toContainText("Saldo $0.00");
  await expect(admin.page.getByRole("list", { name: "Pagos validados por registrar" }).getByText(familia)).toHaveCount(0);
  await admin.page.goto("/admin/reportes");
  await expect(admin.page.getByRole("region", { name: "Cotejo de pagos validados" })).toContainText("Anulados por error de validación");
  await expect(admin.page.getByRole("region", { name: "Cotejo de pagos validados" }).getByRole("status")).toHaveText(/^Cuadra/);
  await captura(admin.page, testInfo, "07-admin-reporte.png");
  const [descarga] = await Promise.all([admin.page.waitForEvent("download"), admin.page.getByRole("link", { name: "Descargar Excel" }).click()]);
  const ruta = testInfo.outputPath(`reporte-${hoy}.xlsx`);
  await descarga.saveAs(ruta);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(ruta);
  const hojaAnulados = libro.getWorksheet("Pagos anulados")!;
  const filas: unknown[][] = [];
  hojaAnulados.eachRow((f) => filas.push((f.values as unknown[]).slice(1)));
  const fila = filas.find((f) => f[2] === numeroRecibo)!;
  expect(fila[1]).toBe(familia);
  expect(fila[4]).toBe(100);
  expect(fila[7]).toBe("La transferencia no llegó al banco: se validó por error");
  // Sin pagos validados ni cargos con el período empezado, la familia no
  // figura en la hoja de saldos al corte de hoy.
  const saldos: unknown[][] = [];
  libro.getWorksheet("Saldos")!.eachRow((f) => saldos.push((f.values as unknown[]).slice(1)));
  expect(saldos.find((f) => f[0] === familia)).toBeUndefined();
  await admin.cerrar();
}
