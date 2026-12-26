import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("administración crea una familia y corrige su nombre", async ({ page }) => {
  const nombre = `Familia Prueba ${randomUUID().slice(0, 8)}`;
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill("administracion@ejemplo.test");
  await page.getByLabel("Contraseña").fill("prueba-leones-2026");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
  await page.goto("/admin/familias");
  await page.getByRole("link", { name: "Nueva familia" }).click();
  await page.getByLabel("Nombre de la familia").fill(nombre);
  await page.getByRole("button", { name: "Crear familia" }).click();
  await expect(page.getByRole("heading", { name: nombre })).toBeVisible();
  const ficha = page.url();
  await expect(page.getByText("Ningún representante tiene acceso todavía.")).toBeVisible();
  await page.getByRole("form", { name: "Corregir nombre" }).getByLabel("Nombre").fill(`${nombre} Norte`);
  await page.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(page.getByRole("heading", { name: `${nombre} Norte` })).toBeVisible();
  await expect(page).toHaveURL(ficha);
});
