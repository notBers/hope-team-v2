import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { elegirCuenta } from "./cobro";

// T020: coincidencias al registrar y validar pagos. Cada recorrido crea su
// familia ficticia con referencias propias; escritorio y móvil comparten la base.
const password = "prueba-leones-2026";
const administracionId = "d0000000-0000-4000-8000-000000000001";

function servicio() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(`${nombre}.png`), fullPage: true });
}

async function entrarAdministracion(page: Page) {
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill("administracion@ejemplo.test");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
}

async function familiaFicticia(nombre: string) {
  const db = servicio();
  const id = randomUUID();
  expect((await db.from("familias").insert({ id, nombre })).error).toBeNull();
  return { db, id };
}

// Pago de oficina desde la pantalla de cobro de la familia (T027). La familia
// no tiene cargos: todo queda como saldo a favor.
async function registrar(page: Page, datos: { familia: string; importe: string; medio?: string; referencia?: string }) {
  await page.goto(`/admin/pagos/cobrar?familia=${datos.familia}`);
  const formulario = page.getByRole("form", { name: "Registrar pago" });
  await formulario.getByLabel("Importe recibido (USD)").fill(datos.importe);
  await formulario.getByLabel("Cómo pagó").selectOption(datos.medio ?? "transferencia");
  await formulario.getByLabel("Referencia (opcional)").fill(datos.referencia ?? "");
  await formulario.getByLabel("Saldo a favor").fill(datos.importe);
  await elegirCuenta(formulario);
  await formulario.getByRole("button", { name: /^Registrar/ }).click();
  return formulario;
}

const registrado = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Pago registrado y aplicado." })).toBeVisible();

async function pagosDe(db: ReturnType<typeof servicio>, familia: string) {
  const { data, error } = await db.from("pagos").select("id, estado, referencia").eq("familia_id", familia).order("registrado_en");
  expect(error).toBeNull();
  return data!;
}

