import { COMERCIAL, EQUIPO, archivoMuestra, esperarNoExiste, expect, familiaDe, formatMxn, pendiente, sql, test } from "./ayudas";
import type { Page } from "@playwright/test";

const cuenta = (page: Page, nombre: string) => page.getByRole("article", { name: nombre });

// El importe se escribe, se marca un cargo que no esté ya en otro comprobante y se envía con archivo.
async function enviarComprobante(page: Page, area: string, archivo: string) {
  await page.goto(`/portal/pagos/enviar?area=${area}`);
  const formulario = page.getByRole("form", { name: "Enviar comprobante" });
  const libre = page.locator(".reparto-item").filter({ hasNotText: "ya enviaste" }).first();
  await formulario.getByRole("radio", { name: /^Elijo qué pago/ }).check();
  const faltan = (await libre.locator(".reparto-detalle").textContent())!.match(/faltan \$([\d,]+\.\d{2})/)![1].replaceAll(",", "");
  await formulario.getByLabel("Importe transferido").fill(faltan);
  await libre.getByRole("checkbox").check();
  await formulario.locator('input[type="file"]').setInputFiles(archivoMuestra(archivo));
  await formulario.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(page.getByRole("heading", { name: "Listo" })).toBeVisible();
  return Math.round(Number(faltan) * 100);
}

const enviados = (familia: string, area: string, centavos: number) =>
  Number(sql(`select count(*) from public.pagos where familia_id = '${familia}' and area_id = '${area}' and estado = 'en_revision' and importe_declarado_centavos = ${centavos}`));

