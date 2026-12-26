import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { lunesDe, nombreDia } from "../../src/modules/actividad/calendario/fechas";
import { hoyEnQuito, sumarDias } from "../../src/modules/finanzas/planes/vigencia";
import { irA } from "./navegar";

// T008: calendario básico con datos ficticios del Supabase local. La
// administración programa una serie y un partido, cambia una fecha, cambia las
// futuras y cancela otra; la familia y el responsable ven solo lo suyo.
// Escritorio y móvil comparten la base: cada recorrido usa su propio título y
// una semana lejana distinta para no cruzarse con otras ejecuciones.
const password = "prueba-leones-2026";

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

function dia(page: Page, fecha: string) {
  return page.getByRole("list", { name: nombreDia(fecha), exact: true });
}

test("calendario: serie, partido, cambio de una fecha y de las futuras, y lectura por perfil", async ({ browser }, testInfo) => {
  test.setTimeout(180_000);
  const movil = testInfo.project.name === "móvil";
  const sufijo = Date.now().toString(36);
  const titulo = `Técnica ${movil ? "M" : "E"}${sufijo}`;
  const entrenamiento = `Entrenamiento · ${titulo}`;
  const partido = `Partido · Leones vs. Club Ficticio ${sufijo}`;
  // Semana lejana elegida por la ejecución: escritorio entre 2 y 21 semanas, móvil entre 22 y 41.
  const semanas = (movil ? 22 : 2) + (Date.now() % 20);
  const lunes = sumarDias(lunesDe(hoyEnQuito()), 7 * semanas);
  const martes1 = sumarDias(lunes, 1);
  const jueves1 = sumarDias(lunes, 3);
  const viernes1 = sumarDias(lunes, 4);
  const sabado1 = sumarDias(lunes, 5);
  const lunes2 = sumarDias(lunes, 7);
  const lunes3 = sumarDias(lunes, 14);

  // 1. Serie de martes y jueves durante tres semanas.
  const admin = await ingresar(browser, "administracion@ejemplo.test", "/admin/acceso", /\/admin\/alumnos$/);
  await irA(admin.page, "Administración", "Calendario");
  await admin.page.getByRole("link", { name: "Programar actividad" }).click();
  const programar = admin.page.getByRole("form", { name: "Programar actividad" });
  await programar.getByLabel("Grupo").selectOption({ label: "Sub 12 masculino A" });
  await programar.getByLabel("Fecha", { exact: true }).fill(martes1);
  await programar.getByLabel("Hora de inicio").fill("17:00");
  await programar.getByLabel("Duración en minutos").fill("90");
  await programar.getByLabel("Cancha").selectOption({ label: "Cancha 1" });
  await programar.getByLabel("Responsable").selectOption({ label: "Diego Ruiz" });
  await programar.getByLabel("Título o rival").fill(titulo);
  await programar.getByLabel("Hasta (vacío para una sola fecha)").fill(sumarDias(lunes, 20));
  await programar.getByLabel("Martes").check();
  await programar.getByLabel("Jueves").check();
  await programar.getByRole("button", { name: "Programar" }).click();
  await expect(admin.page.getByRole("status")).toHaveText("Se programaron 6 sesiones.");
  await expect(dia(admin.page, martes1).getByRole("link", { name: entrenamiento })).toBeVisible();
  await expect(dia(admin.page, jueves1).getByRole("link", { name: entrenamiento })).toBeVisible();

  // 2. Un partido suelto el sábado, con otra cancha y otro responsable.
  await admin.page.getByRole("link", { name: "Programar actividad" }).click();
  await programar.getByLabel("Partido").check();
  await programar.getByLabel("Grupo").selectOption({ label: "Sub 12 masculino A" });
  await programar.getByLabel("Fecha", { exact: true }).fill(sabado1);
  await programar.getByLabel("Hora de inicio").fill("10:00");
  await programar.getByLabel("Cancha").selectOption({ label: "Cancha 2" });
  await programar.getByLabel("Responsable").selectOption({ label: "Paola Salazar" });
  await programar.getByLabel("Título o rival").fill(`Leones vs. Club Ficticio ${sufijo}`);
  await programar.getByRole("button", { name: "Programar" }).click();
  await expect(admin.page.getByRole("status")).toHaveText("Se programó 1 sesión.");
  await expect(dia(admin.page, sabado1).getByRole("link", { name: partido })).toBeVisible();
  await captura(admin.page, testInfo, "01-admin-semana-programada.png");

  // 3. Cambiar solo el jueves: pasa al viernes a las 18:30 en la Cancha 2.
  await dia(admin.page, jueves1).getByRole("link", { name: entrenamiento }).click();
  const cambiar = admin.page.getByRole("form", { name: "Cambiar sesión" });
  await expect(cambiar.getByLabel("Solo esta fecha")).toBeChecked();
  await cambiar.getByLabel("Fecha", { exact: true }).fill(viernes1);
  await cambiar.getByLabel("Hora de inicio").fill("18:30");
  await cambiar.getByLabel("Cancha").selectOption({ label: "Cancha 2" });
  await cambiar.getByLabel("Motivo (interno, opcional)").fill("Cancha 1 en mantenimiento");
  await cambiar.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(cambiar.getByRole("status")).toHaveText("Sesión actualizada.");
  await admin.page.reload();
  const historial = admin.page.getByRole("list", { name: "Historial de la sesión" });
  await expect(historial.getByRole("listitem")).toHaveCount(2);
  await expect(historial.getByRole("listitem").first()).toContainText("Cambiada solo esta fecha");
  await expect(historial.getByRole("listitem").first()).toContainText(`Antes: ${nombreDia(jueves1)}, 17:00–18:30 · Cancha 1 · Diego Ruiz`);
  await expect(historial.getByRole("listitem").first()).toContainText(`Ahora: ${nombreDia(viernes1)}, 18:30–20:00 · Cancha 2 · Diego Ruiz`);
  await expect(admin.page.getByText("Esta fecha se cambió por separado")).toBeVisible();
  await captura(admin.page, testInfo, "02-admin-cambio-una-fecha.png");

  // 4. Desde el martes de la segunda semana, las futuras pasan a las 16:00 con Paola Salazar.
  await admin.page.goto(`/admin/calendario?semana=${lunes2}`);
  await dia(admin.page, sumarDias(lunes2, 1)).getByRole("link", { name: entrenamiento }).click();
  await cambiar.getByLabel("Esta y las siguientes de la serie").check();
  await cambiar.getByLabel("Hora de inicio").fill("16:00");
  await cambiar.getByLabel("Responsable").selectOption({ label: "Paola Salazar" });
  await cambiar.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(cambiar.getByRole("status")).toHaveText("4 sesiones actualizadas.");

  // 5. Cancelar el jueves de la tercera semana.
  await admin.page.goto(`/admin/calendario?semana=${lunes3}`);
  await dia(admin.page, sumarDias(lunes3, 3)).getByRole("link", { name: entrenamiento }).click();
  const cancelar = admin.page.getByRole("form", { name: "Cancelar sesión" });
  await cancelar.getByLabel("Motivo (lo ven las familias)").fill("Feriado ficticio");
  await cancelar.getByRole("button", { name: "Cancelar sesión" }).click();
  // La ficha pasa a mostrar la cancelación y la opción de restaurar.
  await expect(admin.page.getByRole("heading", { level: 1 })).toContainText("Cancelada");
  await expect(admin.page.getByText("Motivo de la cancelación: Feriado ficticio")).toBeVisible();
  await expect(admin.page.getByRole("form", { name: "Restaurar sesión" })).toBeVisible();

  const filaAdmin = (fecha: string) => dia(admin.page, fecha).getByRole("listitem")
    .filter({ has: admin.page.getByRole("link", { name: entrenamiento, exact: true }) });
  // Las sesiones anteriores no cambian; las siguientes tienen el nuevo horario.
  await admin.page.goto(`/admin/calendario?semana=${lunes}`);
  await expect(filaAdmin(martes1)).toContainText("17:00–18:30");
  await expect(filaAdmin(martes1)).toContainText("Responsable: Diego Ruiz");
  await expect(dia(admin.page, jueves1).getByRole("link", { name: entrenamiento })).toHaveCount(0);
  await expect(filaAdmin(viernes1)).toContainText("18:30–20:00");
  await admin.page.goto(`/admin/calendario?semana=${lunes3}`);
  const martes3 = filaAdmin(sumarDias(lunes3, 1));
  await expect(martes3).toContainText("16:00–17:30");
  await expect(martes3).toContainText("Responsable: Paola Salazar");
  const jueves3 = filaAdmin(sumarDias(lunes3, 3));
  await expect(jueves3).toContainText("Cancelada");
  await expect(jueves3).toContainText("Motivo: Feriado ficticio");
  await captura(admin.page, testInfo, "03-admin-futuras-y-cancelada.png");

  // 6. La familia Andrade ve las actividades del grupo de Mateo, con los cambios marcados.
  const familia = await ingresar(browser, "familia.andrade@ejemplo.test", "/acceso", /\/familia\/inicio$/);
  await irA(familia.page, "Familia", "Calendario");
  await expect(familia.page.getByRole("heading", { name: "Calendario", level: 1 })).toBeVisible();
  await familia.page.goto(`/familia/calendario?semana=${lunes}`);
  const viernesFamilia = dia(familia.page, viernes1).getByRole("listitem").filter({ hasText: entrenamiento });
  await expect(viernesFamilia).toContainText("Con cambios");
  await expect(viernesFamilia).toContainText("Para: Mateo Andrade");
  await expect(dia(familia.page, sabado1).getByRole("listitem").filter({ hasText: partido })).toContainText("Cancha 2 · Responsable: Paola Salazar");
  await expect(familia.page.getByRole("link", { name: entrenamiento })).toHaveCount(0);
  await captura(familia.page, testInfo, "04-familia-semana.png");
  await familia.page.goto(`/familia/calendario?semana=${lunes3}`);
  await expect(dia(familia.page, sumarDias(lunes3, 3)).getByRole("listitem").filter({ hasText: entrenamiento })).toContainText("Motivo: Feriado ficticio");
  await captura(familia.page, testInfo, "05-familia-cancelada.png");
  // La familia no entra al calendario administrativo ni al de responsables.
  expect((await familia.page.goto("/admin/calendario"))?.status()).toBe(404);
  expect((await familia.page.goto("/entrenador/calendario"))?.status()).toBe(404);

  // 7. La familia Benítez no ve actividades de otro grupo.
  const benitez = await ingresar(browser, "familia.benitez@ejemplo.test", "/acceso", /\/familia\/inicio$/);
  await benitez.page.goto(`/familia/calendario?semana=${lunes}`);
  await expect(benitez.page.getByText(titulo)).toHaveCount(0);
  await expect(benitez.page.getByText(partido)).toHaveCount(0);

  // 8. El responsable Diego Ruiz ve solo sus sesiones: el martes y el viernes, no el partido.
  const entrenador = await ingresar(browser, "entrenador.ruiz@ejemplo.test", "/entrenador/acceso", /\/entrenador\/calendario$/);
  await entrenador.page.goto(`/entrenador/calendario?semana=${lunes}`);
  await expect(dia(entrenador.page, martes1).getByText(entrenamiento)).toBeVisible();
  await expect(dia(entrenador.page, viernes1).getByText(entrenamiento)).toBeVisible();
  await expect(entrenador.page.getByText(partido)).toHaveCount(0);
  // Desde T009 cada sesión enlaza a su ficha de plan y asistencia, no a la edición de la agenda.
  for (const enlace of await entrenador.page.getByRole("link", { name: entrenamiento }).all()) {
    await expect(enlace).toHaveAttribute("href", /^\/entrenador\/sesiones\/[0-9a-f-]{36}$/);
  }
  await captura(entrenador.page, testInfo, "06-responsable-semana.png");
  await entrenador.page.goto(`/entrenador/calendario?semana=${lunes3}`);
  await expect(entrenador.page.getByText(entrenamiento)).toHaveCount(0);
  expect((await entrenador.page.goto("/admin/calendario"))?.status()).toBe(404);

  // 9. Una cuenta familiar no entra por el acceso de responsables.
  const contexto = await browser.newContext();
  const intento = await contexto.newPage();
  await intento.goto("/entrenador/acceso");
  await intento.getByLabel("Correo electrónico").fill("familia.carrera@ejemplo.test");
  await intento.getByLabel("Contraseña").fill(password);
  await intento.getByRole("button", { name: "Ingresar" }).click();
  await expect(intento.locator(".form-alert")).toContainText("no tiene acceso como responsable");
  await intento.goto("/entrenador/calendario");
  await expect(intento).toHaveURL(/\/entrenador\/acceso\?siguiente=%2Fentrenador%2Fcalendario$/);

  await contexto.close();
  await entrenador.cerrar();
  await benitez.cerrar();
  await familia.cerrar();
  await admin.cerrar();
});
