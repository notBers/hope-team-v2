import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { diaEnQuito, lunesDe } from "../../src/modules/actividad/calendario/fechas";
import { buscarEnListado } from "./datos-listados";
import { irA } from "./navegar";

// T012: recorrido del piloto con los tres perfiles, en escritorio y móvil, con
// datos ficticios del Supabase local. Encadena lo que las pruebas de T007 a T011
// comprueban por separado sobre una sola familia nueva: alta e invitación,
// documento, cargo, comprobante, validación, recibo, registro en el banco,
// agenda, asistencia del responsable, aviso con la cola simulada, reporte y
// Excel. Después comprueba con otras cuentas que nadie ve lo ajeno. Las
// capturas alimentan el manual de uso (docs/manual).
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const administracionId = "d0000000-0000-4000-8000-000000000001";
const ruizId = "e3000000-0000-4000-8000-000000000001";
const canchaId = "e2000000-0000-4000-8000-000000000001";
const grupo = "Sub 10 femenino A";
const banco = "Banco del club";

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  // Solo contra el Supabase local: el recorrido crea familias, cuentas y pagos.
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return { url, publicable: process.env.SUPABASE_PUBLISHABLE_KEY!, secreta: process.env.SUPABASE_SECRET_KEY! };
}

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

async function clienteCon(email: string, clave = password) {
  const { url, publicable } = entorno();
  const cliente = createClient(url, publicable, opciones);
  const { error } = await cliente.auth.signInWithPassword({ email, password: clave });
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

async function pdf(titulo: string) {
  const documento = await PDFDocument.create();
  documento.setTitle(titulo);
  documento.addPage();
  return Buffer.from(await documento.save());
}

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
}

// Mes siguiente completo: las tarifas iniciales rigen desde el día en que se
// creó la base, así que el mes en curso puede no estar cubierto entero.
function mesSiguiente(hoy: string) {
  const [anio, mes] = hoy.split("-").map(Number);
  const primero = new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10);
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).toISOString().slice(0, 10);
  return { desde: primero, hasta: ultimo, vence: `${primero.slice(0, 8)}05` };
}

