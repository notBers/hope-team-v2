import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { formatMxn } from "../../src/shared/format-mxn";
import { registrarPagoOficina } from "./cobro";

// T022 (primera entrega): historiales de Pagos y de Caja y bancos con más de
// mil pagos ficticios de una familia propia por proyecto. Filtros y páginas en
// la base, totales de toda la consulta, regreso desde la ficha con la misma
// página y el foco en la fila.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const cantidad = 1050;

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return { url, publicable: process.env.SUPABASE_PUBLISHABLE_KEY! };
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

function restarDias(dia: string, dias: number) {
  const fecha = new Date(`${dia}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() - dias);
  return fecha.toISOString().slice(0, 10);
}

async function ingresar(browser: Browser) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill(administracion);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
  return { page, cerrar: () => contexto.close() };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

test("historiales de pagos y caja con más de mil pagos: filtros, totales, páginas y regreso", async ({ browser }, testInfo) => {
  test.setTimeout(300_000);
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"}${Date.now().toString(36)}`;
  const api = await clienteCon(administracion);
  const hoy = hoyEnQuito();

  // Una familia con 1.050 pagos validados en 30 días, medio alternado e
  // importes distintos. Cuarenta transferencias entran en un banco propio.
  const familiaId = randomUUID();
  const familia = `Familia Historial Peñaherrera ${marca}`;
  expect((await api.rpc("admin_crear_familia", { p_id: familiaId, p_nombre: familia })).error).toBeNull();
  const pagos: { i: number; id: string; importe: number; fecha: string; medio: string }[] = [];
  for (let desde = 0; desde < cantidad; desde += 50) {
    await Promise.all(
      Array.from({ length: Math.min(50, cantidad - desde) }, async (_, k) => {
        const i = desde + k;
        const pago = {
          i,
          importe: 1000 + i,
          // Desde ayer: los pagos de hoy de otros recorridos siguen en la primera página de pendientes.
          fecha: restarDias(hoy, 1 + (i % 30)),
          medio: i % 2 === 0 ? "transferencia" : "efectivo",
        };
        const r = await registrarPagoOficina(api, { familia: familiaId, centavos: pago.importe, fecha: pago.fecha, medio: pago.medio, referencia: `HIST-${marca}-${i}`, clave: randomUUID() });
        expect(r.error).toBeNull();
        pagos.push({ ...pago, id: r.data as string });
      }),
    );
  }
  const banco = `Banco Historial ${marca}`;
  const bancoId = (await api.rpc("admin_crear_cuenta_financiera", { p_nombre: banco, p_tipo: "banco" })).data as string;
  const enBanco = pagos.filter((p) => p.medio === "transferencia").slice(0, 40);
  await Promise.all(
    enBanco.map(async (p) => {
      const r = await api.rpc("admin_registrar_pago_en_cuenta", { p_pago: p.id, p_cuenta: bancoId, p_fecha: p.fecha, p_clave: randomUUID() });
      expect(r.error).toBeNull();
    }),
  );
  const totalImporte = pagos.reduce((t, p) => t + p.importe, 0);

  const admin = await ingresar(browser);
  const { page } = admin;

  // 1. Validados de la familia: total e importe de los 1.050, no de la página.
  await page.goto("/admin/pagos?estado=validado");
  const buscar = page.getByRole("search", { name: "Buscar por familia, referencia o recibo" });
  await buscar.getByLabel("Buscar por familia, referencia o recibo").fill(`penaherrera ${marca}`);
  await buscar.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(new RegExp(`estado=validado&q=penaherrera\\+${marca}$`, "i"));
  await expect(page.getByRole("status").filter({ hasText: "pagos" })).toHaveText(`1–25 de ${cantidad} pagos`);
  await expect(page.locator(".historial-total")).toHaveText(`Importe de los ${cantidad} pagos: ${formatMxn(totalImporte)}`);
  const lista = page.getByRole("list", { name: "Validados" });
  await expect(lista.getByRole("listitem")).toHaveCount(25);

  // Página 3 y vuelta desde la ficha: misma URL y foco en la fila abierta.
  await page.getByRole("navigation", { name: "Páginas de pagos" }).getByRole("link", { name: "Siguiente" }).click();
  await expect(page.getByText(`Página 2 de ${Math.ceil(cantidad / 25)}`)).toBeVisible();
  await page.getByRole("navigation", { name: "Páginas de pagos" }).getByRole("link", { name: "Siguiente" }).click();
  await expect(page.getByText(`Página 3 de ${Math.ceil(cantidad / 25)}`)).toBeVisible();
  const listado = page.url();
  const fila = lista.getByRole("listitem").nth(4);
  const enlace = fila.getByRole("link");
  const texto = (await enlace.textContent())!;
  await captura(page, testInfo, "01-admin-pagos-historial.png");
  await enlace.click();
  await expect(page).toHaveURL(/\/admin\/pagos\/[0-9a-f-]{36}\?volver=/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(texto);
  await page.getByRole("link", { name: "Volver a pagos" }).click();
  await expect(page).toHaveURL(new RegExp(`${listado.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}#pago-`));
  await expect(page.getByText(`Página 3 de ${Math.ceil(cantidad / 25)}`)).toBeVisible();
  await expect(lista.getByRole("link", { name: texto })).toBeFocused();

  // 2. Filtros combinados: efectivo de un solo día.
  const dia = restarDias(hoy, 8);
  const delDia = pagos.filter((p) => p.medio === "efectivo" && p.fecha === dia);
  await buscar.getByLabel("Medio").selectOption("efectivo");
  await buscar.getByLabel("Pagado desde").fill(dia);
  await buscar.getByLabel("Hasta").fill(dia);
  await buscar.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "pagos" })).toHaveText(
    delDia.length > 25 ? `1–25 de ${delDia.length} pagos` : `${delDia.length} pagos`,
  );
  await expect(page.locator(".historial-total")).toHaveText(
    `Importe de los ${delDia.length} pagos: ${formatMxn(delDia.reduce((t, p) => t + p.importe, 0))}`,
  );
  await captura(page, testInfo, "02-admin-pagos-filtros.png");

  // 3. Por recibo y sin coincidencias.
  const { data: conRecibo } = await api.from("pagos").select("recibo_numero").eq("id", pagos[500].id).single();
  const recibo = `R-${String(conRecibo!.recibo_numero).padStart(6, "0")}`;
  await page.goto(`/admin/pagos?estado=validado&q=${recibo}`);
  await expect(lista.getByRole("listitem")).toHaveCount(1);
  await expect(lista).toContainText(`Recibo ${recibo}`);
  await page.goto(`/admin/pagos?estado=validado&q=${marca}nada`);
  await expect(page.getByText("Ningún pago coincide con la búsqueda.")).toBeVisible();

  // 4. Desde la ficha de la familia, solo sus pagos.
  await page.goto(`/admin/familias/${familiaId}`);
  await page.getByRole("link", { name: "Pagos de la familia" }).click();
  await expect(page.getByText(`Solo pagos de ${familia}.`)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "pagos" })).toHaveText(`1–25 de ${cantidad} pagos`);

  // 5. Caja y bancos: movimientos del banco con totales y regreso a la página 2.
  await page.goto("/admin/caja-bancos");
  const filtros = page.getByRole("search", { name: "Buscar por concepto, referencia, familia o recibo" });
  await filtros.getByLabel("Cuenta").selectOption({ label: banco });
  await filtros.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "movimientos" })).toHaveText("1–25 de 40 movimientos");
  const entradas = enBanco.reduce((t, p) => t + p.importe, 0);
  const totales = page.getByLabel("Totales de los movimientos filtrados");
  await expect(totales).toContainText(`Entradas${formatMxn(entradas)}`);
  await expect(totales).toContainText(`Efecto neto${formatMxn(entradas)}`);
  await page.getByRole("navigation", { name: "Páginas de movimientos" }).getByRole("link", { name: "Siguiente" }).click();
  await expect(page.getByRole("status").filter({ hasText: "movimientos" })).toHaveText("26–40 de 40 movimientos");
  const tabla = page.getByRole("table", { name: "Movimientos de caja y banco" });
  await expect(tabla).toContainText(familia);
  await captura(page, testInfo, "03-admin-caja-historial.png");
  const movimiento = tabla.getByRole("row").nth(3).getByRole("link");
  const concepto = (await movimiento.textContent())!;
  await movimiento.click();
  await expect(page).toHaveURL(/\/admin\/caja-bancos\/movimientos\/[0-9a-f-]{36}\?volver=/);
  await page.getByRole("link", { name: "Volver a caja y bancos" }).click();
  await expect(page.getByRole("status").filter({ hasText: "movimientos" })).toHaveText("26–40 de 40 movimientos");
  await expect(tabla.getByRole("row").nth(3).getByRole("link", { name: concepto })).toBeFocused();

  // 6. Los pagos de la familia sin registrar figuran por registrar, con su total.
  await page.goto("/admin/caja-bancos");
  await expect(page.locator(".caja-nota-pendientes")).toHaveText(/^\d+ pagos por \$[\d,]+\.\d{2}, del más reciente al más antiguo\.$/);
  await admin.cerrar();
});
