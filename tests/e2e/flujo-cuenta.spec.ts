import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { buscarEnListado } from "./datos-listados";
import { irA } from "./navegar";
import { elegirCuenta } from "./cobro";

// T007: recorrido completo del flujo de cuenta del día 7 con datos ficticios en
// el Supabase local. Alta de la familia y del alumno → invitación → acceso familiar → documento
// → plan y cargo → comprobante → validación → aplicación → saldo y recibo.
// Escritorio y móvil comparten la base: cada recorrido crea su propia familia.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const benitez = "familia.benitez@ejemplo.test";

function marca(testInfo: TestInfo) {
  const proyecto = testInfo.project.name === "móvil" ? "Movil" : "Escritorio";
  return `${proyecto} ${Date.now().toString(36)}`;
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

async function pdf(titulo: string) {
  const documento = await PDFDocument.create();
  documento.setTitle(titulo);
  documento.addPage();
  return Buffer.from(await documento.save());
}

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  // Solo contra el Supabase local: el recorrido crea familias y cuentas.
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

// Alta de la familia desde Administración → Familias → Nueva familia (D015).
// Crea la cuenta familiar sin usuarios: el acceso llega después por invitación.
async function crearFamilia(page: Page, nombre: string) {
  await irA(page, "Administración", "Familias");
  await page.getByRole("link", { name: "Nueva familia" }).click();
  await page.getByLabel("Nombre de la familia").fill(nombre);
  await page.getByRole("button", { name: "Crear familia" }).click();
  await expect(page.getByRole("heading", { name: nombre })).toBeVisible();
  await expect(page.getByText("Ningún representante tiene acceso todavía.")).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop()!;
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return id;
}

async function ingresar(browser: Browser, email: string, acceso = "/acceso", clave = password) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(clave);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(acceso === "/acceso" ? /\/familia\/inicio$/ : /\/admin\/alumnos$/);
  return { page, cerrar: () => contexto.close() };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

test("flujo de cuenta: alta, invitación, documento, cargo, comprobante, pago, saldo y recibo", async ({ browser, page }, testInfo) => {
  // Recorrido largo con varias sesiones: administración, familia nueva y otra familia.
  test.setTimeout(180_000);
  const m = marca(testInfo);
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const nombreFamilia = `Familia Durán ${m}`;
  const nombres = `Martina ${m}`;
  const alumno = `${nombres} Durán`;
  const correo = `duran.${m.replace(" ", ".").toLowerCase()}@ejemplo.test`;
  const claveFamilia = "clave-duran-2026";
  const referencia = `TRX ${m}`;
  const periodo = mesSiguiente(hoyEnQuito());
  const concepto = `Mensualidad Sub 10 a Sub 12 · ${mesVisible(periodo.desde)}`;

  // 1. Alta de la familia desde la pantalla y del alumno con familia y grupo.
  // El registro abierto sigue desactivado: nadie crea su cuenta sin invitación.
  const anonimo = createClient(url, entorno().publicable, opciones);
  const registro = await anonimo.auth.signUp({ email: `libre.${correo}`, password: claveFamilia });
  expect(registro.error?.message).toMatch(/signups not allowed/i);
  const admin = await ingresar(browser, administracion, "/admin/acceso");
  const familiaId = await crearFamilia(admin.page, nombreFamilia);
  await irA(admin.page, "Administración", "Alumnos");
  await admin.page.getByRole("link", { name: "Nuevo alumno" }).click();
  await expect(admin.page.getByRole("heading", { name: "Nuevo alumno" })).toBeVisible();
  await admin.page.getByLabel("Nombres").fill(nombres);
  await admin.page.getByLabel("Apellidos").fill("Durán");
  await admin.page.getByLabel("Categoría").selectOption({ label: "Sub 10 femenino" });
  await admin.page.getByLabel("Familia").selectOption({ label: nombreFamilia });
  await admin.page.getByLabel("Grupo en Puembo").selectOption({ label: "Sub 10 femenino A" });
  await admin.page.getByRole("button", { name: "Crear alumno" }).click();
  await expect(admin.page).toHaveURL(/\/admin\/alumnos\/[0-9a-f-]{36}(\?creado=1)?$/);
  const alumnoId = new URL(admin.page.url()).pathname.split("/").pop()!;
  await expect(admin.page.getByRole("heading", { name: alumno })).toBeVisible();
  await expect(admin.page.getByRole("list", { name: "Familias vinculadas" })).toContainText(nombreFamilia);
  await captura(admin.page, testInfo, "01-admin-alumno-creado.png");

  // 2. Invitación al representante: enlace de un solo uso.
  await irA(admin.page, "Administración", "Familias");
  await buscarEnListado(admin.page, nombreFamilia);
  await admin.page.getByRole("link", { name: nombreFamilia }).click();
  await expect(admin.page.getByRole("heading", { name: nombreFamilia })).toBeVisible();
  const invitar = admin.page.getByRole("form", { name: "Invitar representante" });
  await invitar.getByLabel("Correo del representante").fill(correo);
  await invitar.getByRole("button", { name: "Crear invitación" }).click();
  const enlace = await admin.page.getByLabel("Enlace de invitación").inputValue();
  expect(enlace).toMatch(/\/invitacion\/[A-Za-z0-9_-]{43}$/);
  await captura(admin.page, testInfo, "02-admin-invitacion.png");

  // 3. Acceso familiar: la persona invitada elige su contraseña y ve a su alumna.
  const contextoFamilia = await browser.newContext();
  const familia = await contextoFamilia.newPage();
  await familia.goto(new URL(enlace).pathname);
  await expect(familia.getByText(nombreFamilia)).toBeVisible();
  await familia.getByLabel("Contraseña nueva").fill(claveFamilia);
  await familia.getByLabel("Repite la contraseña").fill(claveFamilia);
  await familia.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(familia).toHaveURL(/\/familia\/inicio$/);
  await expect(familia.getByRole("heading", { name: `Hola, ${nombreFamilia}.` })).toBeVisible();
  await expect(familia.getByRole("list", { name: "Alumnos" }).getByRole("heading")).toHaveText([alumno]);
  await captura(familia, testInfo, "03-familia-inicio.png");

  // 4. Documento: la familia lo sube y la administración lo aprueba.
  const tarjeta = familia.getByRole("list", { name: "Alumnos" }).getByRole("listitem").filter({ hasText: alumno });
  await tarjeta.getByRole("link", { name: "Documentos" }).click();
  const formulario = familia.getByRole("form", { name: `Certificado médico de ${nombres}` });
  await formulario.getByLabel("Archivo").setInputFiles({ name: "certificado.pdf", mimeType: "application/pdf", buffer: await pdf("Certificado ficticio") });
  await formulario.getByRole("button", { name: "Subir documento" }).click();
  const certificado = familia.getByRole("listitem").filter({ has: familia.getByRole("heading", { name: "Certificado médico" }) });
  await expect(certificado.getByText("En revisión", { exact: true })).toBeVisible();
  const archivo = (await certificado.getByRole("link", { name: "certificado.pdf" }).getAttribute("href"))!;
  await captura(familia, testInfo, "04-familia-documento-enviado.png");

  await irA(admin.page, "Administración", "Documentos");
  await buscarEnListado(admin.page, alumno);
  await admin.page.getByRole("form", { name: `Aprobar Certificado médico de ${alumno}` }).getByRole("button", { name: "Aprobar" }).click();
  await expect(admin.page.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: alumno })).toHaveCount(0);
  await familia.reload();
  await expect(certificado.getByText("Aprobado", { exact: true })).toBeVisible();
  await captura(familia, testInfo, "05-familia-documento-aprobado.png");

  // 5. Plan y cargo del mes siguiente: USD 60 calculados con la tarifa.
  await admin.page.goto(`/admin/alumnos/${alumnoId}`);
  const acuerdos = admin.page.getByRole("region", { name: "Plan y beneficios" });
  const asignar = acuerdos.getByRole("form", { name: "Asignar plan" });
  await asignar.getByLabel("Plan").selectOption({ label: "Mensualidad Sub 10 a Sub 12" });
  await asignar.getByRole("button", { name: "Asignar plan" }).click();
  await expect(asignar.getByRole("status")).toHaveText("Plan asignado.");
  const seccion = admin.page.getByRole("region", { name: "Cargos", exact: true });
  const emitir = seccion.getByRole("form", { name: "Emitir cargo" });
  await emitir.getByLabel("Período desde").fill(periodo.desde);
  await emitir.getByLabel("Período hasta").fill(periodo.hasta);
  await emitir.getByLabel("Vence el").fill(periodo.vence);
  await emitir.getByRole("button", { name: "Emitir cargo" }).click();
  await expect(emitir.getByRole("status")).toHaveText("Cargo emitido. La familia no tiene saldo a favor; el cargo queda pendiente.");
  await expect(seccion.getByRole("row").filter({ hasText: concepto })).toContainText("$60.00");
  await captura(admin.page, testInfo, "06-admin-plan-y-cargo.png");

  // 6. Comprobante de USD 100 desde la cuenta familiar.
  await irA(familia, "Familia", "Pagos");
  const ficha = familia.getByRole("region", { name: alumno });
  await expect(ficha.getByRole("list", { name: `Plan de ${alumno}` })).toContainText("tarifa $60.00");
  await expect(ficha.getByRole("table", { name: `Cargos por pagar de ${alumno}` })).toContainText(concepto);
  const comprobante = { name: "transferencia.pdf", mimeType: "application/pdf", buffer: await pdf(referencia) };
  // T027: la familia dice qué paga; 60 a la mensualidad y 40 a favor.
  async function enviarDeNuevo(importe: string, clave?: string) {
    await familia.goto("/familia/pagos/enviar");
    const enviar = familia.getByRole("form", { name: "Enviar comprobante" });
    await enviar.getByLabel("Importe transferido (USD)").fill(importe);
    await enviar.getByLabel("Número de transacción").fill(referencia);
    await familia.locator("#envio-archivo").setInputFiles(comprobante);
    await enviar.getByLabel("Elijo qué pago").check();
    const item = enviar.getByRole("listitem").filter({ hasText: concepto });
    await item.getByRole("checkbox").check();
    await item.getByLabel("Pagar", { exact: true }).fill("60");
    await enviar.getByRole("button", { name: /^Dejar .* a favor$/ }).click();
    // Justo antes de enviar: React repone el valor del campo al volver a pintar.
    if (clave) await enviar.locator('input[name="clave"]').evaluate((campo, valor) => ((campo as HTMLInputElement).value = valor), clave);
    await enviar.getByRole("button", { name: "Enviar comprobante" }).click();
    return enviar;
  }
  await familia.goto("/familia/pagos/enviar");
  const clave = await familia.locator('form[aria-label="Enviar comprobante"] input[name="clave"]').inputValue();
  await enviarDeNuevo("100", clave);
  await expect(familia.getByRole("status").filter({ hasText: "Listo" })).toContainText("Comprobante enviado.");
  await irA(familia, "Familia", "Pagos");
  const enviados = familia.getByRole("list", { name: /^(Comprobantes en revisión|Pagos validados y anulados)$/ }).getByRole("listitem").filter({ hasText: referencia });
  await expect(enviados).toHaveCount(1);
  // Cada visita al formulario trae una clave nueva para el siguiente comprobante.
  await familia.goto("/familia/pagos/enviar");
  await expect(familia.locator('form[aria-label="Enviar comprobante"] input[name="clave"]')).not.toHaveValue(clave);

  // 7. Reintento: el mismo envío con la misma clave (como un reenvío tras
  // perder la respuesta) no duplica el pago ni deja un segundo archivo. La
  // misma clave con otro importe se rechaza.
  await enviarDeNuevo("100", clave);
  await expect(familia.getByRole("status").filter({ hasText: "Listo" })).toContainText("Este comprobante ya estaba enviado. No se registró otra vez.");
  const distinto = await enviarDeNuevo("90", clave);
  await expect(distinto.getByRole("alert")).toHaveText("Esta clave de operación ya se usó para otra operación. Recarga la página.");
  await irA(familia, "Familia", "Pagos");
  await expect(enviados).toHaveCount(1);
  await expect(enviados).toContainText("$100.00");
  await expect(enviados).toContainText("En revisión");
  const pagosFamilia = await servicio.from("pagos").select("id, ruta").eq("familia_id", familiaId);
  expect(pagosFamilia.data).toHaveLength(1);
  const archivos = await servicio.storage.from("comprobantes-pagos").list(familiaId);
  expect(archivos.data?.map((a) => `${familiaId}/${a.name}`)).toEqual([pagosFamilia.data![0].ruta]);
  await captura(familia, testInfo, "07-familia-comprobante-enviado.png");

  // 8. Validación y aplicación de USD 60: quedan USD 40 a favor.
  await irA(admin.page, "Administración", "Pagos");
  const porRevisar = admin.page.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: referencia });
  await porRevisar.getByRole("link", { name: `${nombreFamilia} · $100.00` }).click();
  await expect(admin.page).toHaveURL(/\/admin\/pagos\/[0-9a-f-]{36}\?volver=/);
  const pagoId = new URL(admin.page.url()).pathname.split("/").pop()!;
  // Coincide con lo pedido: un solo botón valida, aplica y deja 40 a favor.
  const revision = admin.page.getByRole("form", { name: "Revisar comprobante" });
  await expect(revision.getByRole("status").filter({ hasText: "Coincide" })).toBeVisible();
  await elegirCuenta(revision);
  await revision.getByRole("button", { name: "Validar y aplicar USD 100.00" }).click();
  await expect(admin.page.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toBeVisible();
  const datos = admin.page.getByRole("list", { name: "Datos del pago" });
  await expect(datos.getByRole("listitem").filter({ hasText: "Saldo a favor" })).toContainText("$40.00");
  await expect(admin.page.getByRole("list", { name: "Aplicaciones del pago" }).getByRole("listitem")).toHaveCount(1);
  await captura(admin.page, testInfo, "08-admin-pago-aplicado.png");

  // Reintento de la aplicación por la API con la misma clave: un solo
  // movimiento. La misma clave con otro importe se rechaza.
  const api = await clienteCon(administracion);
  const cargo = await api.from("cargos").select("id").eq("alumno_id", alumnoId).single();
  const claveAplicacion = randomUUID();
  const otroCargo = await api.rpc("admin_emitir_cargo", {
    p_asignacion: (await api.from("cargos").select("asignacion_id").eq("id", cargo.data!.id).single()).data!.asignacion_id,
    p_desde: mesSiguiente(periodo.desde).desde,
    p_hasta: mesSiguiente(periodo.desde).hasta,
    p_vence: mesSiguiente(periodo.desde).vence,
    p_importe_centavos: null,
    p_motivo: null,
    p_clave: randomUUID(),
  });
  expect(otroCargo.error).toBeNull();
  // T021: al emitirlo, la base aplica los USD 40 a favor. Se compensa esa
  // aplicación automática para probar el reintento manual con el mismo saldo.
  const automatica = await api.from("aplicaciones_pago").select("id, importe_centavos, origen").eq("cargo_id", otroCargo.data).single();
  expect(automatica.data).toMatchObject({ importe_centavos: 4000, origen: "automatica" });
  expect((await api.rpc("admin_corregir_aplicacion", { p_aplicacion: automatica.data!.id, p_motivo: "Liberar el saldo para la prueba de reintento", p_clave: randomUUID() })).error).toBeNull();
  const intentos = await Promise.all(
    [1, 2].map(() => api.rpc("admin_aplicar_pago", { p_pago: pagoId, p_cargo: otroCargo.data, p_importe_centavos: 1000, p_clave: claveAplicacion })),
  );
  expect(intentos.map((i) => i.error)).toEqual([null, null]);
  expect(intentos[0].data).toBe(intentos[1].data);
  const cambiado = await api.rpc("admin_aplicar_pago", { p_pago: pagoId, p_cargo: otroCargo.data, p_importe_centavos: 2000, p_clave: claveAplicacion });
  expect(cambiado.error?.message).toBe("Esta clave de operación ya se usó para otra operación. Recarga la página.");
  await admin.page.reload();
  await expect(admin.page.getByRole("list", { name: "Aplicaciones del pago" }).getByRole("listitem")).toHaveCount(4);
  await expect(datos.getByRole("listitem").filter({ hasText: "Saldo a favor" })).toContainText("$30.00");
  // Se corrige ese abono de prueba para volver a los USD 40 del recorrido.
  const movimientos = admin.page.getByRole("list", { name: "Aplicaciones del pago" });
  await movimientos.getByRole("listitem").filter({ hasText: "$10.00" }).getByText("Corregir").click();
  const corregir = movimientos.getByRole("form", { name: "Corregir aplicación de $10.00" });
  await corregir.getByLabel("Motivo de la corrección").fill("Abono de prueba del reintento");
  await corregir.getByRole("button", { name: "Registrar corrección" }).click();
  await expect(datos.getByRole("listitem").filter({ hasText: "Saldo a favor" })).toContainText("$40.00");
  await expect(movimientos.getByRole("listitem")).toHaveCount(5);
  // Con la aplicación compensada, el cargo auxiliar se puede anular.
  expect((await api.rpc("admin_anular_cargo", { p_cargo: otroCargo.data, p_motivo: "Cargo auxiliar de la prueba de reintento" })).error).toBeNull();

  // 9. La familia ve el cargo pagado, USD 40 a favor y su recibo interno.
  await familia.reload();
  await expect(familia.getByRole("table", { name: "Cargos pagados y anulados" }).getByRole("row").filter({ hasText: concepto })).toContainText("Pagado");
  await expect(enviados).toContainText("Validado");
  await expect(enviados).toContainText("saldo a favor $40.00");
  const resumen = familia.getByLabel("Resumen de pagos");
  await expect(resumen.getByText("Saldo pendiente", { exact: true }).locator("..").locator("dd")).toHaveText("$0.00");
  await expect(resumen.getByText("Saldo a favor", { exact: true }).locator("..").locator("dd")).toHaveText("$40.00");
  await captura(familia, testInfo, "09-familia-pagado-saldo.png");
  const [recibo] = await Promise.all([familia.context().waitForEvent("page"), enviados.getByRole("link", { name: /^Recibo R-\d{6}$/ }).click()]);
  await recibo.waitForLoadState();
  await expect(recibo.getByRole("list", { name: "Aplicación del pago" })).toContainText(`${alumno} · ${concepto}`);
  await expect(recibo.getByText("Saldo a favor:")).toContainText("$40.00");
  await captura(recibo, testInfo, "10-recibo.png");

  // 10. Aislamiento: otra familia y una sesión sin autenticar no ven nada.
  const otra = await ingresar(browser, benitez);
  for (const ruta of [archivo, `/comprobantes/${pagoId}`]) {
    expect((await otra.page.request.get(ruta)).status()).toBe(404);
    expect((await page.request.get(ruta)).status()).toBe(404);
  }
  expect((await otra.page.goto(`/recibos/${pagoId}`))?.status()).toBe(404);
  expect((await otra.page.goto(`/familia/alumnos/${alumnoId}`))?.status()).toBe(404);
  await otra.page.goto("/familia/pagos");
  await expect(otra.page.getByText(nombres)).toHaveCount(0);
  await expect(otra.page.getByText(referencia)).toHaveCount(0);
  await otra.cerrar();
  expect((await page.goto(`/recibos/${pagoId}`))?.status()).toBe(404);
  await page.goto(`/familia/alumnos/${alumnoId}`);
  await expect(page).toHaveURL(/\/acceso\?siguiente=/);
  const apiBenitez = await clienteCon(benitez);
  expect((await apiBenitez.from("alumnos").select("id").eq("id", alumnoId)).data).toEqual([]);
  expect((await apiBenitez.from("cargos").select("id").eq("alumno_id", alumnoId)).data).toEqual([]);
  expect((await apiBenitez.from("pagos").select("id").eq("id", pagoId)).data).toEqual([]);
  expect((await apiBenitez.from("documentos").select("id").eq("alumno_id", alumnoId)).data).toEqual([]);
  // Y la familia nueva tampoco ve a la familia Benítez.
  const apiDuran = await clienteCon(correo, claveFamilia);
  expect((await apiDuran.from("alumnos").select("id")).data?.map((a) => a.id)).toEqual([alumnoId]);
  expect((await apiDuran.from("familias").select("id")).data?.map((f) => f.id)).toEqual([familiaId]);

  // 11. Si la misma persona representa otra cuenta, ve el saldo de cada una.
  const segunda = `Familia Durán Ortiz ${m}`;
  const segundaId = await crearFamilia(admin.page, segunda);
  // La invitación aún no admite correos con cuenta (ver STATE): el vínculo de la
  // misma persona con la segunda familia se prepara con la clave local.
  const usuario = (await apiDuran.auth.getUser()).data.user!.id;
  expect((await servicio.from("familia_miembros").insert({ familia_id: segundaId, user_id: usuario })).error).toBeNull();
  await irA(admin.page, "Administración", "Pagos");
  const elegir = admin.page.getByRole("form", { name: "Elegir familia para registrar un pago" });
  await elegir.getByLabel("Familia").selectOption({ label: segunda });
  await elegir.getByRole("button", { name: "Continuar" }).click();
  const registrar = admin.page.getByRole("form", { name: "Registrar pago" });
  await registrar.getByLabel("Importe recibido (USD)").fill("25");
  await registrar.getByLabel("Cómo pagó").selectOption({ label: "Efectivo" });
  await registrar.getByLabel("Saldo a favor").fill("25");
  await elegirCuenta(registrar);
  await registrar.getByRole("button", { name: /^Registrar/ }).click();
  await expect(admin.page.getByRole("status").filter({ hasText: "Pago registrado y aplicado." })).toBeVisible();
  await familia.reload();
  const saldos = familia.getByRole("definition");
  await expect(familia.getByText(`Saldo a favor · ${nombreFamilia}`, { exact: true }).locator("..").locator("dd")).toHaveText("$40.00");
  await expect(familia.getByText(`Saldo a favor · ${segunda}`, { exact: true }).locator("..").locator("dd")).toHaveText("$25.00");
  await expect(saldos.filter({ hasText: "$65.00" })).toHaveCount(0);
  await captura(familia, testInfo, "11-familia-saldo-por-cuenta.png");

  await contextoFamilia.close();
  await admin.cerrar();
});
