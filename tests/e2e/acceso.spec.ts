import { COMERCIAL, EQUIPO, entrar, esperarNoExiste, expect, test } from "./ayudas";

test.describe("Acceso", () => {
  const aterrizajes: [string, RegExp, string][] = [
    ["general", /\/admin$/, "Equipo"],
    ["tata", /\/admin$/, "Equipo"],
    ["ursu", /\/admin$/, "Tienda y taller"],
    ["ivan", /\/entrenador\/calendario$/, "Mi calendario"],
    ["beto", /\/mecanico$/, "Trabajos"],
    ["ximena", /\/portal\/inicio$/, "Hola, Ximena"],
    ["familia", /\/portal\/inicio$/, "Hola,"],
  ];
  for (const [usuario, ruta, titulo] of aterrizajes) {
    test(`${usuario} aterriza en su espacio`, async ({ como }) => {
      const page = await como(usuario);
      await expect(page).toHaveURL(ruta);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(titulo);
    });
  }

  test("una contraseña equivocada no entra y no revela si la cuenta existe", async ({ page }) => {
    await entrar(page, "tata", "no-es-la-clave");
    const aviso = page.getByRole("alert").filter({ hasText: "No pudimos iniciar sesión" });
    await expect(aviso).toBeVisible();
    await expect(page).toHaveURL(/\/acceso$/);
    const mensaje = await aviso.textContent();
    await entrar(page, "nadie", "no-es-la-clave");
    await expect(aviso).toHaveText(mensaje!);
  });

  test("sin sesión, cada espacio manda al acceso y recuerda la ruta", async ({ page }) => {
    for (const ruta of ["/portal/pagos", "/admin/alumnos", "/entrenador/calendario", "/mecanico"]) {
      await page.goto(ruta);
      await expect(page).toHaveURL(new RegExp(`/acceso\\?siguiente=${encodeURIComponent(ruta)}$`));
    }
  });

  const ajenas: [string, string, string[]][] = [
    ["un rider no entra a administración, entrenador ni mecánico", "ximena", ["/admin", "/admin/alumnos", "/admin/pagos", "/admin/general", "/entrenador/calendario", "/mecanico"]],
    ["Ursu no abre lo deportivo", "ursu", ["/admin/alumnos", "/admin/alumnos/nuevo", "/admin/calendario", "/admin/calendario/nueva", "/admin/documentos", "/admin/avisos", "/admin/emision", "/admin/general"]],
    ["Tata no abre taller ni tienda", "tata", ["/admin/taller", "/admin/taller/nuevo", "/admin/tienda", "/admin/tienda/pedidos", "/admin/general"]],
    ["el mecánico no entra a administración", "beto", ["/admin", "/admin/taller", "/admin/pagos", "/entrenador/calendario"]],
    ["el entrenador no ve finanzas", "ivan", ["/admin", "/admin/pagos", "/admin/caja-bancos", "/admin/reportes", "/mecanico"]],
  ];
  for (const [nombre, usuario, rutas] of ajenas) {
    test(nombre, async ({ como }) => {
      const page = await como(usuario);
      for (const ruta of rutas) await esperarNoExiste(page, ruta);
    });
  }

  for (const [usuario, propia, ajena, titulo] of [
    ["tata", EQUIPO, COMERCIAL, "Equipo"],
    ["ursu", COMERCIAL, EQUIPO, "Tienda y taller"],
  ]) {
    test(`la cookie hope_area manipulada no le abre a ${usuario} el área ajena`, async ({ como, baseURL }) => {
      const page = await como(usuario);
      await page.context().addCookies([{ name: "hope_area", value: ajena, domain: new URL(baseURL!).hostname, path: "/admin" }]);
      await page.goto("/admin");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(titulo);
      await page.goto("/admin/pagos");
      await expect(page.locator("main [data-area], main .area-etiqueta").first()).toContainText(titulo);
      const excel = await page.request.get(`/admin/reportes/excel?corte=2026-01-01&area=${ajena}`);
      expect(excel.status()).toBeGreaterThanOrEqual(400);
      const propio = await page.request.get(`/admin/reportes/excel?corte=2026-01-01&area=${propia}`);
      expect(propio.status()).toBe(200);
    });
  }
});
