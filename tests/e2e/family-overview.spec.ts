import { expect, test } from "@playwright/test";

test("la familia puede consultar los ejemplos de actividad y mensualidad", async ({ page }, testInfo) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Hola, familia." })).toBeVisible();
  await expect(page.getByText("Vista de muestra con datos ficticios")).toBeVisible();
  await expect(page.getByRole("img", { name: "Escudo de Hope Team" })).toBeVisible();
  await expect(page.getByText("$60.00")).toBeVisible();
  const training = page.getByText("Entrenamiento de 75 minutos en Puembo.");
  const fee = page.getByText("El comprobante de ejemplo está pendiente de validación.");
  await expect(training).toBeHidden();
  await page.getByText("Ver entrenamiento", { exact: true }).click();
  await expect(training).toBeVisible();
  await page.getByText("Ver mensualidad", { exact: true }).click();
  await expect(fee).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath("inicio-familiar.png"), fullPage: true });
});