test("conciliación: el mismo abono con otra clave se detiene y uno distinto se confirma con motivo", async ({ page }, testInfo) => {
  const marca = `${testInfo.project.name === "móvil" ? "M" : "E"}${Date.now().toString(36).toUpperCase()}`;
  const nombre = `Familia Conciliación ${marca}`;
  const { db, id } = await familiaFicticia(nombre);
  await entrarAdministracion(page);

  // Primer registro: sin coincidencias.
  let formulario = await registrar(page, { familia: id, importe: "60", referencia: `TRF-${marca}` });
  await registrado(page);
  expect(await pagosDe(db, id)).toHaveLength(1);

  // El mismo abono vuelto a escribir con otro formato de referencia.
  formulario = await registrar(page, { familia: id, importe: "60.00", referencia: `trf ${marca.toLowerCase()}` });
  await expect(formulario.getByRole("alert")).toHaveText("Hay un pago parecido de esta familia. Revisa si es el mismo abono antes de continuar.");
  const aviso = formulario.getByRole("group", { name: "Pago parecido ya registrado" });
  await expect(aviso.getByRole("listitem")).toHaveCount(1);
  await expect(aviso.getByRole("listitem")).toContainText(`TRF-${marca}`);
  await expect(aviso.getByRole("listitem")).toContainText("Misma referencia e importe");
  await expect(aviso.getByRole("listitem")).toContainText("Validado");
  expect(await pagosDe(db, id)).toHaveLength(1);
  await aviso.scrollIntoViewIfNeeded();
  await captura(page, testInfo, "01-aviso-coincidencia");

  // Sin motivo sigue detenido; los datos escritos se conservan.
  await formulario.getByRole("button", { name: /^Registrar/ }).click();
  await expect(formulario.getByRole("alert")).toContainText("Hay un pago parecido");
  await expect(formulario.getByLabel("Referencia (opcional)")).toHaveValue(`trf ${marca.toLowerCase()}`);
  expect(await pagosDe(db, id)).toHaveLength(1);

  // Con motivo se registra como pago distinto.
  const motivo = "El banco repitió la referencia en dos transferencias del mismo representante.";
  await aviso.getByLabel("Motivo para registrarlo como pago distinto").fill(motivo);
  await formulario.getByRole("button", { name: /^Registrar/ }).click();
  await registrado(page);
  await expect(page.getByRole("group", { name: /Pagos? parecidos? ya registrados?/ })).toHaveCount(0);
  const pagos = await pagosDe(db, id);
  expect(pagos).toHaveLength(2);

  // Un pago genuino con datos parecidos (otra referencia) no pide nada.
  formulario = await registrar(page, { familia: id, importe: "60", referencia: `TRF-${marca}-2` });
  await registrado(page);
  expect(await pagosDe(db, id)).toHaveLength(3);

  // La ficha del pago confirmado enseña el motivo y enlaza el pago comparado.
  await page.goto(`/admin/pagos/${pagos[1].id}`);
  await expect(page.getByText("Confirmado como pago distinto:")).toBeVisible();
  await expect(page.getByText(motivo)).toBeVisible();
  await page.getByRole("link", { name: "el pago parecido" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/pagos/${pagos[0].id}$`));
  await page.goBack();
  await captura(page, testInfo, "02-pago-confirmado");
});

test("conciliación: un comprobante de un abono ya registrado pide confirmación o corrección, y el informe lo muestra", async ({ page }, testInfo) => {
  const marca = `${testInfo.project.name === "móvil" ? "M" : "E"}${Date.now().toString(36).toUpperCase()}`;
  const nombre = `Familia Comprobante ${marca}`;
  const { db, id } = await familiaFicticia(nombre);
  const hoy = hoyEnQuito();
  const usuario = await db.auth.admin.createUser({ email: `conciliacion-${randomUUID()}@ejemplo.test`, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const representante = usuario.data.user!.id;
  expect((await db.from("familia_miembros").insert({ familia_id: id, user_id: representante })).error).toBeNull();

  await entrarAdministracion(page);
  await registrar(page, { familia: id, importe: "45", referencia: `DEP ${marca}` });
  await registrado(page);

  // La familia envió el comprobante del mismo depósito; dos más son históricos.
  const comprobante = randomUUID();
  const comun = {
    familia_id: id,
    origen: "familia",
    medio: "transferencia",
    estado: "en_revision",
    nombre_original: "deposito.pdf",
    tipo_mime: "application/pdf",
    tamano_bytes: 1000,
    registrado_por: representante,
  };
  expect(
    (
      await db.from("pagos").insert({
        ...comun,
        id: comprobante,
        importe_declarado_centavos: 4500,
        fecha_pago: hoy,
        referencia: `dep-${marca}`,
        ruta: `${id}/${comprobante}.pdf`,
        huella_archivo: "e".repeat(64),
        clave_operacion: randomUUID(),
      })
    ).error,
  ).toBeNull();

  await page.goto("/admin/pagos?estado=en_revision");
  const fila = page.getByRole("list", { name: "Por revisar" }).getByRole("listitem").filter({ hasText: nombre });
  await expect(fila.getByText("Posible repetido")).toBeVisible();
  await fila.getByRole("link").click();
  // Comprobante antiguo, sin reparto: la familia no tiene cargos y todo iría a saldo.
  const validar = page.getByRole("form", { name: "Revisar comprobante" });
  await expect(validar).toContainText("La familia no indicó qué paga");
  await validar.getByLabel("Saldo a favor").fill("45");
  await elegirCuenta(validar);
  await validar.getByRole("button", { name: "Validar y aplicar USD 45.00" }).click();
  await expect(validar.getByRole("alert")).toContainText("Hay un pago parecido");
  await expect(validar.getByRole("group", { name: "Pago parecido ya registrado" }).getByRole("listitem")).toContainText(`DEP ${marca}`);
  await captura(page, testInfo, "03-validacion-detenida");

  // La administración lo devuelve como ya registrado: no hay segundo recibo.
  await page.getByText("Pedir corrección a la familia").click();
  const observar = page.getByRole("form", { name: "Pedir corrección del pago" });
  await observar.getByLabel("Qué debe corregir la familia").fill("Este depósito ya está registrado con su recibo.");
  await observar.getByRole("button", { name: "Pedir corrección" }).click();
  await expect(page.getByText("Corrección pedida:")).toBeVisible();
  const estados = (await pagosDe(db, id)).map((p) => p.estado).sort();
  expect(estados).toEqual(["observado", "validado"]);

  // Duplicado histórico, anterior a la regla: el informe lo muestra sin cambiarlo.
  expect(
    (
      await db.from("pagos").insert({
        familia_id: id,
        origen: "administracion",
        medio: "transferencia",
        importe_declarado_centavos: 4500,
        importe_centavos: 4500,
        fecha_pago: hoy,
        referencia: `DEP.${marca}`,
        estado: "validado",
        registrado_por: administracionId,
        revisado_por: administracionId,
        revisado_en: new Date().toISOString(),
        // Número alto fuera del contador: no choca con los recibos reales de la prueba.
        recibo_numero: 900_000_000 + Math.floor(Math.random() * 99_999_999),
        clave_operacion: randomUUID(),
      })
    ).error,
  ).toBeNull();
  await page.goto("/admin/pagos?estado=repetidos");
  await expect(page.getByRole("navigation", { name: "Estado de los pagos" }).getByRole("link", { name: /Posibles repetidos/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const sinRevisar = page.getByRole("region", { name: "Sin revisar" });
  const par = sinRevisar.getByRole("listitem").filter({ hasText: nombre });
  await expect(par).toHaveCount(1);
  await expect(par).toContainText("Misma referencia e importe");
  await expect(par.getByRole("link")).toHaveCount(2);
  await par.scrollIntoViewIfNeeded();
  await captura(page, testInfo, "04-informe-repetidos");
  expect(await pagosDe(db, id)).toHaveLength(3);

  // La familia ve su pago y su corrección, nunca los motivos internos.
  const familia = await page.context().browser()!.newContext();
  const vista = await familia.newPage();
  await vista.goto("/acceso");
  await vista.getByLabel("Correo electrónico").fill(usuario.data.user!.email!);
  await vista.getByLabel("Contraseña").fill(password);
  await vista.getByRole("button", { name: "Ingresar" }).click();
  await expect(vista).toHaveURL(/\/familia\/inicio$/);
  await vista.goto("/portal/pagos");
  await expect(vista.getByText("Este depósito ya está registrado con su recibo.")).toBeVisible();
  await expect(vista.getByText(/repetido|parecido|Confirmado como pago distinto/i)).toHaveCount(0);
  await vista.goto("/admin/pagos?estado=repetidos");
  await expect(vista.getByRole("region", { name: "Sin revisar" })).toHaveCount(0);
  await expect(vista.getByText(nombre)).toHaveCount(0);
  await familia.close();
});
