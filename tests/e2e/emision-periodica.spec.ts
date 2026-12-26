import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
import { devices, expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { formatearDia as dia } from "../../src/modules/finanzas/planes/vigencia";
import { registrarPagoOficina } from "./cobro";

// T021 (segunda entrega): configuración de la emisión en el plan, vista
// previa, programador local, lote con su resultado, reintento, lectura
// familiar y conciliación con Caja y Excel. Datos ficticios; escritorio y
// móvil crean cada uno su plan, sus familias y su banco.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return {
    url,
    publicable: process.env.SUPABASE_PUBLISHABLE_KEY!,
    secreta: process.env.SUPABASE_SECRET_KEY!,
    programador: process.env.PROGRAMADOR_EMISION_SECRETO!,
  };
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

// Como los mensajes de la base: DD/MM/AAAA.
function diaBase(iso: string) {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

// Mes siguiente: con 31 días de anticipación siempre es el período que toca hoy.
function mesSiguiente(hoy: string) {
  const [anio, mes] = hoy.split("-").map(Number);
  const desde = new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10);
  const hasta = new Date(Date.UTC(anio, mes + 1, 0)).toISOString().slice(0, 10);
  return { desde, hasta, quince: `${desde.slice(0, 8)}15`, vence: `${desde.slice(0, 8)}05` };
}

async function ingresar(browser: Browser, email: string, acceso: string, destino: RegExp, testInfo: TestInfo) {
  const dispositivo = testInfo.project.name === "móvil" ? devices["Pixel 7"] : devices["Desktop Chrome"];
  const contexto = await browser.newContext(dispositivo);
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

// Las familias quedan con cargos: comparten el turno de las pruebas que
// cuentan deudas o el programador (avisos, caja y saldo a favor).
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

async function programador(base: string, secreto: string) {
  const respuesta = await fetch(`${base}/api/programador/emision`, { method: "POST", headers: { authorization: `Bearer ${secreto}` } });
  return { estado: respuesta.status, cuerpo: (await respuesta.json()) as { procesados?: number; pendientes?: number; pausado?: boolean; error?: string } };
}

test("la emisión periódica sigue la configuración del plan, aplica el saldo y deja cada candidato con su resultado", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(300_000);
  await conTurno(() => recorrido(browser, baseURL!, testInfo));
});

