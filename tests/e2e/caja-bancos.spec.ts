import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { irA } from "./navegar";
import { registrarPagoOficina } from "./cobro";

// T011: caja, banco, reporte y Excel con datos ficticios. Escritorio y móvil
// comparten la base y otras pruebas escriben a la vez: cada recorrido crea su
// familia, sus alumnos y sus cuentas, y coteja solo lo suyo además de que el
// reporte completo cuadre.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const carrera = "familia.carrera@ejemplo.test";
const entrenador = "entrenador.ruiz@ejemplo.test";

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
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

// La familia de esta prueba queda con deuda y alumnos en un grupo: entraría
// en la vista previa de avisos y recordatorios de avisos.spec.ts mientras
// esta la confirma. Se usa el mismo turno que esa prueba.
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

// Valor mostrado de una celda: el resultado de una fórmula o el valor.
function valor(celda: ExcelJS.CellValue) {
  return typeof celda === "object" && celda !== null && "result" in celda ? celda.result : celda;
}

function filas(hoja: ExcelJS.Worksheet) {
  const resultado: unknown[][] = [];
  hoja.eachRow((fila) => resultado.push((fila.values as ExcelJS.CellValue[]).slice(1).map(valor)));
  return resultado;
}

test("caja, banco, corrección, reporte y Excel cuadran con los pagos validados", async ({ browser }, testInfo) => {
  test.setTimeout(300_000);
  await conTurno(() => recorrido(browser, testInfo));
});

