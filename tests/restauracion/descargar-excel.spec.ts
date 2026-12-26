import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Descarga el Excel del reporte tal como lo entrega la aplicación, para que
// scripts/conciliacion.mjs lo coteje con las tablas de la base (T014):
//
//   EXCEL_SALIDA=<archivo.xlsx> npx playwright test -c playwright.restauracion.config.ts descargar-excel --trace off
//
// Fuera de ese uso no corre.

const salida = process.env.EXCEL_SALIDA ?? "";

test("descargar el Excel del reporte con la fecha de hoy", async ({ page }) => {
  test.skip(!salida, "Solo con EXCEL_SALIDA.");
  const corte = process.env.EXCEL_CORTE ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill("administracion@ejemplo.test");
  await page.getByLabel("Contraseña").fill("prueba-leones-2026");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
  const respuesta = await page.request.get(`/admin/reportes/excel?corte=${corte}`);
  expect(respuesta.status()).toBe(200);
  writeFileSync(salida, await respuesta.body());
});