test.describe("Rider", () => {
  test("ve sus dos cuentas separadas con los importes de cada una", async ({ como }) => {
    const page = await como("ximena");
    const id = familiaDe("Ximena Carrasco");
    await page.goto("/portal/pagos");
    for (const [nombre, area] of [["Equipo · Tata", EQUIPO], ["Tienda y taller · Ursu", COMERCIAL]]) {
      await expect(cuenta(page, nombre).locator(".cuentas-monto")).toHaveText(formatMxn(pendiente(id, area)));
    }
    // El voucher 1003 vale $1,660.00 y está pagado a la mitad.
    await expect(cuenta(page, "Tienda y taller · Ursu")).toContainText("$830.00");
    await expect(cuenta(page, "Equipo · Tata")).not.toContainText("Voucher");
    // No hay una cifra que sume las dos cuentas.
    await expect(page.getByRole("main")).not.toContainText(formatMxn(pendiente(id, EQUIPO) + pendiente(id, COMERCIAL)));
  });

  test("envía un comprobante a Tata", async ({ como }) => {
    const page = await como("familia");
    const id = familiaDe("Familia Ibarra Luna");
    const centavos = await enviarComprobante(page, EQUIPO, "comprobante-1.jpg");
    expect(enviados(id, EQUIPO, centavos)).toBe(1);
    await page.goto("/portal/pagos");
    await expect(page.getByRole("list", { name: "Comprobantes en revisión" })).toContainText(formatMxn(centavos));
  });

  test("aprueba un presupuesto y envía a Ursu el comprobante de ese cargo", async ({ como }) => {
    const page = await como("familia");
    const id = familiaDe("Familia Ibarra Luna");
    const antes = pendiente(id, COMERCIAL);
    await page.goto("/portal/taller");
    await page.getByRole("link", { name: /Ajuste de cambios y frenos/ }).click();
    await page.getByRole("button", { name: "Aprobar · $1,180.00" }).click();
    await expect(page.getByRole("region", { name: "Presupuesto", exact: true })).toContainText("Aprobado");
    expect(pendiente(id, COMERCIAL)).toBe(antes + 118000);

    const centavos = await enviarComprobante(page, COMERCIAL, "comprobante-2.jpg");
    expect(centavos).toBe(118000);
    expect(enviados(id, COMERCIAL, centavos)).toBe(1);
  });

  test("pide taller con una foto", async ({ como }) => {
    const page = await como("familia");
    await page.goto("/portal/taller/nuevo");
    await page.getByRole("radio", { name: /Norco Storm 20/ }).check();
    await page.getByLabel("¿Qué necesita?").fill("Ajuste de dirección e2e");
    await page.getByLabel("Cuéntanos qué le pasa").fill("El manubrio tiene juego al frenar.");
    await page.getByLabel(/^Fotos/).setInputFiles(archivoMuestra("taller-1.jpg"));
    await page.getByRole("button", { name: "Pedir servicio" }).click();
    await expect(page).toHaveURL(/\/portal\/taller\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: "Ajuste de dirección e2e" })).toBeVisible();
    const foto = page.getByRole("region", { name: "Fotos" }).getByRole("img");
    await expect(foto).toHaveCount(1);
    await expect.poll(() => foto.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  });

  test("compra en la tienda", async ({ como }) => {
    const page = await como("familia");
    const id = familiaDe("Familia Ibarra Luna");
    const antes = pendiente(id, COMERCIAL);
    await page.goto("/portal/tienda");
    await page.getByRole("link", { name: /Multiherramienta de 18 funciones/ }).click();
    await page.getByRole("button", { name: "Agregar al carrito" }).click();
    await page.getByRole("link", { name: "Ver carrito" }).click();
    await expect(page.getByRole("complementary", { name: "Resumen del carrito" })).toContainText("$640.00");
    await page.getByRole("link", { name: "Revisar pedido" }).click();
    await page.getByRole("button", { name: "Confirmar pedido" }).click();
    await expect(page).toHaveURL(/\/portal\/tienda\/pedidos\/[0-9a-f-]{36}/);
    expect(pendiente(id, COMERCIAL)).toBe(antes + 64000);
  });

  const pedirServicio = async (page: Page, servicio: string) => {
    await page.goto("/portal/servicios");
    const tarjeta = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: servicio, exact: true }) }).first();
    await tarjeta.getByText("Solicitar", { exact: true }).click();
    await tarjeta.getByRole("button", { name: "Enviar solicitud" }).click();
    return tarjeta;
  };

  test("solicita un servicio y se carga a la cuenta de su área", async ({ como }) => {
    const page = await como("familia");
    const id = familiaDe("Familia Ibarra Luna");
    const antes = { equipo: pendiente(id, EQUIPO), comercial: pendiente(id, COMERCIAL) };
    await pedirServicio(page, "Lavado y lubricado");
    await expect(page.getByRole("region", { name: "Mis solicitudes" })).toContainText("Lavado y lubricado");
    expect(pendiente(id, COMERCIAL)).toBe(antes.comercial + 22000);
    expect(pendiente(id, EQUIPO)).toBe(antes.equipo);
  });

  test("con adeudo vencido en el equipo, el equipo no le agrega cargos", async ({ como }) => {
    const page = await como("zamora");
    const id = familiaDe("Familia Zamora Gil");
    // Los primeros días del mes las mensualidades de muestra todavía no vencen: un cargo pasa al año anterior.
    sql(`update public.cargos set periodo_desde = periodo_desde - 365, periodo_hasta = periodo_hasta - 365, vence_el = vence_el - 365
      where id in (select cargo_id from privado.estado_destinos('${id}', '${EQUIPO}', null, null) where estado = 'vigente')`);
    const antes = pendiente(id, EQUIPO);
    const tarjeta = await pedirServicio(page, "Comida de ruta");
    await expect(tarjeta.getByRole("alert")).toContainText("adeudo vencido");
    expect(pendiente(id, EQUIPO)).toBe(antes);
  });

  test("solo ve lo suyo", async ({ como }) => {
    const page = await como("familia");
    const ajena = familiaDe("Ximena Carrasco");
    const uno = (consulta: string) => sql(`${consulta} where familia_id = '${ajena}' limit 1`);
    for (const ruta of ["/portal/inicio", "/portal/pagos", "/portal/taller", "/portal/tienda/pedidos", "/portal/alumnos"]) {
      await page.goto(ruta);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("main"), ruta).not.toContainText("Ximena");
    }
    await esperarNoExiste(page, `/portal/taller/${uno("select id from public.vouchers")}`);
    await esperarNoExiste(page, `/portal/tienda/pedidos/${uno("select id from public.pedidos")}`);
    await page.goto(`/portal/alumnos/${uno("select alumno_id from public.familia_alumnos")}`);
    await expect(page.getByRole("heading", { level: 1, name: "Alumno no disponible" })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("Ximena");
    const pago = sql(`select id from public.pagos where familia_id = '${ajena}' and ruta is not null limit 1`);
    const recibo = sql(`select id from public.pagos where familia_id = '${ajena}' and recibo_numero is not null limit 1`);
    const foto = sql(`select f.id from public.voucher_fotos f join public.vouchers v on v.id = f.voucher_id where v.familia_id = '${ajena}' limit 1`);
    for (const ruta of [`/comprobantes/${pago}`, `/recibos/${recibo}`, `/taller/foto/${foto}`]) {
      expect((await page.request.get(ruta)).status(), ruta).toBe(404);
    }
  });
});
