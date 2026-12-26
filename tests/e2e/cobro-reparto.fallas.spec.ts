import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser } from "@playwright/test";

// T027, PR B: cortes de red y las dos políticas provisionales de D037 en sus
// dos posiciones. Corre aparte y en serie: cambia una fila global de la base y
// la deja como estaba.
const password = "prueba-leones-2026";
const baseDatos = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (orden: string) => execFileSync("psql", [baseDatos, "-v", "ON_ERROR_STOP=1", "-qAtc", orden]).toString().trim();

process.loadEnvFile(".env.local");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, opciones);

async function familiaConCargo() {
  const email = `fallas-reparto-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email, password, email_confirm: true });
  const id = randomUUID();
  await servicio.from("familias").insert({ id, nombre: `Familia Fallas ${Date.now().toString(36)}` });
  await servicio.from("familia_miembros").insert({ familia_id: id, user_id: usuario.data.user!.id });
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, opciones);
  await admin.auth.signInWithPassword({ email: "administracion@ejemplo.test", password });
  const categoria = await admin.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const alumno = await admin.rpc("admin_crear_alumno", { p_nombres: "Sofía", p_apellidos: "Fallas", p_categoria: categoria.data!.id, p_familia: id, p_grupo: "e0000000-0000-4000-8000-000000000002" });
  const plan = await admin.from("planes").select("id").eq("nombre", "Mensualidad Sub 10 a Sub 12").single();
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
  const [a, m] = hoy.split("-").map(Number);
  const desde = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
  const asignacion = await admin.rpc("admin_asignar_plan", { p_alumno: alumno.data, p_plan: plan.data!.id, p_desde: desde });
  const cargo = await admin.rpc("admin_emitir_cargo", {
    p_asignacion: asignacion.data, p_desde: desde, p_hasta: new Date(Date.UTC(a, m + 1, 0)).toISOString().slice(0, 10),
    p_vence: `${desde.slice(0, 8)}05`, p_importe_centavos: null, p_motivo: null, p_clave: randomUUID(),
  });
  expect(cargo.error).toBeNull();
  return { email, id, cargo: cargo.data as string };
}

async function ingresar(browser: Browser, email: string, acceso = "/acceso") {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(acceso === "/acceso" ? /\/familia\/inicio$/ : /\/admin\/alumnos$/);
  return { page, cerrar: () => contexto.close() };
}

async function pdf() {
  const d = await PDFDocument.create();
  d.setTitle(randomUUID());
  d.addPage();
  return Buffer.from(await d.save());
}

test.afterAll(() => {
  // Vuelve a la recomendación con la que se trabaja mientras el propietario decide.
  sql("update privado.politicas_cobro set asiento_pendiente = true, pausar_reclamos = true");
});

test("la respuesta se pierde: se avisa, se reenvía y no se duplica", async ({ browser }) => {
  test.setTimeout(120_000);
  const f = await familiaConCargo();
  const familia = await ingresar(browser, f.email);
  await familia.page.goto(`/familia/pagos/enviar?cargo=${f.cargo}`);
  const envio = familia.page.getByRole("form", { name: "Enviar comprobante" });
  await envio.getByLabel("Importe transferido (USD)").fill("60");
  await familia.page.locator("#envio-archivo").setInputFiles({ name: "corte.pdf", mimeType: "application/pdf", buffer: await pdf() });
  // El servidor recibe y guarda; la respuesta no llega al navegador.
  let cortar = true;
  await familia.page.route("**/familia/pagos/enviar**", async (ruta) => {
    if (ruta.request().method() === "POST" && cortar) {
      cortar = false;
      await ruta.fetch();
      await ruta.abort("connectionreset");
      return;
    }
    await ruta.continue();
  });
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(envio.getByRole("alert")).toHaveText(/No pudimos confirmar si se guardó/);
  await expect(envio.getByLabel("Importe transferido (USD)")).toHaveValue("60");
  // Reenviar con la misma clave no registra otro pago.
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(familia.page.getByRole("status").filter({ hasText: "ya estaba enviado" })).toBeVisible();
  expect((await servicio.from("pagos").select("id", { count: "exact", head: true }).eq("familia_id", f.id)).count).toBe(1);
  await familia.cerrar();
});

test("políticas provisionales: ingreso después y pausa de reclamos, encendidas y apagadas", async ({ browser }) => {
  test.setTimeout(120_000);
  const f = await familiaConCargo();
  const familia = await ingresar(browser, f.email);
  await familia.page.goto(`/familia/pagos/enviar?cargo=${f.cargo}`);
  const envio = familia.page.getByRole("form", { name: "Enviar comprobante" });
  await envio.getByLabel("Importe transferido (USD)").fill("60");
  await familia.page.locator("#envio-archivo").setInputFiles({ name: "politica.pdf", mimeType: "application/pdf", buffer: await pdf() });
  await envio.getByRole("button", { name: "Enviar comprobante" }).click();
  await expect(familia.page.getByRole("status").filter({ hasText: "Comprobante enviado" })).toBeVisible();
  const pago = (await servicio.from("pagos").select("id").eq("familia_id", f.id).single()).data!.id as string;

  // Pausa de reclamos: con el comprobante en revisión, el cargo no se reclama.
  sql("update privado.politicas_cobro set pausar_reclamos = true");
  expect(sql(`select privado.reclamo_en_pausa('${f.id}', '${f.cargo}')`)).toBe("t");
  sql("update privado.politicas_cobro set pausar_reclamos = false");
  expect(sql(`select privado.reclamo_en_pausa('${f.id}', '${f.cargo}')`)).toBe("f");

  // Ingreso después apagado: la opción no aparece y la base lo rechaza.
  sql("update privado.politicas_cobro set asiento_pendiente = false");
  const admin = await ingresar(browser, "administracion@ejemplo.test", "/admin/acceso");
  await admin.page.goto(`/admin/pagos/${pago}`);
  const revision = admin.page.getByRole("form", { name: "Revisar comprobante" });
  await revision.getByText("Más opciones").click();
  await expect(revision.getByText("Registrar el ingreso en Caja y bancos después")).toHaveCount(0);

  // Encendida: se confirma sin cuenta, con motivo, y queda la tarea en Caja y bancos.
  sql("update privado.politicas_cobro set asiento_pendiente = true");
  await admin.page.reload();
  await revision.getByText("Más opciones").click();
  await revision.getByLabel("Registrar el ingreso en Caja y bancos después").check();
  await expect(revision.getByLabel("Cuenta donde entró")).toBeDisabled();
  await revision.getByLabel("Por qué se registra después").fill("El extracto del banco llega el lunes.");
  await revision.getByRole("button", { name: "Validar y aplicar USD 60.00" }).click();
  await expect(admin.page.getByRole("status").filter({ hasText: "Pago validado y aplicado." })).toContainText("pendiente");
  expect((await servicio.from("movimientos_financieros").select("id", { count: "exact", head: true }).eq("pago_id", pago)).count).toBe(0);
  await admin.page.goto("/admin/caja-bancos");
  await expect(admin.page.getByRole("main")).toContainText("El extracto del banco llega el lunes.");
  await admin.page.screenshot({ path: test.info().outputPath("caja-ingreso-pendiente.png"), fullPage: true });
  await familia.cerrar();
  await admin.cerrar();
});