async function recorrido(browser: Browser, base: string, testInfo: TestInfo) {
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
  const { url, secreta, programador: secreto } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const api = await clienteCon(administracion);
  const hoy = hoyEnQuito();
  const periodo = mesSiguiente(hoy);

  // Plan mensual propio de USD 50 y tres familias: con USD 80 de crédito en
  // el banco, con USD 20 en efectivo y sin crédito. Dario empieza el 15.
  const planNombre = `Mensual Emisión ${marca}`;
  const plan = await api.rpc("admin_guardar_plan", { p_id: null, p_nombre: planNombre, p_tipo: "mensualidad", p_periodicidad: "mensual" });
  expect(plan.error).toBeNull();
  const planId = plan.data as string;
  expect((await api.rpc("admin_crear_tarifa", { p_plan: planId, p_importe_centavos: 5000, p_desde: hoy })).error).toBeNull();
  const categoria = await api.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const correo = `emision-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familias: Record<string, string> = {};
  for (const letra of ["A", "B", "C"]) {
    const id = randomUUID();
    expect((await api.rpc("admin_crear_familia", { p_id: id, p_nombre: `Familia Emisión ${letra} ${marca}` })).error).toBeNull();
    familias[letra] = id;
  }
  expect((await servicio.from("familia_miembros").insert({ familia_id: familias.A, user_id: usuario.data.user!.id })).error).toBeNull();
  const alumnos: Record<string, string> = {};
  for (const [nombre, familia, desde] of [
    ["Ana", "A", periodo.desde],
    ["Bruno", "B", periodo.desde],
    ["Carla", "C", periodo.desde],
    ["Dario", "C", periodo.quince],
  ] as const) {
    const alta = await api.rpc("admin_crear_alumno", {
      p_nombres: `${nombre} ${marca}`,
      p_apellidos: "Emisión",
      p_categoria: categoria.data!.id,
      p_familia: familias[familia],
      p_grupo: "e0000000-0000-4000-8000-000000000002",
    });
    expect(alta.error).toBeNull();
    expect((await api.rpc("admin_asignar_plan", { p_alumno: alta.data, p_plan: planId, p_desde: desde })).error).toBeNull();
    alumnos[nombre] = alta.data as string;
  }
  const banco = `Banco Emisión ${marca}`;
  const bancoId = await api.rpc("admin_crear_cuenta_financiera", { p_nombre: banco, p_tipo: "banco" });
  expect(bancoId.error).toBeNull();
  const pagoA = await registrarPagoOficina(api, { familia: familias.A, centavos: 8000, fecha: hoy, medio: "transferencia", referencia: `EMISION ${marca}`, clave: randomUUID() });
  expect(pagoA.error).toBeNull();
  expect((await api.rpc("admin_registrar_pago_en_cuenta", { p_pago: pagoA.data, p_cuenta: bancoId.data, p_fecha: hoy, p_clave: randomUUID() })).error).toBeNull();
  const pagoB = await registrarPagoOficina(api, { familia: familias.B, centavos: 2000, fecha: hoy, medio: "efectivo", referencia: null, clave: randomUUID() });
  expect(pagoB.error).toBeNull();

  // 1. Configuración en la tarjeta del plan. Un inicio que no es día 1 se rechaza.
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/, testInfo);
  await admin.page.goto("/admin/planes");
  const tarjeta = admin.page.getByRole("region", { name: planNombre });
  await expect(tarjeta).toContainText("Sin configurar: los cargos se emiten a mano desde la ficha del alumno.");
  await tarjeta.getByText("Configurar la emisión automática").click();
  const configuracion = tarjeta.getByRole("form", { name: `Emisión automática de ${planNombre}` });
  await expect(configuracion.getByLabel("Rige desde")).toHaveValue(hoy);
  await configuracion.getByLabel("Primer período automático").fill(periodo.quince);
  await configuracion.getByLabel("Días de anticipación").fill("31");
  await configuracion.getByLabel("Días hasta el vencimiento").fill("4");
  await configuracion.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(configuracion.getByRole("alert")).toHaveText("El primer período de un plan mensual empieza el día 1.");
  await configuracion.getByLabel("Primer período automático").fill(periodo.desde);
  await configuracion.getByLabel("Períodos parciales").selectOption({ label: "Dejar para revisión" });
  await configuracion.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(configuracion.getByRole("status")).toContainText("Configuración guardada.");
  await expect(tarjeta).toContainText(`Desde el período del ${dia(periodo.desde)} (mensual): se emite 31 días antes del período y vence 4 días después del inicio.`);
  await captura(admin.page, testInfo, "01-admin-configuracion-plan.png");

  // 2. Vista previa del período: nada escrito todavía.
  await admin.page.goto("/admin/emision");
  const estadoProgramador = admin.page.getByRole("form", { name: "Estado del programador" });
  if (await estadoProgramador.getByRole("button", { name: "Activar" }).isVisible()) {
    await estadoProgramador.getByRole("button", { name: "Activar" }).click();
    await expect(estadoProgramador.getByRole("status")).toHaveText("Programador activo.");
  }
  await expect(admin.page.getByRole("heading", { name: "Programador" })).toContainText("Activo");
  const planes = admin.page.getByRole("list", { name: "Configuración por plan" });
  const filaPlan = planes.getByRole("listitem").filter({ hasText: planNombre });
  await expect(filaPlan).toContainText("Automática");
  await expect(filaPlan).toContainText(`Hoy corresponde el período del ${dia(periodo.desde)} al ${dia(periodo.hasta)}.`);
  const pedirVista = admin.page.getByRole("form", { name: "Preparar vista previa" });
  await pedirVista.getByLabel("Plan (para recuperar)").selectOption({ label: planNombre });
  await pedirVista.getByLabel("Inicio del período").fill(periodo.desde);
  await pedirVista.getByRole("button", { name: "Ver vista previa" }).click();
  const totales = admin.page.getByLabel("Totales de la vista previa");
  await expect(totales).toContainText("Se emiten3");
  await expect(totales).toContainText("Importe$150.00");
  await expect(totales).toContainText("Saldo a favor aplicado$70.00");
  await expect(totales).toContainText("Para revisar1");
  const vista = admin.page.getByRole("table", { name: "Candidatos de la vista previa" });
  await expect(vista.getByRole("row").filter({ hasText: `Dario ${marca}` })).toContainText("Para revisar");
  await expect(vista.getByRole("row").filter({ hasText: `Ana ${marca}` })).toContainText("$50.00");
  await captura(admin.page, testInfo, "02-admin-vista-previa.png");
  expect((await api.from("emisiones").select("id").eq("plan_id", planId)).data).toHaveLength(0);

  // 3. El programador local: sin el secreto no corre; con él emite el período.
  expect((await programador(base, "no-es-el-secreto")).estado).toBe(401);
  const ejecucion = await programador(base, secreto);
  expect(ejecucion.estado).toBe(200);
  expect(ejecucion.cuerpo.pausado).toBe(false);
  expect(ejecucion.cuerpo.pendientes).toBe(0);
  expect(ejecucion.cuerpo.procesados).toBeGreaterThanOrEqual(4);
  const repetida = await programador(base, secreto);
  expect(repetida.cuerpo.procesados).toBe(0);
  const cargos = (await api.from("cargos").select("alumno_id, importe_centavos, vence_el").eq("plan_id", planId).is("anulado_en", null)).data!;
  expect(cargos).toHaveLength(3);
  expect(new Set(cargos.map((c) => c.vence_el))).toEqual(new Set([periodo.vence]));

  // 4. El lote del día con el resultado de cada candidato.
  await admin.page.goto("/admin/emision");
  await admin.page.getByRole("table", { name: "Lotes de emisión" }).getByRole("link", { name: `Programado del ${dia(hoy)}` }).click();
  await expect(admin.page.getByRole("heading", { level: 1 })).toHaveText(`Lote programado del ${dia(hoy)}`);
  const busqueda = admin.page.getByRole("search", { name: "Buscar alumno" });
  await busqueda.getByLabel("Buscar alumno").fill(marca);
  await busqueda.getByRole("button", { name: "Buscar" }).click();
  const candidatos = admin.page.getByRole("table", { name: "Candidatos del lote" });
  await expect(candidatos.getByRole("row")).toHaveCount(5);
  await expect(candidatos.getByRole("row").filter({ hasText: `Ana ${marca}` })).toContainText("Emitido");
  await expect(candidatos.getByRole("row").filter({ hasText: `Ana ${marca}` })).toContainText("$0.00");
  const filaBruno = candidatos.getByRole("row").filter({ hasText: `Bruno ${marca}` });
  await expect(filaBruno.getByRole("cell").nth(2)).toHaveText("$20.00");
  await expect(filaBruno.getByRole("cell").nth(3)).toHaveText("$30.00");
  const filaDario = candidatos.getByRole("row").filter({ hasText: `Dario ${marca}` });
  await expect(filaDario).toContainText("Para revisar");
  await expect(filaDario).toContainText(`El plan cubre del ${diaBase(periodo.quince)} al ${diaBase(periodo.hasta)}, no el período completo.`);
  await captura(admin.page, testInfo, "03-admin-lote.png");

  // Reintento explícito: vuelve a pendiente, se procesa y, sin otro cambio,
  // queda en revisión con dos intentos. No se crea ningún cargo.
  await filaDario.getByText("Reintentar").click();
  const reintento = filaDario.getByRole("form", { name: `Reintentar la emisión de Dario ${marca} Emisión` });
  await reintento.getByLabel("Qué cambió").fill("Comprobar la fecha de alta");
  await reintento.getByRole("button", { name: "Dejar pendiente" }).click();
  // Al guardarse, la fila pasa a pendiente y el formulario desaparece.
  await expect(candidatos.getByRole("row").filter({ hasText: `Dario ${marca}` })).toContainText("Pendiente");
  const procesar = admin.page.getByRole("form", { name: "Procesar el lote" });
  await expect(admin.page.getByRole("heading", { name: "1 candidato pendiente" })).toBeVisible();
  await procesar.getByRole("button", { name: "Procesar pendientes" }).click();
  await expect(procesar.getByRole("status")).toHaveText("Se procesó 1 candidato. Revisa el resultado abajo.");
  await admin.page.reload();
  await expect(candidatos.getByRole("row").filter({ hasText: `Dario ${marca}` })).toContainText("Para revisar 2 intentos");
  expect((await api.from("cargos").select("id").eq("alumno_id", alumnos.Dario)).data).toHaveLength(0);

  // 5. La ficha de Bruno muestra el saldo aplicado al cargo nuevo.
  await admin.page.goto(`/admin/alumnos/${alumnos.Bruno}`);
  await expect(admin.page.getByRole("table", { name: "Cargos por cobrar" })).toContainText("Pago parcial");

  // 6. La familia A ve el cargo pagado con su saldo y el resto a favor.
  const representante = await ingresar(browser, correo, "/acceso", /\/familia\/inicio$/, testInfo);
  await representante.page.goto("/portal/pagos");
  const resumen = representante.page.getByLabel("Resumen de pagos");
  await expect(resumen).toContainText("Saldo a favor$30.00");
  const cargosPagados = representante.page.getByRole("table", { name: "Cargos pagados y anulados" });
  await expect(cargosPagados.getByRole("row").filter({ hasText: planNombre })).toContainText("Pagado");
  await captura(representante.page, testInfo, "04-familia-cargo-emitido.png");
  await representante.cerrar();

  // 7. Caja y Excel: emitir y aplicar saldo no mueve dinero. El cargo del mes
  // siguiente entra en el reporte desde el inicio de su período; al corte de
  // hoy el crédito de la familia A sigue como saldo a favor.
  const movimientos = await api.from("movimientos_financieros").select("pago_id, importe_centavos").in("pago_id", [pagoA.data, pagoB.data]);
  expect(movimientos.error).toBeNull();
  expect(movimientos.data).toEqual([{ pago_id: pagoA.data, importe_centavos: 8000 }]);
  await admin.page.goto("/admin/caja-bancos");
  await expect(admin.page.getByRole("list", { name: "Cuentas del club" }).getByRole("listitem").filter({ hasText: banco })).toContainText("Saldo $80.00");
  await admin.page.goto("/admin/reportes");
  await expect(admin.page.getByRole("region", { name: "Cotejo de pagos validados" }).getByRole("status")).toHaveText(/^Cuadra/);
  const [descarga] = await Promise.all([admin.page.waitForEvent("download"), admin.page.getByRole("link", { name: "Descargar Excel" }).click()]);
  const ruta = testInfo.outputPath(`reporte-${hoy}.xlsx`);
  await descarga.saveAs(ruta);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(ruta);
  const filas = (nombre: string) => {
    const lista: unknown[][] = [];
    libro.getWorksheet(nombre)!.eachRow((f) => lista.push((f.values as unknown[]).slice(1)));
    return lista;
  };
  expect(filas("Cargos").filter((f) => f[2] === planNombre)).toHaveLength(0);
  const saldoA = filas("Saldos").find((f) => f[0] === `Familia Emisión A ${marca}`)!;
  expect(saldoA[1]).toBe(80);
  expect(saldoA[3]).toBe(80);
  await admin.cerrar();
}
