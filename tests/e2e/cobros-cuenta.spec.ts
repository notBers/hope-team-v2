import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { createClient } from "@supabase/supabase-js";
import { devices, expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { describirPeriodo } from "../../src/modules/finanzas/cobros/saldos";
import { esperarEnvio, esperarValidacion, validarComprobante } from "./cobro";

// T027, PR C: el programador real emite el período, el cargo aparece en Cobros,
// en la cuenta y en el portal; repetirlo no duplica nada. Un alumno compartido
// se cuenta una vez; al revocar el vínculo sale de la otra cuenta. La familia
// envía un comprobante, la administración lo aplica y la deuda, la cuenta y la
// caja cuadran con un único depósito. Datos ficticios; cada proyecto crea los suyos.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

process.loadEnvFile(".env.local");
expect(new URL(process.env.SUPABASE_URL!).hostname).toBe("127.0.0.1");
const servicio = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, opciones);

async function clienteCon(email: string) {
  const cliente = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, opciones);
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  expect(error).toBeNull();
  return cliente;
}

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
}

// Primer y último día del mes desplazado `n` meses desde hoy.
function mes(hoy: string, n: number) {
  const [anio, m] = hoy.split("-").map(Number);
  return {
    desde: new Date(Date.UTC(anio, m - 1 + n, 1)).toISOString().slice(0, 10),
    hasta: new Date(Date.UTC(anio, m + n, 0)).toISOString().slice(0, 10),
  };
}

async function pdf() {
  const documento = await PDFDocument.create();
  documento.setTitle(randomUUID());
  documento.addPage();
  return Buffer.from(await documento.save());
}

async function ingresar(browser: Browser, email: string, acceso: string, destino: RegExp, testInfo: TestInfo) {
  const contexto = await browser.newContext(testInfo.project.name === "móvil" ? devices["Pixel 7"] : devices["Desktop Chrome"]);
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(destino);
  return { page, cerrar: () => contexto.close() };
}

// Captura a la medida del proyecto y, en escritorio, también a 320 y 640 px.
async function capturas(page: Page, testInfo: TestInfo, nombre: string) {
  const original = page.viewportSize()!;
  const anchos = testInfo.project.name === "escritorio" ? [original.width, 320, 640] : [original.width];
  for (const ancho of anchos) {
    if (ancho !== original.width) await page.setViewportSize({ width: ancho, height: original.height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${nombre} sin desbordar a ${ancho} px`).toBeLessThanOrEqual(ancho);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: testInfo.outputPath(ancho === original.width ? `${nombre}.png` : `${nombre}-${ancho}.png`), fullPage: true });
  }
  await page.setViewportSize(original);
}

// El programador emite para todo el club: comparte turno con las demás
// pruebas que lo ejecutan o cuentan deudas.
async function conTurno<T>(fn: () => Promise<T>): Promise<T> {
  const ruta = join(tmpdir(), "leones-fc-cola-envios.lock");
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

async function programador(base: string) {
  const respuesta = await fetch(`${base}/api/programador/emision`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.PROGRAMADOR_EMISION_SECRETO}` },
  });
  expect(respuesta.status).toBe(200);
  return (await respuesta.json()) as { procesados: number; pendientes: number; pausado: boolean };
}

test("el programador emite, Cobros y la cuenta lo muestran una vez y el pago cuadra con la caja", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(300_000);
  await conTurno(() => recorrido(browser, baseURL!, testInfo));
});

