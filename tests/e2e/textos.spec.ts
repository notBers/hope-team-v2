import { expect, test, type Page } from "@playwright/test";

// T017: las ayudas que explican una condición o consecuencia quedan asociadas
// a su campo y el canal simulado se anuncia en la cola y en Avisos. Solo lee:
// no crea ni cambia datos.
const password = "prueba-leones-2026";

async function ingresarAdministracion(page: Page) {
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill("administracion@ejemplo.test");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos/);
}

test("textos: ayudas asociadas a sus campos y canal simulado visible", async ({ page }) => {
  await ingresarAdministracion(page);

  await page.goto("/admin/avisos");
  await expect(page.getByText("Por ahora no se envían por correo ni por mensaje.")).toBeVisible();

  await page.goto("/admin/avisos/envios");
  await expect(page.getByText("Por ahora el canal es simulado: ningún mensaje sale del portal.")).toBeVisible();

  await page.goto("/admin/avisos/nuevo");
  await expect(page.getByLabel("Texto", { exact: true })).toHaveAccessibleDescription(/Escribe solo lo que pueden leer todas las familias destinatarias/);

  await page.goto("/admin/calendario/nueva");
  await expect(page.getByLabel("Título o rival")).toHaveAccessibleDescription(/Obligatorio en partidos/);
  await expect(page.getByRole("group", { name: "Días" })).toHaveAccessibleDescription(/Si no marcas ningún día/);

  await page.goto("/admin/organizacion");
  await expect(page.getByText("Puedes archivar un grupo cuando ya no tenga alumnos.", { exact: false })).toBeVisible();
  await expect(page.getByText("Puedes archivar una categoría cuando ya no tenga grupos activos.", { exact: false })).toBeVisible();

  await page.goto("/admin/reportes");
  await expect(page.getByText("Elige una fecha de corte para ver el saldo de cada cuenta, lo que deben las familias y si los pagos cuadran con caja y banco.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Descargar Excel" })).toHaveAccessibleDescription(/Si después registras algo con fecha anterior al corte/);
});
