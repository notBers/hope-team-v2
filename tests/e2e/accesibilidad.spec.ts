import type { Page } from "@playwright/test";
import { expect, sql, test } from "./ayudas";

const id = (consulta: string) => sql(consulta);
const voucher = () => id("select id from public.vouchers where mecanico_id = (select id from public.mecanicos where nombre = 'Beto Salas') order by numero limit 1");

// Las páginas principales de cada persona, incluidas una ficha o un formulario largo.
const paginas: Record<string, () => string[]> = {
  general: () => ["/admin/general", "/admin/general/personal", "/admin/general/areas", "/admin/general/auditoria"],
  tata: () => [
    "/admin", "/admin/alumnos", `/admin/alumnos/${id("select alumno_id from public.familia_alumnos limit 1")}`, "/admin/alumnos/nuevo", "/admin/familias", "/admin/familias/nueva", "/admin/accesos",
    "/admin/organizacion", "/admin/calendario", "/admin/calendario/nueva", "/admin/documentos", "/admin/pagos", "/admin/pagos/cobros",
    `/admin/pagos/${id(`select id from public.pagos where estado = 'en_revision' and area_id = '0a000000-0000-4000-8000-000000000001' limit 1`)}`,
    `/admin/pagos/cobrar?familia=${id("select id from public.familias where nombre = 'Familia Vega Prado'")}`,
    "/admin/planes", "/admin/servicios", "/admin/emision", "/admin/caja-bancos", "/admin/reportes", "/admin/avisos", "/admin/galeria", "/admin/whatsapp",
  ],
  ursu: () => ["/admin", "/admin/taller", `/admin/taller/${voucher()}`, "/admin/taller/nuevo", "/admin/tienda", "/admin/tienda/inventario", "/admin/tienda/pedidos", "/admin/familias", "/admin/accesos", "/admin/pagos", "/admin/planes", "/admin/caja-bancos", "/admin/reportes"],
  ivan: () => ["/entrenador/calendario", "/entrenador/alumnos"],
  beto: () => ["/mecanico", `/mecanico/vouchers/${voucher()}`, "/mecanico/historial"],
  ximena: () => [
    "/portal/inicio", "/portal/pagos", "/portal/pagos/enviar?area=0a000000-0000-4000-8000-000000000001", "/portal/plan", "/portal/calendario",
    "/portal/taller", "/portal/taller/nuevo", "/portal/bicicletas", "/portal/tienda", `/portal/tienda/producto/${id("select id from public.productos order by nombre limit 1")}`,
    "/portal/tienda/carrito", "/portal/servicios", "/portal/alumnos", "/portal/avisos", "/portal/documentos", "/portal/galeria", "/contrasena",
  ],
};

async function revisar(page: Page, ruta: string, ancho: number) {
  const respuesta = await page.goto(ruta);
  expect.soft(respuesta!.status(), ruta).toBe(200);
  await page.waitForLoadState("networkidle");
  const hallazgos = await page.evaluate(() => {
    const raiz = document.documentElement;
    const visible = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const sinEtiqueta = [...document.querySelectorAll<HTMLInputElement>("input, select, textarea")]
      .filter((e) => !["hidden", "submit", "button"].includes(e.type) && visible(e))
      .filter((e) => !(e.labels && [...e.labels].some((l) => l.textContent!.trim())) && !e.getAttribute("aria-label")?.trim() && !e.getAttribute("aria-labelledby"))
      .map((e) => `${e.tagName.toLowerCase()}[name=${e.name}]`);
    const sobrantes =
      raiz.scrollWidth > raiz.clientWidth
        ? [...document.body.querySelectorAll("*")]
            .filter((e) => e.getBoundingClientRect().right > raiz.clientWidth + 1)
            .slice(0, 5)
            .map((e) => `${e.tagName.toLowerCase()}.${e.getAttribute("class")}`)
        : [];
    return { desborde: raiz.scrollWidth - raiz.clientWidth, sobrantes, h1: document.querySelectorAll("h1").length, sinEtiqueta };
  });
  expect.soft(hallazgos.desborde, `${ruta} a ${ancho}px desborda: ${hallazgos.sobrantes.join(", ")}`).toBeLessThanOrEqual(0);
  expect.soft(hallazgos.h1, `${ruta}: un solo h1`).toBe(1);
  expect.soft(hallazgos.sinEtiqueta, `${ruta}: campos sin etiqueta`).toEqual([]);
}

// Recorre con Tab y exige un indicador en cada parada, en el control o en su etiqueta.
async function revisarFoco(page: Page, ruta: string) {
  await page.goto(ruta);
  await page.waitForLoadState("networkidle");
  const sinFoco: string[] = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    const fallo = await page.evaluate(() => {
      const e = document.activeElement as HTMLInputElement | null;
      if (!e || e === document.body) return null;
      // El botón interno del calendario de un campo de fecha lleva el anillo propio del navegador; el campo no queda enfocado.
      if ((e.type === "date" || e.type === "time") && !e.matches(":focus")) return null;
      const marcado = (x: Element) => {
        const s = getComputedStyle(x);
        return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      };
      const candidatos = [e, ...(e.labels ?? []), e.parentElement!, e.nextElementSibling].filter((x): x is HTMLElement => x instanceof HTMLElement);
      return candidatos.some(marcado) ? null : `${e.tagName.toLowerCase()}.${e.getAttribute("class")} «${(e.textContent || e.name || "").trim().slice(0, 40)}»`;
    });
    if (fallo) sinFoco.push(fallo);
  }
  expect.soft([...new Set(sinFoco)], `${ruta}: foco sin indicador`).toEqual([]);
}

test.describe("Accesibilidad y adaptación", () => {
  for (const ancho of [390, 1366]) {
    test.describe(`a ${ancho} px`, () => {
      test.use({ viewport: { width: ancho, height: ancho < 600 ? 844 : 900 } });
      for (const [usuario, rutas] of Object.entries(paginas)) {
        test(`${usuario}: sin desborde, un h1, campos con etiqueta y foco visible`, async ({ como }) => {
          test.setTimeout(240_000);
          const page = await como(usuario);
          const lista = rutas();
          for (const ruta of lista) await revisar(page, ruta, ancho);
          await revisarFoco(page, lista[0]);
          await revisarFoco(page, lista[Math.min(2, lista.length - 1)]);
        });
      }
      test("sin sesión: acceso y recuperación", async ({ page }) => {
        const errores: string[] = [];
        page.on("console", (m) => m.type() === "error" && errores.push(m.text()));
        page.on("pageerror", (e) => errores.push(e.message));
        for (const ruta of ["/acceso", "/recuperar", "/primera-vez"]) await revisar(page, ruta, ancho);
        await revisarFoco(page, "/acceso");
        expect(errores).toEqual([]);
      });
    });
  }
});