async function recorrido(browser: Browser, base: string, testInfo: TestInfo) {
  const marca = `${testInfo.project.name === "móvil" ? "M" : "E"}${Date.now().toString(36)}`;
  const api = await clienteCon(administracion);
  const hoy = hoyEnQuito();
  const anterior = mes(hoy, -1);
  const siguiente = mes(hoy, 1);

  // Plan mensual de USD 50 con emisión automática desde el mes siguiente.
  const planNombre = `Mensual Cobros ${marca}`;
  const plan = await api.rpc("admin_guardar_plan", { p_id: null, p_nombre: planNombre, p_tipo: "mensualidad", p_periodicidad: "mensual" });
  expect(plan.error).toBeNull();
  expect((await api.rpc("admin_crear_tarifa", { p_plan: plan.data, p_importe_centavos: 5000, p_desde: hoy })).error).toBeNull();
  expect(
    (
      await api.rpc("admin_guardar_configuracion_emision", {
        p_plan: plan.data,
        p_vigente_desde: hoy,
        p_activa: true,
        p_inicio: siguiente.desde,
        p_dias_anticipacion: 31,
        p_dias_vencimiento: 4,
        p_parciales: "revision",
      })
    ).error,
  ).toBeNull();

  // Familia Uno (con usuario) tiene a Mateo y a Sofía; Familia Dos comparte a Sofía.
  const correo = `cobros-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const uno = { id: randomUUID(), nombre: `Familia Cobros Uno ${marca}` };
  const dos = { id: randomUUID(), nombre: `Familia Cobros Dos ${marca}` };
  for (const f of [uno, dos]) expect((await api.rpc("admin_crear_familia", { p_id: f.id, p_nombre: f.nombre })).error).toBeNull();
  expect((await servicio.from("familia_miembros").insert({ familia_id: uno.id, user_id: usuario.data.user!.id })).error).toBeNull();
  const categoria = await api.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const alta = async (nombre: string, desde: string) => {
    const a = await api.rpc("admin_crear_alumno", {
      p_nombres: `${nombre} ${marca}`,
      p_apellidos: "Cobros",
      p_categoria: categoria.data!.id,
      p_familia: uno.id,
      p_grupo: "e0000000-0000-4000-8000-000000000002",
    });
    expect(a.error).toBeNull();
    const asignacion = await api.rpc("admin_asignar_plan", { p_alumno: a.data, p_plan: plan.data, p_desde: desde });
    expect(asignacion.error).toBeNull();
    return { id: a.data as string, asignacion: asignacion.data as string, nombre: `${nombre} ${marca} Cobros` };
  };
  const mateo = await alta("Mateo", anterior.desde);
  const sofia = await alta("Sofía", siguiente.desde);
  expect((await api.rpc("admin_vincular_familia", { p_alumno: sofia.id, p_familia: dos.id })).error).toBeNull();
  // El mes anterior de Mateo se emitió a mano y ya venció.
  expect(
    (
      await api.rpc("admin_emitir_cargo", {
        p_asignacion: mateo.asignacion,
        p_desde: anterior.desde,
        p_hasta: anterior.hasta,
        p_vence: anterior.desde,
        p_importe_centavos: 5000,
        p_motivo: "Mes anterior a la tarifa",
        p_clave: randomUUID(),
      })
    ).error,
  ).toBeNull();

  // 1. El programador real emite el mes siguiente; repetirlo no duplica.
  // Se activa solo para la prueba y se deja como estaba al terminar.
  const estado = await api.from("programador_emision").select("pausado, lote_maximo").single();
  expect(estado.error).toBeNull();
  if (estado.data!.pausado) expect((await api.rpc("admin_pausar_programador", { p_pausado: false, p_lote_maximo: estado.data!.lote_maximo })).error).toBeNull();
  try {
    await conProgramador(base, api, testInfo, { marca, plan: plan.data as string, uno, dos, mateo, sofia, correo, anterior, siguiente, browser });
  } finally {
    if (estado.data!.pausado) expect((await api.rpc("admin_pausar_programador", { p_pausado: true, p_lote_maximo: estado.data!.lote_maximo })).error).toBeNull();
  }
}

type Datos = {
  marca: string;
  plan: string;
  uno: { id: string; nombre: string };
  dos: { id: string; nombre: string };
  mateo: { id: string; nombre: string };
  sofia: { id: string; nombre: string };
  correo: string;
  anterior: { desde: string; hasta: string };
  siguiente: { desde: string; hasta: string };
  browser: Browser;
};

async function conProgramador(base: string, api: Awaited<ReturnType<typeof clienteCon>>, testInfo: TestInfo, d: Datos) {
  const { marca, uno, dos, mateo, sofia, correo, anterior, siguiente, browser } = d;
  const primera = await programador(base);
  expect(primera.pausado).toBe(false);
  expect(primera.pendientes).toBe(0);
  const repetida = await programador(base);
  expect(repetida.procesados).toBe(0);
  const emitidos = await api.from("cargos").select("alumno_id, periodo_desde, importe_centavos").eq("plan_id", d.plan).is("anulado_en", null).order("periodo_desde");
  expect(emitidos.data).toHaveLength(3);
  expect(emitidos.data!.filter((c) => c.periodo_desde === siguiente.desde).map((c) => c.alumno_id).sort()).toEqual([mateo.id, sofia.id].sort());
  testInfo.annotations.push({ type: "programador", description: `primera: procesados ${primera.procesados}; repetida: procesados ${repetida.procesados}; cargos del plan: 3` });

  // 2. Cobros: tres cargos, Sofía una sola vez y con sus dos familias.
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/, testInfo);
  await admin.page.goto("/admin/pagos");
  await admin.page.getByRole("navigation", { name: "Estado de los pagos" }).getByRole("link", { name: "Cobros" }).click();
  await expect(admin.page).toHaveURL(/\/admin\/pagos\/cobros$/);
  const buscador = admin.page.getByRole("search", { name: "Buscar por familia, alumno o pedido" });
  await buscador.getByLabel("Buscar por familia, alumno o pedido").fill(marca);
  await buscador.getByRole("button", { name: "Buscar" }).click();
  await expect(admin.page).toHaveURL(new RegExp(`/admin/pagos/cobros\\?q=${marca}$`));
  const totales = admin.page.getByLabel("Totales de la búsqueda");
  await expect(totales).toContainText("Cargos3");
  await expect(totales).toContainText("Pendiente$150.00");
  await expect(totales).toContainText("Vencido$50.00");
  const tabla = admin.page.getByRole("table", { name: "Cargos por cobrar" });
  await expect(tabla.getByRole("row").filter({ hasText: sofia.nombre })).toHaveCount(1);
  const filaSofia = tabla.getByRole("row").filter({ hasText: sofia.nombre });
  await expect(filaSofia).toContainText(`Familias: ${dos.nombre}, ${uno.nombre}`);
  await expect(tabla.getByRole("row").filter({ hasText: describirPeriodo(anterior.desde, anterior.hasta) })).toContainText("días vencido");
  await capturas(admin.page, testInfo, "01-cobros");

  // Filtros combinados y estado vacío; la búsqueda se conserva al filtrar.
  await buscador.getByLabel("Vencidos").check();
  await buscador.getByRole("button", { name: "Buscar" }).click();
  await expect(admin.page).toHaveURL(new RegExp(`q=${marca}&vencidos=si$`));
  await expect(totales).toContainText("Cargos1");
  await buscador.getByLabel("Origen").selectOption("tienda");
  await buscador.getByRole("button", { name: "Buscar" }).click();
  await expect(admin.page.getByText("Ningún cargo pendiente coincide con la búsqueda.")).toBeVisible();
  await capturas(admin.page, testInfo, "02-cobros-vacio");
  // Parámetros inválidos llevan a la forma canónica; una página inexistente, a la última.
  await admin.page.goto(`/admin/pagos/cobros?q=${marca}&origen=nada&pagina=99&x=1`);
  await expect(admin.page).toHaveURL(new RegExp(`/admin/pagos/cobros\\?q=${marca}$`));
  await expect(totales).toContainText("Cargos3");

  // 3. Con teclado: de la fila a la cuenta de Uno y de vuelta al mismo filtro.
  const enlaceUno = filaSofia.getByRole("link", { name: `Abrir la cuenta de ${uno.nombre}` });
  await enlaceUno.focus();
  await admin.page.keyboard.press("Enter");
  await expect(admin.page.getByRole("heading", { name: `Cuenta de ${uno.nombre}`, level: 1 })).toBeVisible();
  const resumen = admin.page.getByLabel("Resumen de la cuenta");
  await expect(resumen).toContainText("Por cobrar$150.00");
  await expect(resumen).toContainText("En revisión$0.00");
  await expect(resumen).toContainText("Saldo a favor$0.00");
  await expect(admin.page.getByText(`${sofia.nombre} (compartido con otra familia)`)).toBeVisible();
  await capturas(admin.page, testInfo, "03-cuenta");
  // Cambiar de lista conserva el regreso.
  await admin.page.getByRole("navigation", { name: "Listas de la cuenta" }).getByRole("link", { name: "Pedidos" }).click();
  await expect(admin.page.getByText("Esta familia no tiene pedidos.")).toBeVisible();
  await admin.page.getByRole("link", { name: "Volver a cobros" }).click();
  await expect(admin.page).toHaveURL(new RegExp(`/admin/pagos/cobros\\?q=${marca}#cargo-`));
  await expect(admin.page.locator(":focus")).toHaveAccessibleName(new RegExp(`Abrir la cuenta de ${uno.nombre}|${sofia.nombre}|${mateo.nombre}`));

  // 4. Revocar a Sofía de Dos: sale de esa cuenta; Cobros la sigue contando una vez.
  expect((await api.rpc("admin_desvincular_familia", { p_alumno: sofia.id, p_familia: dos.id })).error).toBeNull();
  await admin.page.goto(`/admin/familias/${dos.id}/cuenta`);
  await expect(admin.page.getByText("Esta familia no tiene cargos pendientes.")).toBeVisible();
  await expect(admin.page.getByText("Sin alumnos vinculados.")).toBeVisible();
  await admin.page.goto(`/admin/pagos/cobros?q=${encodeURIComponent(marca)}`);
  await expect(totales).toContainText("Cargos3");
  await expect(tabla.getByRole("row").filter({ hasText: sofia.nombre })).toContainText(`Familia: ${uno.nombre}`);

  // 5. Portal: la familia ve su saldo pendiente y envía un comprobante por USD 100
  // (el mes vencido de Mateo y el de Sofía).
  const familia = await ingresar(browser, correo, "/acceso", /\/familia\/inicio$/, testInfo);
  await familia.page.goto("/familia/pagos");
  const resumenFamilia = familia.page.getByLabel("Resumen de pagos");
  await expect(resumenFamilia).toContainText("Saldo pendiente$150.00");
  await expect(resumenFamilia).not.toContainText("En revisión");
  await familia.page.goto("/familia/pagos/enviar");
  const envio = familia.page.getByRole("form", { name: "Enviar comprobante" });
  await envio.getByLabel("Importe transferido (USD)").fill("100");
  await envio.getByLabel("Número de transacción").fill(`COBROS-${marca}`);
  await familia.page.locator("#envio-archivo").setInputFiles({ name: "transferencia.pdf", mimeType: "application/pdf", buffer: await pdf() });
  await envio.getByLabel("Elijo qué pago").check();
  for (const [alumno, periodo] of [
    [mateo.nombre, describirPeriodo(anterior.desde, anterior.hasta)],
    [sofia.nombre, describirPeriodo(siguiente.desde, siguiente.hasta)],
  ]) {
    const item = envio.locator(".reparto-grupo").filter({ hasText: alumno.split(" Cobros")[0] }).getByRole("listitem").filter({ hasText: periodo });
    await item.getByRole("checkbox").check();
    await expect(item.getByLabel("Pagar", { exact: true })).toHaveValue("50.00");
  }
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await esperarEnvio(familia.page);
  await familia.page.goto("/familia/pagos");
  await expect(resumenFamilia).toContainText("En revisión$100.00");
  await expect(resumenFamilia).toContainText("Saldo pendiente$150.00");
  await capturas(familia.page, testInfo, "04-portal-en-revision");

  // La cuenta separa lo declarado de la deuda.
  await admin.page.goto(`/admin/familias/${uno.id}/cuenta`);
  await expect(resumen).toContainText("Por cobrar$150.00");
  await expect(resumen).toContainText("En revisión$100.00");
  await admin.page.getByRole("navigation", { name: "Listas de la cuenta" }).getByRole("link", { name: /En revisión/ }).click();
  const comprobantes = admin.page.getByRole("list", { name: "Comprobantes por revisar" });
  await expect(comprobantes.getByRole("listitem")).toHaveCount(1);
  await capturas(admin.page, testInfo, "05-cuenta-revision");

  // 6. La revisión única aplica el pago y vuelve a la cuenta.
  await comprobantes.getByRole("link").first().click();
  await expect(admin.page.locator(".back-link").getByRole("link", { name: "Volver a la cuenta" }).or(admin.page.getByRole("link", { name: "Volver a la cuenta" }).first())).toBeVisible();
  await validarComprobante(admin.page);
  await esperarValidacion(admin.page);
  const pago = await api.from("pagos").select("id, estado, importe_centavos").eq("familia_id", uno.id).single();
  expect(pago.data).toMatchObject({ estado: "validado", importe_centavos: 10000 });
  const movimientos = await api.from("movimientos_financieros").select("importe_centavos").eq("pago_id", pago.data!.id);
  expect(movimientos.data).toEqual([{ importe_centavos: 10000 }]);
  // El resultado conserva el regreso: el botón de la tarjeta lleva a la misma lista.
  await admin.page.getByRole("status").getByRole("link", { name: "Volver a la cuenta" }).click();
  await expect(admin.page).toHaveURL(new RegExp(`/admin/familias/${uno.id}/cuenta\\?ver=revision#pago-`));
  await expect(admin.page.getByText("Ningún comprobante espera revisión.")).toBeVisible();

  // Conciliación: cuenta, Cobros, portal, saldos de la base y caja.
  await admin.page.goto(`/admin/familias/${uno.id}/cuenta`);
  await expect(resumen).toContainText("Por cobrar$50.00");
  await expect(resumen).toContainText("En revisión$0.00");
  await expect(resumen).toContainText("Saldo a favor$0.00");
  await admin.page.getByRole("navigation", { name: "Listas de la cuenta" }).getByRole("link", { name: "Pagos y recibos" }).click();
  await expect(admin.page.getByRole("list", { name: "Pagos validados" })).toContainText("aplicado $100.00 · a favor $0.00");
  await capturas(admin.page, testInfo, "06-cuenta-pagos");
  await admin.page.goto(`/admin/pagos/cobros?q=${encodeURIComponent(marca)}`);
  await expect(totales).toContainText("Cargos1");
  await expect(totales).toContainText("Pendiente$50.00");
  await expect(totales).toContainText("Vencido$0.00");
  const saldos = await api.rpc("saldos_familias");
  expect((saldos.data as { familia_id: string; pendiente_alumnos: number; a_favor: number }[]).find((s) => s.familia_id === uno.id)).toMatchObject({ pendiente_alumnos: 5000, a_favor: 0 });
  await familia.page.goto("/familia/pagos");
  await expect(resumenFamilia).toContainText("Saldo pendiente$50.00");
  await expect(resumenFamilia).not.toContainText("En revisión");
  await capturas(familia.page, testInfo, "07-portal-pagado");

  // Repetir el programador tras el pago tampoco emite nada.
  expect((await programador(base)).procesados).toBe(0);
  await familia.cerrar();
  await admin.cerrar();
}
