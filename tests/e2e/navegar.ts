import { expect, type Locator, type Page } from "@playwright/test";

type Menu = "Administración" | "Familia";

// Elige una sección como lo haría la persona: en escritorio desde la lateral;
// en móvil, desde la barra inferior o abriendo «Menú» o «Más» (T015).
// Espera a que la sección quede cargada: sin esa espera, el paso siguiente
// podía actuar sobre la página anterior (por ejemplo, su buscador).
export async function irA(page: Page, menu: Menu, seccion: string) {
  const directo = page.getByRole("navigation", { name: menu, exact: true }).getByRole("link", { name: seccion, exact: true });
  if (await directo.isVisible()) return pulsarYEsperar(page, directo);
  await page.getByRole("button", { name: menu === "Administración" ? "Menú" : "Más", exact: true }).click();
  await pulsarYEsperar(page, page.getByRole("dialog").getByRole("link", { name: seccion, exact: true }));
}

async function pulsarYEsperar(page: Page, enlace: Locator) {
  const destino = new URL((await enlace.getAttribute("href")) ?? "", page.url()).pathname;
  await enlace.click();
  await expect(page).toHaveURL((url) => url.pathname === destino);
}

// La salida está junto a la cuenta: en la lateral o dentro del menú móvil.
export async function cerrarSesion(page: Page) {
  const directo = page.getByRole("button", { name: "Cerrar sesión" });
  if (await directo.isVisible()) return directo.click();
  const abrir = page.getByRole("button", { name: /^(Menú|Más)$/ });
  await abrir.click();
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar sesión" }).click();
}
