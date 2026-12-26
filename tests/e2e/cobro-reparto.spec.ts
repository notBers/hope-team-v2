import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { elegirCuenta } from "./cobro";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";

// T027, PR B: la familia reparte una transferencia entre hijos y tienda, y la
// administración la revisa en una sola pantalla. Cada recorrido crea su propia
// familia con datos sintéticos y nombres largos.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";

process.loadEnvFile(".env.local");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, opciones);

async function clienteCon(email: string) {
  const cliente = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, opciones);
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  expect(error).toBeNull();
  return cliente;
}

async function pdf() {
  const documento = await PDFDocument.create();
  documento.setTitle(randomUUID());
  documento.addPage();
  return Buffer.from(await documento.save());
}

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
}

type Familia = { email: string; id: string; nombre: string };

// Familia con Ana (USD 60), Luis (USD 40) y un pedido de tienda (USD 10).
async function crearFamilia(testInfo: TestInfo): Promise<Familia> {
  const marca = `${testInfo.project.name === "móvil" ? "M" : "E"}${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const email = `reparto-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const id = randomUUID();
  const nombre = `Familia Villacís Etxeberría de los Montes ${marca}`;
  expect((await servicio.from("familias").insert({ id, nombre })).error).toBeNull();
  expect((await servicio.from("familia_miembros").insert({ familia_id: id, user_id: usuario.data.user!.id })).error).toBeNull();
  const admin = await clienteCon(administracion);
  const categoria = await admin.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const plan = await admin.from("planes").select("id").eq("nombre", "Mensualidad Sub 10 a Sub 12").single();
  const [anio, mes] = hoyEnQuito().split("-").map(Number);
  const desde = new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10);
  const hasta = new Date(Date.UTC(anio, mes + 1, 0)).toISOString().slice(0, 10);
  for (const [nombres, importe] of [
    ["Ana Lucía", null],
    ["Luis Fernando Maximiliano", 4000],
  ] as const) {
    const alta = await admin.rpc("admin_crear_alumno", {
      p_nombres: nombres,
      p_apellidos: "Villacís Etxeberría",
      p_categoria: categoria.data!.id,
      p_familia: id,
      p_grupo: "e0000000-0000-4000-8000-000000000002",
    });
    expect(alta.error).toBeNull();
    const asignacion = await admin.rpc("admin_asignar_plan", { p_alumno: alta.data, p_plan: plan.data!.id, p_desde: desde });
    expect(asignacion.error).toBeNull();
    const cargo = await admin.rpc("admin_emitir_cargo", {
      p_asignacion: asignacion.data,
      p_desde: desde,
      p_hasta: hasta,
      p_vence: `${desde.slice(0, 8)}05`,
      p_importe_centavos: importe,
      p_motivo: importe ? "Acuerdo de pago" : null,
      p_clave: randomUUID(),
    });
    expect(cargo.error).toBeNull();
  }
  // Pedido de la tienda con un producto propio del recorrido.
  const producto = await admin.rpc("admin_guardar_producto", { p_id: null, p_nombre: `Gorra ${marca}`, p_descripcion: null });
  expect(producto.error).toBeNull();
  const variante = await admin.rpc("admin_guardar_variante", { p_id: null, p_producto: producto.data, p_nombre: "Única", p_precio_centavos: 1000, p_existencias: 5 });
  expect(variante.error).toBeNull();
  const familia = await clienteCon(email);
  const pedido = await familia.rpc("familia_confirmar_pedido", {
    p_familia: id,
    p_lineas: [{ variante: variante.data, cantidad: 1 }],
    p_total_centavos: 1000,
    p_clave: randomUUID(),
  });
  expect(pedido.error).toBeNull();
  return { email, id, nombre };
}