async function recorrido(browser: Browser, testInfo: TestInfo) {
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
  const familia = `Familia Caja ${marca}`;
  const caja = `Caja ${marca}`;
  const banco = `Banco ${marca}`;
  const hoy = hoyEnQuito();
  const inicioMes = `${hoy.slice(0, 8)}01`;
  const [anio, mes] = hoy.split("-").map(Number);
  const finMes = new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);

  // Datos de partida con la API de administración: una familia, dos alumnos
  // con un cargo de USD 60 cada uno y dos pagos validados. El efectivo (USD 40)
  // paga una parte de Ana; la transferencia (USD 100) paga a Bruno y USD 10 de
  // Ana, y deja USD 30 a favor.
  const api = await clienteCon(administracion);
  const familiaId = randomUUID();
  expect((await api.rpc("admin_crear_familia", { p_id: familiaId, p_nombre: familia })).error).toBeNull();
  const categoria = await api.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const plan = await api.from("planes").select("id").eq("nombre", "Mensualidad Sub 10 a Sub 12").single();
  const cargos: Record<string, string> = {};
  for (const nombre of ["Ana", "Bruno"]) {
    const alta = await api.rpc("admin_crear_alumno", {
      p_nombres: `${nombre} ${marca}`,
      p_apellidos: "Caja",
      p_categoria: categoria.data!.id,
      p_familia: familiaId,
      p_grupo: "e0000000-0000-4000-8000-000000000002",
    });
    expect(alta.error).toBeNull();
    expect((await api.rpc("admin_asignar_plan", { p_alumno: alta.data, p_plan: plan.data!.id, p_desde: inicioMes })).error).toBeNull();
    const asignacion = await api.from("matricula_planes").select("id, matriculas!inner(alumno_id)").eq("matriculas.alumno_id", alta.data).single();
    const cargo = await api.rpc("admin_emitir_cargo", {
      p_asignacion: asignacion.data!.id,
      p_desde: inicioMes,
      p_hasta: finMes,
      p_vence: inicioMes,
      p_importe_centavos: 6000,
      p_motivo: "Prueba de caja y banco",
      p_clave: randomUUID(),
    });
    expect(cargo.error).toBeNull();
    cargos[nombre] = cargo.data as string;
  }
  const efectivo = await registrarPagoOficina(api, { familia: familiaId, centavos: 4000, fecha: hoy, medio: "efectivo", referencia: `EF ${marca}`, clave: randomUUID() });
  const transferencia = await registrarPagoOficina(api, { familia: familiaId, centavos: 10000, fecha: hoy, medio: "transferencia", referencia: `TR ${marca}`, clave: randomUUID() });
  expect(efectivo.error).toBeNull();
  expect(transferencia.error).toBeNull();
  for (const [pago, cargo, importe] of [
    [efectivo.data, cargos.Ana, 4000],
    [transferencia.data, cargos.Bruno, 6000],
    [transferencia.data, cargos.Ana, 1000],
  ] as const) {
    expect((await api.rpc("admin_aplicar_pago", { p_pago: pago, p_cargo: cargo, p_importe_centavos: importe, p_clave: randomUUID() })).error).toBeNull();
  }

  // La administración crea su caja y su banco.
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  await irA(admin.page, "Administración", "Caja y bancos");
  await expect(admin.page.getByRole("heading", { name: "Caja y bancos", level: 1 })).toBeVisible();
  const crear = admin.page.getByRole("form", { name: "Crear cuenta" });
  await crear.getByLabel("Nombre de la cuenta").fill(caja);
  await crear.getByLabel("Tipo").selectOption("caja");
  await crear.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(crear.getByRole("status")).toHaveText("Cuenta creada.");
  await crear.getByLabel("Nombre de la cuenta").fill(banco);
  await crear.getByLabel("Tipo").selectOption("banco");
  await crear.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(admin.page.getByRole("list", { name: "Cuentas del club" })).toContainText(banco);

  // Los dos pagos esperan su registro. El efectivo entra en la caja desde la lista.
  const pendientes = admin.page.getByRole("list", { name: "Pagos validados por registrar" });
  const pendienteEfectivo = pendientes.getByRole("listitem").filter({ hasText: `${familia} · $40.00` });
  await expect(pendienteEfectivo).toContainText("Efectivo");
  await expect(pendientes.getByRole("listitem").filter({ hasText: `${familia} · $100.00` })).toContainText("Transferencia");
  await expect(pendienteEfectivo.getByLabel("Cuenta").getByRole("option", { name: banco })).toHaveCount(0);
  await pendienteEfectivo.getByLabel("Cuenta").selectOption({ label: caja });
  await captura(admin.page, testInfo, "01-admin-pagos-por-registrar.png");
  await pendienteEfectivo.getByRole("button", { name: "Registrar" }).click();
  await expect(pendientes.getByRole("listitem").filter({ hasText: `${familia} · $40.00` })).toHaveCount(0);

  // La transferencia se registra en el banco desde la ficha del pago.
  await admin.page.goto(`/admin/pagos/${transferencia.data}`);
  const registrar = admin.page.getByRole("form", { name: "Registrar pago en caja o banco" });
  await registrar.getByLabel("Cuenta").selectOption({ label: banco });
  await registrar.getByRole("button", { name: "Registrar en la cuenta" }).click();
  await expect(admin.page.getByRole("region", { name: "Caja o banco" })).toContainText(`Registrado en ${banco}`);
  await expect(admin.page.getByRole("list", { name: "Datos del pago" })).toContainText("$30.00");

  // Un segundo registro del mismo pago, aunque llegue por otra vía, se rechaza.
  const repetido = await api.rpc("admin_registrar_pago_en_cuenta", {
    p_pago: transferencia.data,
    p_cuenta: "e4000000-0000-4000-8000-000000000002",
    p_fecha: hoy,
    p_clave: randomUUID(),
  });
  expect(repetido.error?.message).toBe("Este pago ya está registrado en caja o banco.");

  // Un gasto en la caja y un arbitraje registrado por error en el banco.
  await admin.page.goto("/admin/caja-bancos");
  const movimiento = admin.page.getByRole("form", { name: "Registrar ingreso o gasto" });
  for (const [cuenta, concepto, importe] of [
    [caja, `Compra de conos ${marca}`, "15"],
    [banco, `Arbitraje ${marca}`, "18.00"],
  ]) {
    await movimiento.getByLabel("Cuenta").selectOption({ label: cuenta });
    await movimiento.getByLabel("Tipo").selectOption("gasto");
    await movimiento.getByLabel("Concepto").fill(concepto);
    await movimiento.getByLabel("Importe en USD").fill(importe);
    await movimiento.getByRole("button", { name: "Registrar movimiento" }).click();
    await expect(movimiento.getByRole("status")).toHaveText("Movimiento registrado.");
    await expect(admin.page.getByRole("table", { name: "Movimientos de caja y banco" })).toContainText(concepto);
  }

  // Corrección: el arbitraje se pagó en efectivo. Se revierte en el banco y se
  // registra en la caja; los tres movimientos se conservan.
  await admin.page.getByRole("link", { name: `Arbitraje ${marca}` }).click();
  await expect(admin.page).toHaveURL(/\/admin\/caja-bancos\/movimientos\/[0-9a-f-]{36}\?volver=/);
  const corregir = admin.page.getByRole("form", { name: "Corregir movimiento" });
  await corregir.getByLabel("Motivo").fill("Se pagó en efectivo");
  await corregir.getByLabel("Cuenta correcta").selectOption({ label: caja });
  await corregir.getByRole("button", { name: "Registrar corrección" }).click();
  await expect(admin.page.getByText("Revertido", { exact: true })).toBeVisible();
  const historial = admin.page.getByRole("list", { name: "Historial del movimiento" });
  await expect(historial.getByRole("listitem")).toHaveCount(3);
  await expect(historial).toContainText(`Reversión: $18.00 · ${banco}`);
  await expect(historial).toContainText(`Reemplazo: -$18.00 · ${caja}`);
  await expect(admin.page.getByRole("form", { name: "Corregir movimiento" })).toHaveCount(0);
  await captura(admin.page, testInfo, "02-admin-correccion.png");

  // Movimientos de la caja.
  await admin.page.goto("/admin/caja-bancos");
  const filtrosCaja = admin.page.getByRole("search", { name: "Buscar por concepto, referencia, familia o recibo" });
  await filtrosCaja.getByLabel("Cuenta").selectOption({ label: caja });
  await filtrosCaja.getByRole("button", { name: "Buscar" }).click();
  const tabla = admin.page.getByRole("table", { name: "Movimientos de caja y banco" });
  await expect(tabla.getByRole("row")).toHaveCount(4);
  await expect(admin.page.getByRole("list", { name: "Cuentas del club" }).getByRole("listitem").filter({ hasText: caja })).toContainText("Saldo $7.00");
  await captura(admin.page, testInfo, "03-admin-movimientos-caja.png");

  // Reporte al corte: cada cuenta con lo suyo y el cotejo cuadra.
  await irA(admin.page, "Administración", "Reportes");
  const cuentas = admin.page.getByRole("table", { name: "Saldo por cuenta" });
  await expect(cuentas.getByRole("row").filter({ hasText: caja })).toContainText("$40.00$0.00$33.00$7.00");
  await expect(cuentas.getByRole("row").filter({ hasText: banco })).toContainText("$100.00$0.00$0.00$100.00");
  await expect(admin.page.getByRole("region", { name: "Cotejo de pagos validados" }).getByRole("status")).toHaveText(/^Cuadra/);
  await captura(admin.page, testInfo, "04-admin-reporte.png");

  // Excel: se descarga, se abre y coteja cuenta, pagos, cargos y saldos.
  const [descarga] = await Promise.all([admin.page.waitForEvent("download"), admin.page.getByRole("link", { name: "Descargar Excel" }).click()]);
  expect(descarga.suggestedFilename()).toBe(`hope-team-reporte-${hoy}.xlsx`);
  const ruta = testInfo.outputPath(`reporte-${hoy}.xlsx`);
  await descarga.saveAs(ruta);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(ruta);
  expect(libro.worksheets.map((h) => h.name)).toEqual(["Resumen", "Movimientos", "Cargos", "Saldos", "Pagos sin registrar", "Pagos anulados"]);

  const resumen = filas(libro.getWorksheet("Resumen")!);
  expect(resumen.find((f) => f[0] === caja)).toEqual([caja, "Caja", "Activa", 40, 0, 33, 7]);
  expect(resumen.find((f) => f[0] === banco)).toEqual([banco, "Banco", "Activa", 100, 0, 0, 100]);
  const validados = resumen.find((f) => f[0] === "Pagos validados hasta el corte")!;
  const registrados = resumen.find((f) => f[0] === "Registrados una vez en caja o banco")!;
  const sinRegistrar = resumen.find((f) => f[0] === "Sin registrar en caja o banco")!;
  expect(Math.round((validados[3] as number) * 100)).toBe(Math.round(((registrados[3] as number) + (sinRegistrar[3] as number)) * 100));

  // Cada pago de la familia aparece una vez como movimiento vigente; la
  // corrección deja tres filas del arbitraje que suman lo mismo que una.
  const movimientos = filas(libro.getWorksheet("Movimientos")!);
  const deLaFamilia = movimientos.filter((f) => f[6] === familia);
  expect(deLaFamilia.map((f) => [f[1], f[7], f[9]])).toEqual([
    [caja, "Vigente", 40],
    [banco, "Vigente", 100],
  ]);
  const arbitraje = movimientos.filter((f) => f[3] === `Arbitraje ${marca}`);
  expect(arbitraje.map((f) => [f[1], f[7], f[9]]).sort((a, b) => String(a[1]).localeCompare(String(b[1])))).toEqual([
    [caja, "Reemplazo", -18],
    [banco, "Reversión", 18],
    [banco, "Revertido", -18],
  ]);
  const deCaja = movimientos.filter((f) => f[1] === caja);
  expect(Math.round(deCaja.reduce((t, f) => t + (f[9] as number) * 100, 0))).toBe(700);
  const total = movimientos.at(-1)!;
  expect(total[8]).toBe("Total");
  expect(Math.round((total[9] as number) * 100)).toBe(Math.round(movimientos.slice(1, -1).reduce((t, f) => t + (f[9] as number) * 100, 0)));

  const cargosHoja = filas(libro.getWorksheet("Cargos")!).filter((f) => String(f[0]).endsWith(`${marca} Caja`));
  expect(cargosHoja.map((f) => [f[0], f[6], f[7], f[8], f[9]])).toEqual([
    [`Ana ${marca} Caja`, 60, 50, 10, "Parcial"],
    [`Bruno ${marca} Caja`, 60, 60, 0, "Pagado"],
  ]);
  expect(filas(libro.getWorksheet("Saldos")!).find((f) => f[0] === familia)).toEqual([familia, 140, 110, 30, 10]);

  // Permisos: la familia y el responsable no ven caja ni reportes, ni por la
  // API; sin sesión se pide el acceso administrativo.
  const familiaSesion = await ingresar(browser, carrera, "/acceso", /\/familia\/inicio$/);
  expect((await familiaSesion.page.request.get(`/admin/reportes/excel?corte=${hoy}`)).status()).toBe(404);
  expect((await familiaSesion.page.goto("/admin/caja-bancos"))?.status()).toBe(404);
  const entrenadorSesion = await ingresar(browser, entrenador, "/entrenador/acceso", /\/entrenador\/calendario$/);
  expect((await entrenadorSesion.page.request.get(`/admin/reportes/excel?corte=${hoy}`)).status()).toBe(404);
  expect((await entrenadorSesion.page.goto("/admin/reportes"))?.status()).toBe(404);
  const anonimo = await browser.newContext();
  const sinSesion = await anonimo.request.get(`/admin/reportes/excel?corte=${hoy}`, { maxRedirects: 0 });
  expect(sinSesion.status()).toBe(307);
  expect(sinSesion.headers().location).toContain("/admin/acceso");
  await anonimo.close();

  const apiFamilia = await clienteCon(carrera);
  expect((await apiFamilia.from("movimientos_financieros").select("id")).data).toEqual([]);
  expect((await apiFamilia.from("cuentas_financieras").select("id")).data).toEqual([]);
  expect((await apiFamilia.rpc("admin_reporte_financiero", { p_corte: hoy })).error?.code).toBe("42501");
  const intento = await apiFamilia.rpc("admin_registrar_movimiento", {
    p_cuenta: "e4000000-0000-4000-8000-000000000001",
    p_tipo: "ingreso",
    p_fecha: hoy,
    p_concepto: "Intento",
    p_referencia: null,
    p_importe_centavos: 100,
    p_clave: randomUUID(),
  });
  expect(intento.error?.code).toBe("42501");

  await Promise.all([admin.cerrar(), familiaSesion.cerrar(), entrenadorSesion.cerrar()]);
}
