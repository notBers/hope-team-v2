import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { registrarPagoOficina } from "./cobro";

// T023 (D033): tienda sobre la base financiera. La administración publica un
// producto; la familia compra con saldo a favor y paga el resto con el
// comprobante de Pagos; se prueban la entrega, la cancelación, el vencimiento
// con transferencia tardía, la anulación de un pago por error, la doble
// confirmación simultánea, los permisos y el Excel. Datos ficticios en el
// Supabase local; escritorio y móvil crean cada uno su familia y su producto.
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
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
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

async function pdf() {
  const documento = await PDFDocument.create();
  documento.addPage();
  return Buffer.from(await documento.save());
}

// Ilustración sintética de una camiseta roja.
async function imagenCamiseta() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">
    <rect width="800" height="800" fill="#f5f6f7"/>
    <path d="M250 150 L340 110 Q400 170 460 110 L550 150 L680 270 L600 350 L550 310 L550 690 L250 690 L250 310 L200 350 L120 270 Z" fill="#b5121b"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

// Comparte el turno con caja y avisos: registra pagos y movimientos de banco
// que entran en los totales que esas pruebas comparan.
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

type Resumen = { id: string; numero_texto: string; cargo_id: string; estado: string; pago: string; pendiente_centavos: number; revision: string | null };

async function resumen(api: SupabaseClient, pedidoId: string): Promise<Resumen> {
  const { data, error } = await api.from("pedidos_resumen").select("*").eq("id", pedidoId).single();
  expect(error).toBeNull();
  return data as Resumen;
}

async function transferencia(api: SupabaseClient, familiaId: string, centavos: number, referencia: string, bancoId: string, hoy: string) {
  const pago = await registrarPagoOficina(api, { familia: familiaId, centavos: centavos, fecha: hoy, medio: "transferencia", referencia: referencia, clave: randomUUID() });
  expect(pago.error).toBeNull();
  const id = pago.data as string;
  expect((await api.rpc("admin_registrar_pago_en_cuenta", { p_pago: id, p_cuenta: bancoId, p_fecha: hoy, p_clave: randomUUID() })).error).toBeNull();
  return id;
}

test("tienda: reserva, un solo cargo, saldo a favor, transferencia, entrega, cancelación, vencimiento y anulación", async ({ browser }, testInfo) => {
  test.setTimeout(300_000);
  await conTurno(() => recorrido(browser, testInfo));
});