async function ingresar(browser: Browser, email: string, acceso = "/acceso") {
  const contexto = await browser.newContext({ ...(test.info().project.use as object) });
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(acceso === "/acceso" ? /\/familia\/inicio$/ : /\/admin\/alumnos$/);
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

async function adjuntar(page: Page, nombre = "transferencia.pdf") {
  await page.locator("#envio-archivo").setInputFiles({ name: nombre, mimeType: "application/pdf", buffer: await pdf() });
}

async function pagoDe(cliente: SupabaseClient, familia: string, estado = "en_revision") {
  const { data } = await cliente.from("pagos").select("id").eq("familia_id", familia).eq("estado", estado).order("registrado_en", { ascending: false }).limit(1).single();
  return data!.id as string;
}

test("una transferencia para dos hermanos y la tienda se confirma con un solo clic", async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const f = await crearFamilia(testInfo);

  // La familia llega desde Pagos y reparte USD 100: Ana 25, Luis 40, tienda 10.
  const familia = await ingresar(browser, f.email);
  await familia.page.goto("/familia/pagos");
  await familia.page.getByRole("link", { name: "Enviar comprobante" }).click();
  await expect(familia.page.getByRole("heading", { name: "Pagar con una transferencia", level: 1 })).toBeVisible();
  const envio = familia.page.getByRole("form", { name: "Enviar comprobante" });
  await expect(envio.getByRole("button", { name: "Enviar comprobante" })).toBeDisabled();
  await expect(envio).toContainText("Escribe el importe que transferiste.");
  await envio.getByLabel("Importe transferido (USD)").fill("100");
  await adjuntar(familia.page);
  await envio.getByLabel("Elijo qué pago").check();
  for (const casilla of await envio.getByRole("checkbox").all()) await casilla.check();
  await envio.getByLabel("Pagar", { exact: true }).first().fill("25");
  await expect(envio.getByRole("status").filter({ hasText: "Repartiste" })).toHaveText(/Repartiste USD 75.00 de 100.00. Sobran USD 25.00./);
  // Nada se asigna solo: el botón sigue inactivo hasta decidir qué hacer con lo que sobra.
  await expect(envio.getByRole("button", { name: "Enviar comprobante" })).toBeDisabled();
  await capturas(familia.page, testInfo, "familia-reparto-sobra");
  await envio.getByRole("button", { name: "Dejar 25.00 a favor" }).click();
  await expect(envio).toContainText("Pides pagar 75.00 y guardar 25.00 a favor. Si se aprueba, te quedarán USD 35.00 por pagar.");
  await capturas(familia.page, testInfo, "familia-reparto-resumen");
  // Doble clic: un solo comprobante.
  await envio.getByRole("button", { name: "Enviar comprobante" }).dblclick();
  await expect(familia.page.getByRole("status").filter({ hasText: "Comprobante enviado" })).toBeVisible();
  const { count } = await servicio.from("pagos").select("id", { count: "exact", head: true }).eq("familia_id", f.id);
  expect(count).toBe(1);
  await familia.page.getByRole("link", { name: "Volver a Pagos" }).click();
  const enRevision = familia.page.getByRole("list", { name: "Comprobantes en revisión" });
  await expect(enRevision.getByRole("list", { name: "Lo que pediste pagar" })).toContainText("Saldo a favor: $25.00");

  // La administración ve lo pedido y confirma con un solo botón.
  const admin = await ingresar(browser, administracion, "/admin/acceso");
  const pagoId = await pagoDe(servicio, f.id);
  await admin.page.goto(`/admin/pagos/${pagoId}`);
  const revision = admin.page.getByRole("form", { name: "Revisar comprobante" });
  await expect(revision.getByRole("status").filter({ hasText: "Coincide" })).toHaveText("Coincide con lo que pidió la familia y con lo recibido.");
  await expect(revision).toContainText("Se emitirá un recibo, se aplicará a 3 cargos y quedarán 25.00 a favor y se registrará un solo ingreso.");
  await capturas(admin.page, testInfo, "admin-revision-coincide");
  await elegirCuenta(revision);
  await revision.getByRole("button", { name: "Validar y aplicar USD 100.00" }).dblclick();
  await expect(admin.page.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toBeVisible();
  await capturas(admin.page, testInfo, "admin-revision-hecha");
  const aplicaciones = await servicio.from("aplicaciones_pago").select("importe_centavos").eq("pago_id", pagoId);
  expect(aplicaciones.data!.map((a) => a.importe_centavos).sort((a, b) => a - b)).toEqual([1000, 2500, 4000]);
  const movimientos = await servicio.from("movimientos_financieros").select("importe_centavos").eq("pago_id", pagoId);
  expect(movimientos.data).toEqual([{ importe_centavos: 10000 }]);

  // La familia ve que se aplicó como pidió.
  await familia.page.goto("/familia/pagos");
  await expect(familia.page.getByRole("list", { name: "Pagos validados y anulados" })).toContainText("Se aplicó como lo pediste.");
  await capturas(familia.page, testInfo, "familia-resultado");
  await familia.cerrar();
  await admin.cerrar();
});

test("llegó menos y otro pago cubrió parte: se ajusta, se explica y la familia lo lee", async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const f = await crearFamilia(testInfo);
  const familia = await ingresar(browser, f.email);
  // Desde el cargo de Luis, que ya queda marcado.
  await familia.page.goto("/familia/pagos");
  await familia.page.getByRole("link", { name: "Pagar este cargo" }).nth(1).click();
  const envio = familia.page.getByRole("form", { name: "Enviar comprobante" });
  await expect(envio.getByLabel("Elijo qué pago")).toBeChecked();
  await envio.getByLabel("Importe transferido (USD)").fill("100");
  await adjuntar(familia.page);
  await envio.getByRole("checkbox").first().check();
  await expect(envio.getByRole("status").filter({ hasText: "Repartiste" })).toHaveText("Repartiste los USD 100.00.");
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(familia.page.getByRole("status").filter({ hasText: "Comprobante enviado" })).toBeVisible();

  const admin = await ingresar(browser, administracion, "/admin/acceso");
  const pagoId = await pagoDe(servicio, f.id);
  await admin.page.goto(`/admin/pagos/${pagoId}`);
  const revision = admin.page.getByRole("form", { name: "Revisar comprobante" });
  await expect(revision.getByRole("status").filter({ hasText: "Coincide" })).toBeVisible();

  // Mientras revisa, alguien registra en oficina USD 25 para Luis.
  const api = await clienteCon(administracion);
  const vista = (await api.rpc("admin_vista_cobro", { p_familia: f.id })).data as { cargos: { cargo_id: string; alumno: string | null; pendiente_centavos: number; en_revision_otros_centavos: number }[] };
  const luis = vista.cargos.find((c) => c.alumno?.startsWith("Luis"))!;
  const oficina = await api.rpc("admin_cobrar", {
    p_familia: f.id,
    p_medio: "efectivo",
    p_fecha: hoyEnQuito(),
    p_referencia: null,
    p_recibido_centavos: 2500,
    p_credito_centavos: 0,
    p_lineas: [{ cargo_id: luis.cargo_id, importe_centavos: 2500, pendiente_centavos: luis.pendiente_centavos, en_revision_otros_centavos: luis.en_revision_otros_centavos }],
    p_cuenta: "e4000000-0000-4000-8000-000000000001", // Caja de oficina de los datos de prueba
    p_fecha_ingreso: hoyEnQuito(),
    p_motivo_sin_asiento: null,
    p_explicacion: null,
    p_nota: null,
    p_motivo_coincidencia: null,
    p_clave: randomUUID(),
  });
  expect(oficina.error).toBeNull();

  // Al confirmar no se guarda nada y se ve qué cambió.
  await elegirCuenta(revision);
  await revision.getByRole("button", { name: "Validar y aplicar USD 100.00" }).click();
  const aviso = revision.getByRole("alert").filter({ hasText: "Algo cambió mientras revisabas" });
  await expect(aviso).toContainText("faltaban 40.00, ahora faltan 15.00");
  await expect(revision).toContainText("Solo faltan 15.00.");
  await expect(revision.getByRole("status").filter({ hasText: "Corrige" })).toHaveText("Corrige el importe marcado en rojo antes de confirmar.");
  await capturas(admin.page, testInfo, "admin-revision-conflicto");
  expect((await servicio.from("pagos").select("estado").eq("id", pagoId).single()).data!.estado).toBe("en_revision");

  // Llegaron 90: se ajusta Luis, el resto va a saldo a favor y se explica.
  await revision.getByLabel("Importe que llegó al banco (USD)").fill("90");
  await expect(revision).toContainText("Llegaron 10.00 menos de lo declarado (100.00).");
  await revision.getByRole("button", { name: "Ajustar a 15.00" }).click();
  await revision.getByRole("button", { name: "Pasar 15.00 a saldo a favor" }).click();
  const explicacion = revision.getByLabel(/Explica el cambio a la familia/);
  await expect(explicacion).toBeVisible();
  await explicacion.fill("Llegaron USD 90 y Luis ya tenía 25 pagados en oficina; dejamos 15 a favor.");
  await capturas(admin.page, testInfo, "admin-revision-ajustada");
  await elegirCuenta(revision);
  await revision.getByRole("button", { name: "Validar y aplicar USD 90.00" }).click();
  await expect(admin.page.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toBeVisible();

  await familia.page.goto("/familia/pagos");
  const validados = familia.page.getByRole("list", { name: "Pagos validados y anulados" });
  await expect(validados).toContainText("Mensaje de la administración: Llegaron USD 90");
  await expect(validados.getByRole("list", { name: "Lo que pediste y lo que se aprobó" })).toContainText("Luis Fernando Maximiliano Villacís Etxeberría · Mensualidad Sub 10 a Sub 12");
  await capturas(familia.page, testInfo, "familia-resultado-ajustado");
  await familia.cerrar();
  await admin.cerrar();
});

test("saldo a favor, ayuda, archivo no válido y otra familia", async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const f = await crearFamilia(testInfo);
  const otra = await crearFamilia(testInfo);
  const familia = await ingresar(browser, f.email);

  // Un archivo que no es PDF ni imagen se rechaza y no se registra nada.
  await familia.page.goto("/familia/pagos/enviar");
  let envio = familia.page.getByRole("form", { name: "Enviar comprobante" });
  await envio.getByLabel("Importe transferido (USD)").fill("20");
  await familia.page.locator("#envio-archivo").setInputFiles({ name: "falso.pdf", mimeType: "application/pdf", buffer: Buffer.from("no es un pdf") });
  await envio.getByLabel("Déjalo como saldo a favor").check();
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(envio.getByRole("alert")).toHaveText("Sube el documento en PDF, JPG o PNG.");
  await expect(envio.getByLabel("Importe transferido (USD)")).toHaveValue("20");
  expect((await servicio.from("pagos").select("id", { count: "exact", head: true }).eq("familia_id", f.id)).count).toBe(0);

  // Saldo a favor.
  await adjuntar(familia.page);
  await expect(envio).toContainText("Pides guardarlo todo como saldo a favor. Tus cargos de hoy siguen pendientes.");
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(familia.page.getByRole("status").filter({ hasText: "Comprobante enviado" })).toBeVisible();

  // Ayuda.
  await familia.page.goto("/familia/pagos/enviar");
  envio = familia.page.getByRole("form", { name: "Enviar comprobante" });
  await envio.getByLabel("Importe transferido (USD)").fill("12.50");
  await adjuntar(familia.page, "ayuda.pdf");
  await envio.getByLabel("No sé cómo repartirlo").check();
  await expect(envio).toContainText("La administración te ayudará a repartirlo");
  await capturas(familia.page, testInfo, "familia-ayuda");
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(familia.page.getByRole("status").filter({ hasText: "Comprobante enviado" })).toBeVisible();

  // La cola marca la ayuda y el saldo a favor.
  const admin = await ingresar(browser, administracion, "/admin/acceso");
  await admin.page.goto(`/admin/pagos?familia=${f.id}`);
  const cola = admin.page.getByRole("list", { name: "Por revisar" });
  await expect(cola.getByRole("listitem").filter({ hasText: "$12.50" })).toContainText("Pidió ayuda");
  await expect(cola.getByRole("listitem").filter({ hasText: "$20.00" })).toContainText("Solo saldo a favor");

  // La administración reparte la ayuda: completa el pedido y explica.
  await cola.getByRole("link", { name: /\$12\.50/ }).click();
  const revision = admin.page.getByRole("form", { name: "Revisar comprobante" });
  await expect(revision).toContainText("La familia pidió ayuda para repartir este pago.");
  await revision.getByRole("button", { name: /Completar Tienda/ }).click();
  await revision.getByRole("button", { name: /Completar Ana/ }).click();
  await revision.getByLabel(/Mensaje para la familia/).fill("Pagamos la gorra y 2.50 de la mensualidad de Ana.");
  await capturas(admin.page, testInfo, "admin-revision-ayuda");
  await elegirCuenta(revision);
  await revision.getByRole("button", { name: "Validar y aplicar USD 12.50" }).click();
  await expect(admin.page.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toBeVisible();

  // Otra familia no ve ni puede usar esta cuenta.
  const ajena = await ingresar(browser, otra.email);
  await ajena.page.goto(`/familia/pagos/enviar?familia=${f.id}`);
  await expect(ajena.page.getByRole("main")).not.toContainText(f.nombre);
  // La dirección con la cuenta ajena abre la propia: el envío va a su familia.
  await expect(ajena.page.locator('form[aria-label="Enviar comprobante"] input[name="familia"]')).toHaveValue(otra.id);
  const api = await clienteCon(otra.email);
  const lectura = await api.rpc("familia_destinos_pago", { p_familia: f.id });
  expect(lectura.error?.code).toBe("42501");
  await ajena.cerrar();
  await familia.cerrar();
  await admin.cerrar();
});
