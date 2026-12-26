import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { formatMxn } from "../../src/shared/format-mxn";

export { expect, formatMxn };

export const EQUIPO = "0a000000-0000-4000-8000-000000000001";
export const COMERCIAL = "0a000000-0000-4000-8000-000000000002";

// La misma contraseña que usa scripts/demo/poblar.sh; nunca está en el repositorio.
export const clave = readFileSync(".env.demo", "utf8").match(/^DEMO_CLAVE=(.+)$/m)![1].trim();

// Lectura directa de la base e2e para comprobar lo que la pantalla dice.
export function sql(consulta: string): string {
  return execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:56322/postgres", "-v", "ON_ERROR_STOP=1", "-Atqc", consulta], { encoding: "utf8" }).trim();
}
const texto = (v: string) => v.replaceAll("'", "''");
export const familiaDe = (nombre: string) => sql(`select id from public.familias where nombre = '${texto(nombre)}'`);
export const pendiente = (familia: string, area: string) =>
  Number(sql(`select coalesce(sum(pendiente_centavos), 0) from privado.estado_destinos('${familia}', '${area}', null, null) where estado = 'vigente'`));

export const archivoMuestra = (nombre: string) => `public/demo/${nombre}`;

export async function entrar(page: Page, usuario: string, contrasena = clave) {
  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(`${usuario}@hope.test`);
  await page.getByLabel("Contraseña").fill(contrasena);
  await page.getByRole("button", { name: "Entrar" }).click();
}

type Fixtures = {
  // Abre una sesión aparte para cada persona; al terminar exige que no haya errores de consola.
  como: (usuario: string) => Promise<Page>;
  errores: string[];
};

export const test = base.extend<Fixtures>({
  errores: async ({}, usar) => {
    await usar([]);
  },
  como: async ({ browser, contextOptions, viewport, baseURL, errores }, usar) => {
    const contextos: BrowserContext[] = [];
    await usar(async (usuario) => {
      const contexto = await browser.newContext({ ...contextOptions, viewport, baseURL, locale: "es-MX", timezoneId: "America/Mexico_City" });
      contextos.push(contexto);
      const page = await contexto.newPage();
      page.on("pageerror", (e) => errores.push(`${usuario} ${page.url()}: ${e.message}`));
      page.on("console", (m) => {
        // Las respuestas 404 que se piden a propósito se comprueban por su código, no por la consola.
        if (m.type() === "error" && !m.text().includes("status of 404")) errores.push(`${usuario} ${page.url()}: ${m.text()}`);
      });
      await entrar(page, usuario);
      await page.waitForURL((u) => !u.pathname.startsWith("/acceso"));
      return page;
    });
    for (const c of contextos) await c.close();
    expect(errores, "errores de consola").toEqual([]);
  },
});

// La página que no existe y la que no se puede ver responden igual.
export async function esperarNoExiste(page: Page, ruta: string) {
  await page.goto(ruta);
  await expect(page.getByRole("heading", { level: 1, name: "Por aquí no hay sendero" }), ruta).toBeVisible();
}