async function recorrido(browser: Browser, testInfo: TestInfo) {
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const api = await clienteCon(administracion);
  const hoy = hoyEnQuito();

  // Familia con representante propio, un banco y USD 15 a favor ya en el banco.
  const correo = `tienda-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familiaId = randomUUID();
  const familia = `Familia Tienda ${marca}`;
  expect((await api.rpc("admin_crear_familia", { p_id: familiaId, p_nombre: familia })).error).toBeNull();
  expect((await servicio.from("familia_miembros").insert({ familia_id: familiaId, user_id: usuario.data.user!.id })).error).toBeNull();
  const banco = `Banco tienda ${marca}`;
  const bancoId = (await api.rpc("admin_crear_cuenta_financiera", { p_nombre: banco, p_tipo: "banco" })).data as string;
  expect(bancoId).toBeTruthy();
  await transferencia(api, familiaId, 1500, `INICIAL ${marca}`, bancoId, hoy);

  // 1. La administración crea el producto, su imagen y dos tallas.
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  await admin.page.goto("/admin/tienda");
  const producto = `Camiseta ${marca}`;
  const nuevo = admin.page.getByRole("form", { name: "Nuevo producto" });
  await nuevo.getByLabel("Nombre").fill(producto);
  await nuevo.getByLabel("Descripción (opcional)").fill("Camiseta de juego, roja. Tela liviana.");
  await nuevo.getByRole("button", { name: "Crear producto" }).click();
  await expect(admin.page).toHaveURL(/\/admin\/tienda\/productos\/[0-9a-f-]{36}\?creado=1$/);
  const productoId = new URL(admin.page.url()).pathname.split("/").pop()!;
  const imagen = admin.page.getByRole("form", { name: "Imagen del producto" });
  await imagen.getByLabel("Imagen (JPG, PNG o WebP, hasta 4 MB)").setInputFiles({ name: "camiseta.jpg", mimeType: "image/jpeg", buffer: await imagenCamiseta() });
  await imagen.getByRole("button", { name: "Subir imagen" }).click();
  await expect(imagen.getByRole("status")).toHaveText("Imagen guardada.");
  const variante = admin.page.getByRole("form", { name: "Nueva variante" });
  for (const [nombre, precio, existencias] of [
    ["Talla M", "25", "2"],
    ["Talla S", "10", "1"],
  ]) {
    await variante.getByLabel("Talla o presentación").fill(nombre);
    await variante.getByLabel("Precio en USD").fill(precio);
    await variante.getByLabel("Existencias iniciales").fill(existencias);
    await variante.getByRole("button", { name: "Agregar variante" }).click();
    await expect(variante.getByRole("status")).toHaveText("Variante creada.");
    await expect(admin.page.getByRole("heading", { name: new RegExp(`^${nombre} · `) })).toBeVisible();
  }
  await captura(admin.page, testInfo, "01-admin-producto.png");
  const variantes = Object.fromEntries(
    ((await api.from("variantes").select("id, nombre").eq("producto_id", productoId)).data as { id: string; nombre: string }[]).map((v) => [v.nombre, v.id]),
  );

  // 2. La familia elige, revisa y confirma: el saldo cubre USD 15 de 35.
  const representante = await ingresar(browser, correo, "/acceso", /\/familia\/inicio$/);
  const fam = representante.page;
  await fam.goto("/familia/tienda");
  const catalogo = fam.getByRole("list", { name: "Productos" }).getByRole("listitem").filter({ hasText: producto }).first();
  await expect(catalogo.locator("img.tienda-imagen")).toBeVisible();
  await catalogo.locator("img.tienda-imagen").scrollIntoViewIfNeeded();
  await expect.poll(() => catalogo.locator("img.tienda-imagen").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect(catalogo).toContainText("Quedan 2");
  await catalogo.getByLabel(`Cantidad de ${producto} Talla M`).fill("1");
  await catalogo.getByLabel(`Cantidad de ${producto} Talla S`).fill("1");
  await captura(fam, testInfo, "02-familia-catalogo.png");
  await fam.getByRole("button", { name: "Revisar pedido" }).click();
  await expect(fam).toHaveURL(/\/familia\/tienda\/revisar\?l=/);
  const pago = fam.getByLabel("Pago del pedido");
  await expect(pago).toContainText("Total$35.00");
  await expect(pago).toContainText("Se usa de tu saldo a favor$15.00");
  await expect(pago).toContainText("Por pagar por transferencia$20.00");
  await expect(fam.getByRole("table", { name: "Productos del pedido" })).toContainText(`${producto} · Talla M`);
  await captura(fam, testInfo, "03-familia-revisar.png");
  await fam.getByRole("button", { name: "Confirmar pedido" }).click();
  await expect(fam).toHaveURL(/\/familia\/tienda\/pedidos\/[0-9a-f-]{36}\?confirmado=1$/);
  await expect(fam.getByRole("status").filter({ hasText: "Pedido confirmado" })).toHaveText("Pedido confirmado. Usamos $15.00 de tu saldo a favor.");
  const pedidoA = new URL(fam.url()).pathname.split("/").pop()!;
  const a = await resumen(api, pedidoA);
  await expect(fam.getByRole("heading", { level: 1 })).toHaveText(`Pedido ${a.numero_texto}`);
  await expect(fam.getByLabel(`Importes del pedido ${a.numero_texto}`)).toContainText("Por pagar$20.00");
  await captura(fam, testInfo, "04-familia-pedido-confirmado.png");

  // Un solo cargo, por el total, con el saldo aplicado; sin ingreso nuevo.
  const cargosA = (await api.from("cargos").select("id, importe_centavos, origen, familia_id").eq("pedido_id", pedidoA)).data!;
  expect(cargosA).toEqual([{ id: a.cargo_id, importe_centavos: 3500, origen: "tienda", familia_id: familiaId }]);
  expect(a.pendiente_centavos).toBe(2000);
  await fam.goto("/familia/tienda");
  await expect(catalogo).toContainText("Agotado");
  await expect(catalogo).toContainText("Queda 1");
  await expect(fam.getByRole("list", { name: "Mis pedidos" })).toContainText(`Pedido ${a.numero_texto}`);

  // 3. El resto se paga con el comprobante de Pagos.
  await fam.goto("/familia/pagos");
  await expect(fam.getByLabel("Resumen de pagos")).toContainText("Saldo pendiente$20.00");
  const tablaTienda = fam.getByRole("table", { name: "Cargos de la tienda" });
  await expect(tablaTienda.getByRole("row").filter({ hasText: `Tienda · Pedido ${a.numero_texto}` })).toContainText("Pago parcial");
  // Desde el pedido: el formulario llega con el pedido marcado (T027).
  await fam.goto(`/familia/tienda/pedidos/${pedidoA}`);
  await fam.getByRole("link", { name: "Enviar comprobante" }).click();
  const enviar = fam.getByRole("form", { name: "Enviar comprobante" });
  await expect(enviar.getByLabel("Elijo qué pago")).toBeChecked();
  await enviar.getByLabel("Importe transferido (USD)").fill("20");
  await fam.locator("#envio-archivo").setInputFiles({ name: "transferencia.pdf", mimeType: "application/pdf", buffer: await pdf() });
  await expect(enviar.getByRole("status").filter({ hasText: "Repartiste" })).toHaveText("Repartiste los USD 20.00.");
  await enviar.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(fam.getByRole("status").filter({ hasText: "Listo" })).toContainText("Comprobante enviado.");
  await captura(fam, testInfo, "05-familia-comprobante-tienda.png");

  // 4. La administración valida, aplica al pedido y lo entrega.
  await admin.page.goto("/admin/pagos");
  await admin.page.getByRole("list", { name: "Por revisar" }).getByRole("link", { name: `${familia} · $20.00` }).click();
  await expect(admin.page).toHaveURL(/\/admin\/pagos\/[0-9a-f-]{36}/);
  const comprobanteId = new URL(admin.page.url()).pathname.split("/").pop()!;
  // Coincide con lo pedido: una sola confirmación, con el ingreso en el banco.
  const revision = admin.page.getByRole("form", { name: "Revisar comprobante" });
  await expect(revision.getByRole("status").filter({ hasText: "Coincide" })).toBeVisible();
  await revision.getByLabel("Cuenta donde entró").selectOption(bancoId);
  await revision.getByRole("button", { name: "Validar y aplicar USD 20.00" }).click();
  await expect(admin.page.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toBeVisible();
  await expect(admin.page.getByRole("list", { name: "Datos del pago" }).getByRole("listitem").filter({ hasText: "Saldo a favor" })).toContainText("$0.00");
  expect((await api.from("movimientos_financieros").select("id", { count: "exact", head: true }).eq("pago_id", comprobanteId)).count).toBe(1);
  await admin.page.goto(`/admin/tienda/pedidos/${pedidoA}`);
  const detalleA = admin.page.getByRole("region", { name: "Detalle" });
  await expect(detalleA).toContainText("Pagado");
  await expect(admin.page.getByRole("list", { name: "Pagos aplicados al pedido" }).getByRole("listitem")).toHaveCount(2);
  await captura(admin.page, testInfo, "06-admin-pedido-pagado.png");
  const entregar = admin.page.getByRole("form", { name: "Entregar pedido" });
  await entregar.getByRole("button", { name: "Marcar como entregado" }).click();
  // La sección de entrega desaparece y el detalle muestra la entrega.
  await expect(detalleA).toContainText("Entregado el");
  await expect(entregar).toHaveCount(0);
  expect((await api.from("variantes").select("existencias").eq("id", variantes["Talla M"]).single()).data!.existencias).toBe(1);
  expect((await api.from("variantes").select("existencias").eq("id", variantes["Talla S"]).single()).data!.existencias).toBe(0);

  // 5. Dos confirmaciones simultáneas del mismo pedido con claves distintas:
  // solo una reserva la última Talla M.
  const familiaApi = await clienteCon(correo);
  const lineasM = [{ variante: variantes["Talla M"], cantidad: 1 }];
  const confirmar = () => familiaApi.rpc("familia_confirmar_pedido", { p_familia: familiaId, p_lineas: lineasM, p_total_centavos: 2500, p_clave: randomUUID() });
  const intentos = await Promise.all([confirmar(), confirmar()]);
  expect(intentos.filter((r) => r.error === null)).toHaveLength(1);
  expect(intentos.find((r) => r.error)!.error!.message).toBe(`No quedan suficientes unidades de ${producto} (Talla M).`);
  const pedidoB = (intentos.find((r) => r.error === null)!.data as { pedido_id: string }).pedido_id;
  const b = await resumen(api, pedidoB);
  expect(b.pendiente_centavos).toBe(2500);

  // 6. Una transferencia cubre el pedido B y luego se anula por error: el
  // pedido pasa a revisión; la administración lo cancela y libera la talla.
  const transferenciaB = await transferencia(api, familiaId, 2500, `PEDIDO B ${marca}`, bancoId, hoy);
  expect((await api.rpc("admin_aplicar_pago", { p_pago: transferenciaB, p_cargo: b.cargo_id, p_importe_centavos: 2500, p_clave: randomUUID() })).error).toBeNull();
  expect((await resumen(api, pedidoB)).pago).toBe("pagado");
  expect((await api.rpc("admin_anular_pago", { p_pago: transferenciaB, p_motivo: "La transferencia no llegó al banco", p_clave: randomUUID() })).error).toBeNull();
  expect((await resumen(api, pedidoB)).revision).toBe("El pago que lo cubría se anuló: confirma la transferencia antes de entregar.");
  await admin.page.goto("/admin/tienda/pedidos?bandeja=revision");
  const tarjetaB = admin.page.getByRole("list", { name: "Pedidos" }).getByRole("listitem").filter({ hasText: b.numero_texto });
  await expect(tarjetaB).toContainText("El pago que lo cubría se anuló");
  await captura(admin.page, testInfo, "07-admin-pedidos-revision.png");
  await tarjetaB.getByRole("link").click();
  await expect(admin.page.getByRole("form", { name: "Entregar pedido" })).toHaveCount(0);
  await admin.page.getByText("Cancelar pedido", { exact: true }).first().click();
  const cancelar = admin.page.getByRole("form", { name: "Cancelar pedido" });
  await cancelar.getByLabel("Motivo").fill("La familia no completó el pago");
  await cancelar.getByRole("button", { name: "Cancelar pedido" }).click();
  await expect(admin.page.getByRole("region", { name: "Detalle" })).toContainText("Cancelado el");
  await expect(admin.page.getByRole("region", { name: "Detalle" })).toContainText("La familia no completó el pago.");
  expect((await resumen(api, pedidoB)).estado).toBe("cancelado");
  expect((await api.from("cargos").select("anulado_en").eq("id", b.cargo_id).single()).data!.anulado_en).not.toBeNull();
  expect((await api.rpc("disponible_variante", { p_variante: variantes["Talla M"] })).data).toBe(1);

  // 7. Vencimiento y transferencia tardía: la reserva vencida no bloquea la
  // talla, se libera una vez y el pago que llega después queda a favor.
  const c = await familiaApi.rpc("familia_confirmar_pedido", { p_familia: familiaId, p_lineas: lineasM, p_total_centavos: 2500, p_clave: randomUUID() });
  expect(c.error).toBeNull();
  const pedidoC = (c.data as { pedido_id: string }).pedido_id;
  const resumenC = await resumen(api, pedidoC);
  expect((await servicio.from("pedidos").update({ reserva_vence_en: new Date(Date.now() - 60_000).toISOString() }).eq("id", pedidoC)).error).toBeNull();
  expect((await api.rpc("disponible_variante", { p_variante: variantes["Talla M"] })).data).toBe(1);
  await admin.page.goto("/admin/tienda/pedidos");
  const liberar = admin.page.getByRole("form", { name: "Liberar reservas vencidas" });
  await liberar.getByRole("button", { name: "Liberar reservas vencidas" }).click();
  await expect(liberar.getByRole("status")).toHaveText(/^Se liber/);
  expect((await resumen(api, pedidoC)).estado).toBe("cancelado");
  await liberar.getByRole("button", { name: "Liberar reservas vencidas" }).click();
  await expect(liberar.getByRole("status")).toHaveText("No había reservas vencidas.");
  const tardia = await transferencia(api, familiaId, 2500, `TARDIA ${marca}`, bancoId, hoy);
  const aplicarTarde = await api.rpc("admin_aplicar_pago", { p_pago: tardia, p_cargo: resumenC.cargo_id, p_importe_centavos: 2500, p_clave: randomUUID() });
  // Al liberar la reserva el cargo se anuló: el pago no se aplica y queda a favor.
  expect(aplicarTarde.error?.message).toBe("El cargo está anulado.");
  await admin.page.goto(`/admin/tienda/pedidos/${pedidoC}`);
  await expect(admin.page.getByRole("note")).toContainText("Llegó una transferencia después de liberar la reserva");
  await captura(admin.page, testInfo, "08-admin-transferencia-tardia.png");

  // 8. Con USD 25 a favor el pedido D se paga solo; la familia lo cancela y
  // el saldo vuelve a quedar a favor.
  const d = await familiaApi.rpc("familia_confirmar_pedido", { p_familia: familiaId, p_lineas: lineasM, p_total_centavos: 2500, p_clave: randomUUID() });
  expect(d.error).toBeNull();
  const pedidoD = (d.data as { pedido_id: string }).pedido_id;
  expect((await resumen(api, pedidoD)).pago).toBe("pagado");
  await fam.goto(`/familia/tienda/pedidos/${pedidoD}`);
  await expect(fam.getByRole("region", { name: "Detalle" })).toContainText("Pagado");
  const cancelarD = fam.getByRole("form", { name: "Cancelar pedido" });
  await cancelarD.getByRole("button", { name: "Cancelar pedido" }).click();
  await expect(fam.getByRole("region", { name: "Detalle" })).toContainText("Cancelado el");
  await expect(fam.getByRole("region", { name: "Detalle" })).toContainText("Lo pagado quedó como saldo a favor.");
  await captura(fam, testInfo, "09-familia-pedido-cancelado.png");
  await fam.goto("/familia/pagos");
  await expect(fam.getByLabel("Resumen de pagos")).toContainText("Saldo pendiente$0.00");
  await expect(fam.getByLabel("Resumen de pagos")).toContainText("Saldo a favor$25.00");
  const historialCargos = fam.getByRole("table", { name: "Cargos pagados y anulados" });
  const cargoPagado = historialCargos.getByRole("row").filter({ hasText: `Tienda · Pedido ${a.numero_texto}` });
  await expect(cargoPagado).toContainText("Pagado");
  await expect(cargoPagado.getByRole("link", { name: "Ver el pedido" })).toHaveAttribute("href", `/familia/tienda/pedidos/${pedidoA}`);
  await captura(fam, testInfo, "10-familia-pagos-tienda.png");

  // 9. Permisos: otra familia, el responsable y una visita.
  const ajena = await clienteCon(benitez);
  expect((await ajena.from("pedidos_resumen").select("id").eq("id", pedidoA)).data).toEqual([]);
  expect((await ajena.from("cargos").select("id").eq("id", a.cargo_id)).data).toEqual([]);
  expect((await ajena.rpc("familia_cancelar_pedido", { p_pedido: pedidoA, p_clave: randomUUID() })).error?.code).toBe("42501");
  expect((await ajena.rpc("familia_confirmar_pedido", { p_familia: familiaId, p_lineas: lineasM, p_total_centavos: 2500, p_clave: randomUUID() })).error?.code).toBe("42501");
  expect((await familiaApi.rpc("admin_entregar_pedido", { p_pedido: pedidoA, p_clave: randomUUID() })).error?.code).toBe("42501");
  expect((await familiaApi.rpc("admin_ajustar_existencias", { p_variante: variantes["Talla M"], p_cantidad: 5, p_motivo: "x", p_clave: randomUUID() })).error?.code).toBe("42501");
  expect((await familiaApi.from("inventario_movimientos").select("id").eq("variante_id", variantes["Talla M"])).data).toEqual([]);
  const responsable = await clienteCon(entrenador);
  expect((await responsable.from("productos").select("id").eq("id", productoId)).data).toEqual([]);
  expect((await fam.request.get("/admin/tienda")).status()).toBe(404);
  expect((await fam.request.get(`/tienda/imagen/${productoId}`)).headers()["content-type"]).toBe("image/jpeg");
  const visita = await browser.newContext();
  expect((await visita.request.get(`/tienda/imagen/${productoId}`)).status()).toBe(404);
  await visita.close();
  await representante.cerrar();

  // 10. Reporte y Excel: el pedido entregado es un cargo de tienda pagado, los
  // anulados no suman y el banco recibe solo las transferencias vigentes.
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
  const deTienda = filas("Cargos").filter((f) => f[1] === familia);
  expect(deTienda.map((f) => [f[0], f[2], f[6], f[7], f[8], f[9], f[10]])).toEqual([
    ["Tienda", `Tienda · Pedido ${a.numero_texto}`, 35, 35, 0, "Pagado", "Tienda"],
  ]);
  expect(filas("Saldos").find((f) => f[0] === familia)).toEqual([familia, 60, 35, 25, 0]);
  const saldoBanco = ((await api.rpc("saldos_cuentas")).data as { cuenta_id: string; saldo: number }[]).find((x) => x.cuenta_id === bancoId)!.saldo;
  expect(saldoBanco).toBe(6000);
  await admin.cerrar();
}
