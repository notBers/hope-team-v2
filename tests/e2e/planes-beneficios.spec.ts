import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { irA } from "./navegar";

// T005: planes, tarifas y beneficios con datos sintéticos de supabase/seed.sql.
// No se emite ningún cargo.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const carrera = "familia.carrera@ejemplo.test";

// Escritorio y móvil comparten la base: cada recorrido usa nombres propios.
function sufijo(testInfo: TestInfo) {
  const proyecto = testInfo.project.name === "móvil" ? "Movil" : "Escritorio";
  return `${proyecto} ${Date.now().toString(36)}`;
}

function diaEnQuito(desplazamiento: number) {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
  const fecha = new Date(`${hoy}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + desplazamiento);
  return fecha.toISOString().slice(0, 10);
}

function diaVisible(dia: string) {
  return new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${dia}T00:00:00Z`));
}

async function ingresarAdministracion(page: Page) {
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill(administracion);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
}

async function familia(browser: Browser, email: string) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  return { page, cerrar: () => contexto.close() };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

test("la administración programa una tarifa futura, asigna un beneficio y lo ve en el historial", async ({ page, browser }, testInfo) => {
  const marca = sufijo(testInfo);
  const servicio = `Uniforme ${marca}`;
  const nombres = `Valentina ${marca}`;
  const futura = diaEnQuito(30);
  await ingresarAdministracion(page);

  // Planes iniciales editables con sus importes.
  await irA(page, "Administración", "Planes");
  await expect(page.getByRole("heading", { name: "Planes y tarifas" })).toBeVisible();
  const mensualidad = page.getByRole("region", { name: "Mensualidad Sub 10 a Sub 12", exact: true });
  await expect(mensualidad).toContainText("Tarifa vigente $60.00");
  await expect(page.getByRole("region", { name: "Mensualidad Sub 13 a Sub 17", exact: true })).toContainText("$90.00");
  await expect(page.getByRole("region", { name: "Bus", exact: true })).toContainText("$20.00");
  await expect(page.getByRole("list", { name: "Reglas pendientes" })).toBeVisible();

  // Plan nuevo y tarifa futura: hoy no rige.
  const nuevoPlan = page.getByRole("form", { name: "Nuevo plan" });
  await nuevoPlan.getByLabel("Nombre").fill(servicio);
  await nuevoPlan.getByLabel("Tipo").selectOption({ label: "Servicio adicional" });
  await nuevoPlan.getByLabel("Periodicidad").selectOption({ label: "Pago único" });
  await nuevoPlan.getByRole("button", { name: "Crear plan" }).click();
  const tarjeta = page.getByRole("region", { name: servicio, exact: true });
  await expect(tarjeta).toContainText("Sin tarifa vigente");

  const tarifa = page.getByRole("form", { name: `Nueva tarifa de ${servicio}` });
  await tarifa.getByLabel("Importe en USD").fill("25,5");
  await tarifa.getByLabel("Desde").fill(diaEnQuito(-1));
  await tarifa.getByRole("button", { name: "Programar tarifa" }).click();
  await expect(tarifa.getByRole("alert")).toHaveText("Una tarifa nueva empieza hoy o en una fecha futura.");
  await tarifa.getByLabel("Desde").fill(futura);
  await tarifa.getByRole("button", { name: "Programar tarifa" }).click();
  await expect(tarifa.getByRole("status")).toHaveText("Tarifa programada.");
  const tarifas = tarjeta.getByRole("list", { name: `Tarifas de ${servicio}` });
  await expect(tarifas).toContainText(`$25.50 desde ${diaVisible(futura)}Programada`);
  await expect(tarjeta).toContainText("Sin tarifa vigente");
  await captura(page, testInfo, "planes-tarifa-futura.png");

  // Alta de una alumna con grupo: queda matriculada.
  await page.goto("/admin/alumnos/nuevo");
  await page.getByLabel("Nombres").fill(nombres);
  await page.getByLabel("Apellidos").fill("Carrera");
  await page.getByLabel("Categoría").selectOption({ label: "Sub 12 masculino" });
  await page.getByLabel("Familia").selectOption({ label: "Familia Carrera" });
  await page.getByLabel("Grupo en Puembo").selectOption({ label: "Sub 12 masculino A" });
  await page.getByRole("button", { name: "Crear alumno" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos\/[0-9a-f-]{36}(\?creado=1)?$/);
  const alumnoId = new URL(page.url()).pathname.split("/").pop()!;

  // Plan del alumno.
  const acuerdos = page.getByRole("region", { name: "Plan y beneficios" });
  await expect(acuerdos).toContainText("Sin plan asignado.");
  const asignar = acuerdos.getByRole("form", { name: "Asignar plan" });
  await asignar.getByLabel("Plan").selectOption({ label: "Mensualidad Sub 10 a Sub 12" });
  await asignar.getByRole("button", { name: "Asignar plan" }).click();
  await expect(asignar.getByRole("status")).toHaveText("Plan asignado.");
  await expect(acuerdos.getByRole("list", { name: "Planes del alumno" })).toContainText(/Mensualidad Sub 10 a Sub 12\s*Vigente/);
  await expect(acuerdos.getByRole("list", { name: "Importe de referencia de hoy" })).toContainText("Tarifa $60.00.");

  // Beca con motivo y fechas.
  const beneficio = acuerdos.getByRole("form", { name: "Registrar beneficio" });
  await beneficio.getByLabel("Tipo").selectOption({ label: "Beca" });
  await beneficio.getByLabel("Cómo se aplica").selectOption({ label: "Porcentaje de descuento" });
  await beneficio.getByLabel("Porcentaje o importe en USD").fill("50");
  await beneficio.getByRole("button", { name: "Registrar beneficio" }).click();
  await expect(beneficio.getByRole("alert")).toHaveText("Escribe el motivo.");
  await beneficio.getByLabel("Motivo").fill("Beca deportiva de prueba");
  await beneficio.getByLabel("Hasta (opcional)").fill(futura);
  await beneficio.getByRole("button", { name: "Registrar beneficio" }).click();
  await expect(beneficio.getByRole("status")).toHaveText("Beneficio registrado.");
  const beneficios = acuerdos.getByRole("list", { name: "Beneficios del alumno" });
  await expect(beneficios).toContainText(/Beca: 50 % de descuento\s*Vigente/);
  await expect(beneficios).toContainText("Motivo: Beca deportiva de prueba");
  await expect(acuerdos.getByRole("list", { name: "Importe de referencia de hoy" })).toContainText("Tarifa $60.00; con el beneficio, $30.00.");

  // Cambiar de grupo no modifica plan ni beneficio.
  const grupo = page.getByRole("form", { name: "Grupo" });
  await grupo.getByLabel("Nuevo grupo").selectOption({ label: "Sub 12 masculino B" });
  await grupo.getByRole("button", { name: "Cambiar de grupo" }).click();
  await expect(page.getByText("Grupo actual: Sub 12 masculino B.")).toBeVisible();
  await expect(acuerdos.getByRole("list", { name: "Planes del alumno" })).toContainText(/Mensualidad Sub 10 a Sub 12\s*Vigente/);
  await expect(beneficios).toContainText(/Beca: 50 % de descuento\s*Vigente/);

  // Un segundo beneficio no se acumula automáticamente.
  await beneficio.getByLabel("Tipo").selectOption({ label: "Descuento de hermanos" });
  await beneficio.getByLabel("Porcentaje o importe en USD").fill("10");
  await beneficio.getByLabel("Motivo").fill("Caso asistido de hermanos");
  await beneficio.getByRole("button", { name: "Registrar beneficio" }).click();
  await expect(beneficio.getByRole("status")).toHaveText("Beneficio registrado.");
  await expect(acuerdos.getByRole("list", { name: "Importe de referencia de hoy" })).toContainText("La acumulación no está confirmada");

  // Anular conserva el registro con su motivo.
  const hermanos = beneficios.getByRole("listitem").filter({ hasText: "Descuento de hermanos" });
  await hermanos.getByText("Finalizar o anular").click();
  const anular = hermanos.getByRole("form", { name: /^Anular descuento de hermanos/ });
  await anular.getByLabel("Motivo de la anulación").fill("Registrado por error");
  await anular.getByRole("button", { name: "Anular" }).click();
  await expect(hermanos).toContainText("Anulado");
  await expect(hermanos).toContainText("Motivo de la anulación: Registrado por error");
  await expect(acuerdos.getByRole("list", { name: "Importe de referencia de hoy" })).toContainText("con el beneficio, $30.00.");

  // Historial del alumno.
  const historial = page.getByRole("list", { name: "Historial de cambios" });
  await expect(historial).toContainText(`Plan asignado: Mensualidad Sub 10 a Sub 12, desde ${diaVisible(diaEnQuito(0))}`);
  await expect(historial).toContainText(
    `Beneficio registrado: Beca, 50 % de descuento en Mensualidad Sub 10 a Sub 12, del ${diaVisible(diaEnQuito(0))} al ${diaVisible(futura)}. Motivo: Beca deportiva de prueba`,
  );
  await expect(historial).toContainText("Cambio de grupo: Sub 12 masculino A → Sub 12 masculino B");
  await expect(historial).toContainText("Beneficio anulado (descuento de hermanos). Motivo: Registrado por error");
  await captura(page, testInfo, "alumno-plan-beneficios.png");

  // La familia vinculada no ve precios ni acuerdos, ni en la interfaz ni por la API.
  const vinculada = await familia(browser, carrera);
  await vinculada.page.goto(`/portal/alumnos/${alumnoId}`);
  await expect(vinculada.page.getByRole("heading", { name: `${nombres} Carrera` })).toBeVisible();
  await expect(vinculada.page.getByText("Beca")).toHaveCount(0);
  expect((await vinculada.page.goto("/admin/planes"))?.status()).toBe(404);
  await vinculada.cerrar();

  process.loadEnvFile(".env.local");
  const cliente = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const sesion = await cliente.auth.signInWithPassword({ email: carrera, password });
  expect(sesion.error).toBeNull();
  for (const tabla of ["planes", "tarifas", "matricula_planes", "beneficios", "reglas_cobro"]) {
    const { data, error } = await cliente.from(tabla).select("*");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  }
  const intento = await cliente.rpc("admin_crear_tarifa", { p_plan: "00000000-0000-4000-8000-000000000000", p_importe_centavos: 1, p_desde: futura });
  expect(intento.error?.code).toBe("42501");
});
