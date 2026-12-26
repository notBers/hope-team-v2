import { EQUIPO, COMERCIAL, expect, formatMxn, sql, test } from "./ayudas";

test.describe("Administración general", () => {
  test("ve al personal con sus permisos por área", async ({ como }) => {
    const page = await como("general");
    await page.goto("/admin/general/personal");
    const administracion = page.getByRole("region", { name: "Administración" });
    const permisos = (correo: string) => administracion.getByRole("listitem").filter({ hasText: correo }).getByRole("paragraph").first();
    await expect(permisos("tata@hope.test")).toHaveText("tata@hope.testEquipo: gestión");
    await expect(permisos("ursu@hope.test")).toHaveText("ursu@hope.testTienda y taller: gestión");
    await expect(page.getByRole("table", { name: "Entrenadores" })).toContainText("Iván Robles");
    await expect(page.getByRole("table", { name: "Mecánicos" })).toContainText("Beto Salas");
  });

  test("el consolidado muestra cada área en su columna, sin suma", async ({ como }) => {
    const page = await como("general");
    await page.goto("/admin/general");
    const tabla = page.getByRole("table", { name: "Cifras por área" });
    await expect(tabla.getByRole("columnheader")).toHaveText(["Concepto", "Equipo", "Tienda y taller"]);
    const caja = (area: string) =>
      Number(sql(`select coalesce(sum(case when m.tipo = 'gasto' then -m.importe_centavos else m.importe_centavos end), 0) from public.movimientos_financieros m join public.cuentas_financieras c on c.id = m.cuenta_id where c.area_id = '${area}'`));
    const [equipo, comercial] = await tabla.getByRole("row", { name: /^En caja y bancos/ }).getByRole("cell").allTextContents();
    const cifra = (t: string) => Math.round(Number(t.replace(/[$,]/g, "")) * 100);
    expect(equipo).not.toBe(comercial);
    // Ninguna cifra de la página es la suma de las dos áreas.
    await expect(page.getByRole("main")).not.toContainText(formatMxn(cifra(equipo) + cifra(comercial)));
    expect(caja(EQUIPO)).not.toBe(0);
    expect(caja(COMERCIAL)).not.toBe(0);
    await expect(page.getByRole("main")).toContainText("no se suman");
  });

  test("la auditoría se filtra por área", async ({ como }) => {
    const page = await como("general");
    await page.goto("/admin/general/auditoria");
    const filtro = page.getByRole("form", { name: "Filtrar cambios" });
    await filtro.getByLabel("Área").selectOption({ label: "Tienda y taller" });
    await filtro.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/area=/);
    const areas = page.getByRole("table", { name: "Cambios" }).locator("tbody tr td:nth-child(4)");
    await expect(areas.first()).toHaveText("Tienda y taller");
    expect(new Set(await areas.allTextContents())).toEqual(new Set(["Tienda y taller"]));
  });
});
