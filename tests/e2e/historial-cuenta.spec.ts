import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { formatUsd } from "../../src/shared/format-usd";
import { registrarPagoOficina } from "./cobro";

// T022 (segunda entrega, D032): historial de la cuenta familiar y de la ficha
// del alumno con «Cargar más». Una familia propia por proyecto con dos alumnos,
// 56 pagos resueltos en tres años (uno anulado), 55 cargos pagados o anulados,
// cargos por pagar y un comprobante en revisión. Datos ficticios.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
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

// Mes n contado desde enero de 2023.
function mes(n: number) {
  const fecha = new Date(Date.UTC(2023, n, 1));
  const fin = new Date(Date.UTC(2023, n + 1, 0));
  return { desde: fecha.toISOString().slice(0, 10), hasta: fin.toISOString().slice(0, 10), pago: fecha.toISOString().slice(0, 8) + "03" };
}

test("historial de la cuenta familiar y de la ficha del alumno con cargar más", async ({ browser }, testInfo) => {
  test.setTimeout(300_000);
  const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const api = await clienteCon(administracion);
  const adminId = (await api.auth.getUser()).data.user!.id;

  // Familia, representante y dos alumnos con plan desde enero de 2023.
  const correo = `historial-${randomUUID()}@ejemplo.test`;
  const usuario = await servicio.auth.admin.createUser({ email: correo, password, email_confirm: true });
  expect(usuario.error).toBeNull();
  const familiaId = randomUUID();
  expect((await api.rpc("admin_crear_familia", { p_id: familiaId, p_nombre: `Familia Historial Cuenta ${marca}` })).error).toBeNull();
  expect((await servicio.from("familia_miembros").insert({ familia_id: familiaId, user_id: usuario.data.user!.id })).error).toBeNull();
  const categoria = await api.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const plan = await api.from("planes").select("id, nombre").eq("nombre", "Mensualidad Sub 10 a Sub 12").single();
  const alumnos: Record<string, { id: string; matricula: string; asignacion: string }> = {};
  for (const nombre of ["Ana", "Bruno"]) {
    const alta = await api.rpc("admin_crear_alumno", {
      p_nombres: `${nombre} ${marca}`,
      p_apellidos: "Historial",
      p_categoria: categoria.data!.id,
      p_familia: familiaId,
      p_grupo: "e0000000-0000-4000-8000-000000000002",
    });
    expect(alta.error).toBeNull();
    expect((await api.rpc("admin_asignar_plan", { p_alumno: alta.data, p_plan: plan.data!.id, p_desde: "2023-01-01" })).error).toBeNull();
    const asignacion = await servicio
      .from("matricula_planes")
      .select("id, matricula_id, matriculas!inner(alumno_id)")
      .eq("matriculas.alumno_id", alta.data as string)
      .single();
    expect(asignacion.error).toBeNull();
    alumnos[nombre] = { id: alta.data as string, matricula: asignacion.data!.matricula_id, asignacion: asignacion.data!.id };
  }

  // Ana: 40 meses pagados. Bruno: 15 meses pagados y 2 por pagar. Cada mes
  // pagado tiene su pago validado, con importes distintos.
  const meses = [
    ...Array.from({ length: 40 }, (_, n) => ({ alumno: "Ana", n })),
    ...Array.from({ length: 17 }, (_, n) => ({ alumno: "Bruno", n: n + 20 })),
  ];
  const cargos = meses.map(({ alumno, n }, i) => ({
    id: randomUUID(),
    alumno,
    n,
    importe: 6000 + i,
    pagado: !(alumno === "Bruno" && n >= 35),
  }));
  // Los pagos se registran antes de que existan los cargos: así ninguno se aplica solo.
  const pagos: { id: string; fecha: string; importe: number; cargo: string }[] = [];
  for (const c of cargos.filter((x) => x.pagado)) {
    const r = await registrarPagoOficina(api, { familia: familiaId, centavos: c.importe, fecha: mes(c.n).pago, medio: "transferencia", referencia: `HC-${marca}-${c.alumno}-${c.n}`, clave: randomUUID() });
    expect(r.error).toBeNull();
    pagos.push({ id: r.data as string, fecha: mes(c.n).pago, importe: c.importe, cargo: c.id });
  }
  const { error: errorCargos } = await servicio.from("cargos").insert(
    cargos.map((c) => ({
      id: c.id,
      matricula_id: alumnos[c.alumno].matricula,
      alumno_id: alumnos[c.alumno].id,
      asignacion_id: alumnos[c.alumno].asignacion,
      plan_id: plan.data!.id,
      plan_nombre: plan.data!.nombre,
      periodo_desde: mes(c.n).desde,
      periodo_hasta: mes(c.n).hasta,
      vence_el: mes(c.n).desde.slice(0, 8) + "05",
      modo: "manual",
      motivo_importe: "Dato ficticio",
      importe_centavos: c.importe,
      emitido_por: adminId,
      clave_operacion: randomUUID(),
    })),
  );
  expect(errorCargos).toBeNull();
  const { error: errorAplicaciones } = await servicio
    .from("aplicaciones_pago")
    .insert(pagos.map((p) => ({ pago_id: p.id, cargo_id: p.cargo, importe_centavos: p.importe, creado_por: adminId, clave_operacion: randomUUID() })));
  expect(errorAplicaciones).toBeNull();
  // Un pago de Ana validado por error se anula: su cargo vuelve a estar por pagar.
  const anulado = pagos[5];
  expect((await api.rpc("admin_anular_pago", { p_pago: anulado.id, p_motivo: "Transferencia de otra familia", p_clave: randomUUID() })).error).toBeNull();
  // Un comprobante más espera revisión.
  expect(
    (
      await servicio.from("pagos").insert({
        familia_id: familiaId,
        origen: "administracion",
        medio: "transferencia",
        importe_declarado_centavos: 4321,
        fecha_pago: "2026-12-01",
        estado: "en_revision",
        registrado_por: adminId,
        clave_operacion: randomUUID(),
      })
    ).error,
  ).toBeNull();

  const resueltos = [...pagos].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));
  const validado = pagos.filter((p) => p !== anulado).reduce((t, p) => t + p.importe, 0);

  // 1. La familia: pendientes completos, historial por tramos y totales de todo.
  const familia = await ingresar(browser, correo, "/acceso", /\/familia\/inicio$/);
  const page = familia.page;
  await page.goto("/familia/pagos");
  await expect(page.getByRole("list", { name: "Comprobantes en revisión" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("table", { name: `Cargos por pagar de Bruno ${marca} Historial` }).getByRole("row")).toHaveCount(3);
  await expect(page.getByRole("table", { name: `Cargos por pagar de Ana ${marca} Historial` }).getByRole("row")).toHaveCount(2);
  const listaPagos = page.getByRole("list", { name: "Pagos validados y anulados" });
  await expect(listaPagos.getByRole("listitem")).toHaveCount(20);
  await expect(page.getByText(`20 de ${pagos.length} pagos`)).toBeVisible();
  await expect(page.locator(".historial-total")).toHaveText(`Validado: ${formatUsd(validado)}`);
  const tablaCargos = page.getByRole("table", { name: "Cargos pagados y anulados" });
  await expect(tablaCargos.getByRole("row")).toHaveCount(21);
  await expect(page.getByText("20 de 54 cargos")).toBeVisible();
  await captura(page, testInfo, "01-familia-historial.png");

  // 2. «Cargar más» trae los siguientes, deja el foco en la última fila vista y
  // la URL conserva lo cargado.
  const vigesimo = resueltos[19];
  await page.getByRole("link", { name: "Cargar más" }).first().click();
  await expect(page).toHaveURL(new RegExp(`pagos=${vigesimo.fecha}_${vigesimo.id}#pago-${vigesimo.id}$`));
  await expect(listaPagos.getByRole("listitem")).toHaveCount(40);
  await expect(page.locator(`#pago-${vigesimo.id} a`).first()).toBeFocused();
  await expect(page.getByText(`40 de ${pagos.length} pagos`)).toBeVisible();
  await page.reload();
  await expect(listaPagos.getByRole("listitem")).toHaveCount(40);
  await page.getByRole("link", { name: "Cargar más" }).first().click();
  await expect(listaPagos.getByRole("listitem")).toHaveCount(pagos.length);
  await expect(page.getByText(`${pagos.length} pagos`, { exact: true })).toBeVisible();
  expect(await listaPagos.getByRole("listitem").evaluateAll((li) => li.map((x) => x.id))).toEqual(resueltos.map((p) => `pago-${p.id}`));
  await expect(page.locator(`#pago-${anulado.id}`)).toContainText("Validación anulada");

  // 3. Filtros: año y alumno.
  const filtros = page.getByRole("form", { name: "Filtrar el historial" });
  await filtros.getByLabel("Año").selectOption("2025");
  await filtros.getByLabel("Alumno").selectOption({ label: `Bruno ${marca} Historial` });
  await filtros.getByRole("button", { name: "Ver" }).click();
  await expect(page).toHaveURL(/anio=2025/);
  const de2025 = pagos.filter((p) => p.fecha.startsWith("2025"));
  await expect(listaPagos.getByRole("listitem")).toHaveCount(20);
  await expect(page.getByText(`20 de ${de2025.length} pagos`)).toBeVisible();
  await expect(page.locator(".historial-total")).toHaveText(
    `Validado en 2025: ${formatUsd(de2025.filter((p) => p !== anulado).reduce((t, p) => t + p.importe, 0))}`,
  );
  const brunoEn2025 = cargos.filter((c) => c.alumno === "Bruno" && c.pagado && mes(c.n).desde.startsWith("2025"));
  await expect(page.getByRole("heading", { name: `Cargos pagados y anulados de Bruno ${marca} Historial en 2025` })).toBeVisible();
  await expect(tablaCargos.getByRole("row")).toHaveCount(brunoEn2025.length + 1);
  await captura(page, testInfo, "02-familia-filtros.png");

  // Un alumno ajeno en la URL se descarta.
  await page.goto(`/familia/pagos?alumno=${randomUUID()}`);
  await expect(page).toHaveURL(/\/familia\/pagos$/);
  await familia.cerrar();

  // 4. La ficha administrativa de Ana: por cobrar completo e historial por tramos,
  // conservando el regreso al listado.
  const admin = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  const ficha = `/admin/alumnos/${alumnos.Ana.id}?volver=${encodeURIComponent("/admin/alumnos?q=historial")}`;
  await admin.page.goto(ficha);
  const seccion = admin.page.getByRole("region", { name: "Cargos", exact: true });
  await expect(seccion.getByRole("table", { name: "Cargos por cobrar" }).getByRole("row")).toHaveCount(2);
  await expect(seccion.getByRole("table", { name: "Cargos pagados y anulados" }).getByRole("row")).toHaveCount(21);
  await expect(seccion.getByText("20 de 39 cargos")).toBeVisible();
  await seccion.getByRole("link", { name: "Cargar más" }).click();
  await expect(admin.page).toHaveURL(/volver=.*cargos=/);
  await expect(seccion.getByRole("table", { name: "Cargos pagados y anulados" }).getByRole("row")).toHaveCount(40);
  await expect(seccion.getByText("39 de 39 cargos")).toHaveCount(0);
  await expect(seccion.getByText("39 cargos", { exact: true })).toBeVisible();
  await expect(admin.page.getByRole("link", { name: "Volver a alumnos" })).toHaveAttribute("href", "/admin/alumnos?q=historial");
  await captura(admin.page, testInfo, "03-admin-ficha-cargos.png");
  await admin.cerrar();
});