function mesVisible(dia: string) {
  return new Intl.DateTimeFormat("es-EC", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${dia}T00:00:00Z`));
}

// La cola de envíos es una sola para toda la base. Este recorrido la procesa
// y su familia entra en la vista previa de recordatorios: comparte el turno de
// avisos.spec.ts y caja-bancos.spec.ts.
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

function valor(celda: ExcelJS.CellValue) {
  return typeof celda === "object" && celda !== null && "result" in celda ? celda.result : celda;
}

function filas(hoja: ExcelJS.Worksheet) {
  const resultado: unknown[][] = [];
  hoja.eachRow((fila) => resultado.push((fila.values as ExcelJS.CellValue[]).slice(1).map(valor)));
  return resultado;
}

test("piloto: administración, familia y responsable de punta a punta, con permisos cruzados", async ({ browser, page }, testInfo) => {
  test.setTimeout(480_000);
  await conTurno(() => recorrido(browser, page, testInfo));
});

async function recorrido(browser: Browser, page: Page, testInfo: TestInfo) {
  const sufijo = `${testInfo.project.name === "móvil" ? "M" : "E"}${Date.now().toString(36)}`;
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const nombreFamilia = `Familia Paredes ${sufijo}`;
  const nombres = `Lucía ${sufijo}`;
  const alumno = `${nombres} Paredes`;
  const correo = `paredes.${sufijo.toLowerCase()}@ejemplo.test`;
  const claveFamilia = "clave-paredes-2026";
  const referencia = `TRX ${sufijo}`;
  const hoy = hoyEnQuito();
  const periodo = mesSiguiente(hoy);
  const concepto = `Mensualidad Sub 10 a Sub 12 · ${mesVisible(periodo.desde)}`;
  const tituloAviso = `Bienvenida ${sufijo}`;

  // 1. Administración: alta de la familia y de la alumna, e invitación.
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  const a = admin.page;
  await irA(a, "Administración", "Familias");
  await a.getByRole("link", { name: "Nueva familia" }).click();
  await a.getByLabel("Nombre de la familia").fill(nombreFamilia);
  await a.getByRole("button", { name: "Crear familia" }).click();
  await expect(a.getByRole("heading", { name: nombreFamilia })).toBeVisible();
  const familiaId = new URL(a.url()).pathname.split("/").pop()!;
  await irA(a, "Administración", "Alumnos");
  await a.getByRole("link", { name: "Nuevo alumno" }).click();
  await expect(a.getByRole("heading", { name: "Nuevo alumno" })).toBeVisible();
  await a.getByLabel("Nombres").fill(nombres);
  await a.getByLabel("Apellidos").fill("Paredes");
  await a.getByLabel("Categoría").selectOption({ label: "Sub 10 femenino" });
  await a.getByLabel("Familia").selectOption({ label: nombreFamilia });
  await a.getByLabel("Grupo en Puembo").selectOption({ label: grupo });
  await a.getByRole("button", { name: "Crear alumno" }).click();
  await expect(a).toHaveURL(/\/admin\/alumnos\/[0-9a-f-]{36}(\?creado=1)?$/);
  const alumnoId = new URL(a.url()).pathname.split("/").pop()!;
  await expect(a.getByRole("heading", { name: alumno })).toBeVisible();
  await captura(a, testInfo, "01-admin-alumno.png");

  await irA(a, "Administración", "Familias");
  await buscarEnListado(a, nombreFamilia);
  await a.getByRole("link", { name: nombreFamilia }).click();
  const invitar = a.getByRole("form", { name: "Invitar representante" });
  await invitar.getByLabel("Correo del representante").fill(correo);
  await invitar.getByRole("button", { name: "Crear invitación" }).click();
  const enlace = await a.getByLabel("Enlace de invitación").inputValue();
  expect(enlace).toMatch(/\/invitacion\/[A-Za-z0-9_-]{43}$/);
  await captura(a, testInfo, "02-admin-invitacion.png");

  // 2. Familia: crea su cuenta con el enlace y sube un documento.
  const contextoFamilia = await browser.newContext();
  const f = await contextoFamilia.newPage();
  await f.goto(new URL(enlace).pathname);
  await f.getByLabel("Contraseña nueva").fill(claveFamilia);
  await f.getByLabel("Repite la contraseña").fill(claveFamilia);
  await f.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(f).toHaveURL(/\/familia\/inicio$/);
  await expect(f.getByRole("list", { name: "Alumnos" }).getByRole("heading")).toHaveText([alumno]);
  await captura(f, testInfo, "03-familia-inicio.png");
  // El enlace no sirve dos veces.
  const reuso = await browser.newContext();
  const r = await reuso.newPage();
  await r.goto(new URL(enlace).pathname);
  await expect(r.getByLabel("Contraseña nueva")).toHaveCount(0);
  await reuso.close();

  await f.getByRole("list", { name: "Alumnos" }).getByRole("listitem").filter({ hasText: alumno }).getByRole("link", { name: "Documentos" }).click();
  const subir = f.getByRole("form", { name: `Certificado médico de ${nombres}` });
  await subir.getByLabel("Archivo").setInputFiles({ name: "certificado.pdf", mimeType: "application/pdf", buffer: await pdf("Certificado ficticio") });
  await subir.getByRole("button", { name: "Subir documento" }).click();
  const certificado = f.getByRole("listitem").filter({ has: f.getByRole("heading", { name: "Certificado médico" }) });
  await expect(certificado.getByText("En revisión", { exact: true })).toBeVisible();
  const archivo = (await certificado.getByRole("link", { name: "certificado.pdf" }).getAttribute("href"))!;
  await captura(f, testInfo, "04-familia-documento.png");

  // 3. Administración: aprueba el documento, asigna el plan y emite el cargo.
  await irA(a, "Administración", "Documentos");
  await buscarEnListado(a, alumno);
  await captura(a, testInfo, "05-admin-documentos.png");
  await a.getByRole("form", { name: `Aprobar Certificado médico de ${alumno}` }).getByRole("button", { name: "Aprobar" }).click();
  await expect(a.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: alumno })).toHaveCount(0);
  await a.goto(`/admin/alumnos/${alumnoId}`);
  const asignar = a.getByRole("region", { name: "Plan y beneficios" }).getByRole("form", { name: "Asignar plan" });
  await asignar.getByLabel("Plan").selectOption({ label: "Mensualidad Sub 10 a Sub 12" });
  await asignar.getByRole("button", { name: "Asignar plan" }).click();
  await expect(asignar.getByRole("status")).toHaveText("Plan asignado.");
  const cargos = a.getByRole("region", { name: "Cargos", exact: true });
  const emitir = cargos.getByRole("form", { name: "Emitir cargo" });
  await emitir.getByLabel("Período desde").fill(periodo.desde);
  await emitir.getByLabel("Período hasta").fill(periodo.hasta);
  await emitir.getByLabel("Vence el").fill(periodo.vence);
  await emitir.getByRole("button", { name: "Emitir cargo" }).click();
  await expect(emitir.getByRole("status")).toHaveText("Cargo emitido. La familia no tiene saldo a favor; el cargo queda pendiente.");
  await expect(cargos.getByRole("row").filter({ hasText: concepto })).toContainText("$60.00");
  await captura(a, testInfo, "06-admin-plan-y-cargo.png");

  // 4. Familia: ve el documento aprobado y el cargo, y envía un comprobante de USD 60.
  await f.reload();
  await expect(certificado.getByText("Aprobado", { exact: true })).toBeVisible();
  await irA(f, "Familia", "Pagos");
  const ficha = f.getByRole("region", { name: alumno });
  await expect(ficha.getByRole("table", { name: `Cargos por pagar de ${alumno}` })).toContainText(concepto);
  await f.getByRole("link", { name: "Pagar este cargo" }).click();
  const enviar = f.getByRole("form", { name: "Enviar comprobante" });
  await expect(enviar.getByLabel("Elijo qué pago")).toBeChecked();
  await enviar.getByLabel("Importe transferido (USD)").fill("60");
  await enviar.getByLabel("Número de transacción").fill(referencia);
  await f.locator("#envio-archivo").setInputFiles({ name: "transferencia.pdf", mimeType: "application/pdf", buffer: await pdf(referencia) });
  await expect(enviar.getByRole("status").filter({ hasText: "Repartiste" })).toHaveText("Repartiste los USD 60.00.");
  await enviar.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(f.getByRole("status").filter({ hasText: "Listo" })).toContainText("Comprobante enviado.");
  await f.getByRole("link", { name: "Volver a Pagos" }).click();
  const enviados = f.getByRole("list", { name: /^(Comprobantes en revisión|Pagos validados y anulados)$/ }).getByRole("listitem").filter({ hasText: referencia });
  await expect(enviados).toContainText("En revisión");
  await expect(f.getByText(/no vuelvas a pagar esos cargos/)).toBeVisible();
  await expect(f.locator(".balance-summary dd").first()).toHaveText("$60.00");
  await captura(f, testInfo, "07-familia-comprobante.png");

  // 5. Administración: valida, aplica al cargo y registra el ingreso en el banco.
  await irA(a, "Administración", "Pagos");
  await a.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: referencia })
    .getByRole("link", { name: `${nombreFamilia} · $60.00` }).click();
  await expect(a).toHaveURL(/\/admin\/pagos\/[0-9a-f-]{36}\?volver=/);
  const pagoId = new URL(a.url()).pathname.split("/").pop()!;
  // Una sola confirmación: recibo, aplicación al cargo e ingreso en el banco.
  const revision = a.getByRole("form", { name: "Revisar comprobante" });
  await expect(revision.getByRole("status").filter({ hasText: "Coincide" })).toBeVisible();
  await revision.getByLabel("Cuenta donde entró").selectOption({ label: banco });
  await revision.getByRole("button", { name: "Validar y aplicar USD 60.00" }).click();
  await expect(a.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toBeVisible();
  await expect(a.getByRole("list", { name: "Aplicaciones del pago" }).getByRole("listitem")).toHaveCount(1);
  await expect(a.locator('a[href="#pago-aplicar"]')).toHaveCount(0);
  await expect(a.locator('a[href="#pago-caja"]')).toHaveCount(0);
  await expect(a.getByRole("region", { name: "Caja o banco" })).toContainText(`Registrado en ${banco}`);
  await captura(a, testInfo, "08-admin-pago-validado.png");

  // 6. Familia: cargo pagado y recibo interno.
  await f.reload();
  await expect(f.getByRole("table", { name: "Cargos pagados y anulados" }).getByRole("row").filter({ hasText: concepto })).toContainText("Pagado");
  await expect(enviados).toContainText("Validado");
  await expect(f.locator(".balance-summary dd")).toHaveText(["$0.00", "$0.00"]);
  await expect(f.getByText(/no vuelvas a pagar esos cargos/)).toHaveCount(0);
  await captura(f, testInfo, "09-familia-pagado.png");
  const [recibo] = await Promise.all([f.context().waitForEvent("page"), enviados.getByRole("link", { name: /^Recibo R-\d{6}$/ }).click()]);
  await recibo.waitForLoadState();
  await expect(recibo.getByRole("list", { name: "Aplicación del pago" })).toContainText(`${alumno} · ${concepto}`);
  await expect(recibo.locator("body")).toContainText("$60.00");
  await captura(recibo, testInfo, "10-recibo.png");
  await recibo.close();

  // 7. Agenda: la administración programa un entrenamiento para la semana que
  // viene. Para tomar asistencia hace falta una sesión que ya empezó: se crea
  // con la clave local, como si la hora hubiera llegado. Empieza después del
  // alta de la alumna, porque la lista es el grupo al momento de empezar.
  const proxima = new Date(Date.now() + 7 * 86_400_000);
  const fechaProxima = diaEnQuito(proxima.toISOString());
  await irA(a, "Administración", "Calendario");
  await a.getByRole("link", { name: "Programar actividad" }).click();
  const programar = a.getByRole("form", { name: "Programar actividad" });
  await programar.getByLabel("Grupo").selectOption({ label: grupo });
  await programar.getByLabel("Fecha", { exact: true }).fill(fechaProxima);
  await programar.getByLabel("Hora de inicio").fill("16:00");
  await programar.getByLabel("Duración en minutos").fill("90");
  await programar.getByLabel("Cancha").selectOption({ label: "Cancha 1" });
  await programar.getByLabel("Responsable").selectOption({ label: "Diego Ruiz" });
  await programar.getByLabel("Título o rival").fill(`Técnica ${sufijo}`);
  await programar.getByRole("button", { name: "Programar" }).click();
  await expect(a.getByRole("status")).toHaveText("Se programó 1 sesión.");
  await captura(a, testInfo, "11-admin-calendario.png");

  const grupoId = (await servicio.from("grupos").select("id").eq("nombre", grupo).single()).data!.id;
  const inicio = new Date(Date.now() - 1_000);
  const sesion = await servicio
    .from("sesiones")
    .insert({
      tipo: "entrenamiento",
      grupo_id: grupoId,
      titulo: `Pase ${sufijo}`,
      inicio: inicio.toISOString(),
      fin: new Date(inicio.getTime() + 90 * 60_000).toISOString(),
      cancha_id: canchaId,
      entrenador_id: ruizId,
      creado_por: administracionId,
    })
    .select("id")
    .single();
  expect(sesion.error).toBeNull();
  const sesionId = sesion.data!.id as string;
  const semana = lunesDe(diaEnQuito(inicio.toISOString()));
  const tituloSesion = `Entrenamiento · Pase ${sufijo}`;

  // 8. Responsable: abre la sesión desde su agenda y toma asistencia.
  const entrenador = await ingresar(browser, "entrenador.ruiz@ejemplo.test", "/entrenador/acceso", /\/entrenador\/calendario$/);
  const e = entrenador.page;
  await e.goto(`/entrenador/calendario?semana=${semana}`);
  await captura(e, testInfo, "12-responsable-agenda.png");
  await e.getByRole("link", { name: tituloSesion }).click();
  await expect(e).toHaveURL(`/entrenador/sesiones/${sesionId}`);
  const plan = e.getByRole("form", { name: "Plan de la sesión" });
  await plan.getByLabel("Objetivos y ejercicios").fill("Pase corto en triángulos\nConducción y remate");
  await plan.getByRole("button", { name: "Guardar plan" }).click();
  await expect(plan.getByRole("status")).toHaveText("Plan guardado.");
  const asistencia = e.getByRole("form", { name: "Asistencia" });
  await asistencia.getByRole("group", { name: new RegExp(`^${alumno}`) }).getByLabel("Presente").check();
  await asistencia.getByRole("button", { name: "Guardar asistencia" }).click();
  await expect(asistencia.getByRole("status")).toHaveText("Se guardó 1 marca.");
  await captura(e, testInfo, "13-responsable-asistencia.png");
  // Un responsable no entra a la administración.
  expect((await e.goto("/admin/alumnos"))?.status()).toBe(404);
  await entrenador.cerrar();

  // Otra responsable no abre la sesión de Ruiz.
  const vega = await ingresar(browser, "entrenadora.vega@ejemplo.test", "/entrenador/acceso", /\/entrenador\/calendario$/);
  await vega.page.goto(`/entrenador/sesiones/${sesionId}`);
  await expect(vega.page.getByRole("heading", { name: "Sesión no encontrada" })).toBeVisible();
  await expect(vega.page.getByText(alumno)).toHaveCount(0);
  await vega.cerrar();

  // 9. Familia: ve la sesión en su calendario y la marca de asistencia.
  await f.goto(`/familia/calendario?semana=${semana}`);
  await expect(f.locator(".agenda-item").filter({ hasText: tituloSesion })).toContainText(`Para: ${alumno}`);
  await captura(f, testInfo, "14-familia-calendario.png");
  await irA(f, "Familia", "Asistencia");
  await expect(f.getByRole("list", { name: `Asistencia de ${alumno}` }).getByRole("listitem").filter({ hasText: tituloSesion })).toContainText("Presente");
  await captura(f, testInfo, "15-familia-asistencia.png");

  // 10. Aviso para la familia: vista previa, publicación y cola simulada.
  await irA(a, "Administración", "Avisos");
  await a.getByRole("link", { name: "Nuevo aviso" }).click();
  const alta = a.getByRole("form", { name: "Nuevo aviso" });
  await alta.getByLabel("Para").selectOption({ label: nombreFamilia });
  await alta.getByLabel("Título").fill(tituloAviso);
  await alta.getByLabel("Texto").fill("Bienvenidos a la academia.\n\nLos entrenamientos empiezan a las 16:00.");
  await alta.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(a).toHaveURL(/\/admin\/avisos\/[0-9a-f-]{36}$/);
  const avisoId = a.url().split("/").pop()!;
  await expect(a.getByRole("table", { name: "Familias destinatarias" })).toContainText(nombreFamilia);
  await captura(a, testInfo, "16-admin-aviso-vista-previa.png");
  const publicar = a.getByRole("form", { name: "Publicar aviso" });
  await publicar.getByLabel("Revisé el texto y los destinatarios").check();
  await publicar.getByRole("button", { name: "Publicar para 1 familia" }).click();
  await expect(a.getByRole("heading", { name: "Destinatarios guardados" })).toBeVisible();
  await a.getByRole("link", { name: "Ver la cola de envíos" }).click();
  const procesar = a.getByRole("form", { name: "Procesar cola" });
  const envio = a.getByRole("listitem").filter({ hasText: `${nombreFamilia} · ${tituloAviso}` });
  // Si otra ejecución dejó la cola en pausa, se reanuda antes de procesar.
  if (await a.getByRole("form", { name: "Reanudar cola" }).count()) {
    await a.getByRole("form", { name: "Reanudar cola" }).getByRole("button", { name: "Reanudar cola" }).click();
  }
  await procesar.getByRole("button", { name: "Procesar ahora" }).click();
  await expect(procesar.getByRole("status")).toBeVisible();
  await expect(envio.getByText("Enviado", { exact: true })).toBeVisible();
  await captura(a, testInfo, "17-admin-cola-envios.png");

  await irA(f, "Familia", "Avisos");
  await f.getByRole("link", { name: tituloAviso }).click();
  await expect(f.getByText("Los entrenamientos empiezan a las 16:00.")).toBeVisible();
  await captura(f, testInfo, "18-familia-aviso.png");

  // 11. Reporte al corte de hoy y Excel: el pago aparece una vez en el banco.
  await irA(a, "Administración", "Reportes");
  await expect(a.getByRole("region", { name: "Cotejo de pagos validados" }).getByRole("status")).toHaveText(/^Cuadra/);
  await captura(a, testInfo, "19-admin-reporte.png");
  const [descarga] = await Promise.all([a.waitForEvent("download"), a.getByRole("link", { name: "Descargar Excel" }).click()]);
  expect(descarga.suggestedFilename()).toBe(`leones-fc-reporte-${hoy}.xlsx`);
  const ruta = testInfo.outputPath(`reporte-${hoy}.xlsx`);
  await descarga.saveAs(ruta);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(ruta);
  const movimientos = filas(libro.getWorksheet("Movimientos")!).filter((fila) => fila[6] === nombreFamilia);
  expect(movimientos.map((fila) => [fila[1], fila[7], fila[9]])).toEqual([[banco, "Vigente", 60]]);
  expect(filas(libro.getWorksheet("Pagos sin registrar")!).some((fila) => fila.includes(nombreFamilia))).toBe(false);
  // El cargo es del mes siguiente: no entra en un corte de hoy. El reporte
  // filtra por fecha de negocio; no es un cierre de período.
  expect(filas(libro.getWorksheet("Cargos")!).some((fila) => fila[0] === alumno)).toBe(false);

  // 12. Permisos con otras cuentas: otra familia, la familia nueva fuera de
  // su perfil y una sesión sin autenticar.
  const otra = await ingresar(browser, "familia.benitez@ejemplo.test", "/acceso", /\/familia\/inicio$/);
  const o = otra.page;
  expect((await o.request.get(archivo)).status()).toBe(404);
  expect((await o.request.get(`/comprobantes/${pagoId}`)).status()).toBe(404);
  expect((await o.goto(`/recibos/${pagoId}`))?.status()).toBe(404);
  expect((await o.goto(`/familia/alumnos/${alumnoId}`))?.status()).toBe(404);
  expect((await o.goto(`/familia/avisos/${avisoId}`))?.status()).toBe(404);
  await o.goto(`/familia/calendario?semana=${semana}`);
  await expect(o.getByText(tituloSesion)).toHaveCount(0);
  await o.goto("/familia/asistencia");
  await expect(o.getByText(alumno)).toHaveCount(0);
  await otra.cerrar();
  for (const ruta of ["/admin/alumnos", "/admin/pagos", "/admin/reportes", `/entrenador/sesiones/${sesionId}`]) {
    expect((await f.goto(ruta))?.status()).toBe(404);
  }
  expect((await f.request.get(`/admin/reportes/excel?corte=${hoy}`)).status()).toBe(404);
  await page.goto(`/familia/alumnos/${alumnoId}`);
  await expect(page).toHaveURL(/\/acceso\?siguiente=/);
  expect((await page.goto(`/recibos/${pagoId}`))?.status()).toBe(404);

  const apiBenitez = await clienteCon("familia.benitez@ejemplo.test");
  for (const [tabla, columna, id] of [
    ["alumnos", "id", alumnoId],
    ["familias", "id", familiaId],
    ["documentos", "alumno_id", alumnoId],
    ["cargos", "alumno_id", alumnoId],
    ["pagos", "id", pagoId],
    ["avisos", "id", avisoId],
    ["asistencias", "alumno_id", alumnoId],
  ] as const) {
    const consulta = await apiBenitez.from(tabla).select("id").eq(columna, id);
    expect(consulta.error, tabla).toBeNull();
    expect(consulta.data, tabla).toEqual([]);
  }
  const apiParedes = await clienteCon(correo, claveFamilia);
  expect((await apiParedes.from("alumnos").select("id")).data?.map((x) => x.id)).toEqual([alumnoId]);
  expect((await apiParedes.from("movimientos_financieros").select("id")).data).toEqual([]);
  expect((await apiParedes.rpc("admin_reporte_financiero", { p_corte: hoy })).error?.code).toBe("42501");

  await contextoFamilia.close();
  await admin.cerrar();
}
