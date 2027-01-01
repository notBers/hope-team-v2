import { existsSync, readFileSync, rmSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, sql, test } from "./ayudas";
import { archivoCorreos } from "./correos-archivo";

// Invitar, recordar, primera vez y recuperar, contra el servidor que tiene el correo activado. Nada sale de la máquina.
test.describe.configure({ mode: "serial" });

type Correo = { destino: string; asunto: string; html: string; texto: string };
const correos = (destino?: string): Correo[] =>
  existsSync(archivoCorreos)
    ? readFileSync(archivoCorreos, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Correo)
        .filter((c) => !destino || c.destino === destino)
    : [];
const enlace = (c: Correo) => new URL(c.html.match(/href="([^"]+)"/)![1]);
async function llega(destino: string, cuantos: number) {
  await expect.poll(() => correos(destino).length).toBe(cuantos);
  return correos(destino)[cuantos - 1];
}
async function elegir(page: Page, contrasena: string) {
  await page.getByLabel(/^(Contraseña|Contraseña nueva)$/).fill(contrasena);
  await page.getByLabel(/^(Repite|Confirma)/).fill(contrasena);
  await page.locator("form button[type=submit]").click();
}
const movil = { width: 390, height: 844 };

test.describe("con el correo activado", () => {
  test.use({ baseURL: "http://127.0.0.1:3201" });

  test.beforeAll(() => {
    rmSync(archivoCorreos, { force: true });
    sql(`update public.familias set correo = null where not exists (select 1 from public.familia_miembros m where m.familia_id = familias.id);
      insert into public.familias (nombre, correo, externa) values ('Alta Uno', 'alta.uno@correo.test', true), ('Alta Dos', 'alta.dos@correo.test', true), ('Alta Falla', 'falla@correo.test', true)`);
  });

  test("invitar a todos, con aviso de cuántos salen y reintento del que falla", async ({ como }) => {
    const ursu = await como("ursu");
    await ursu.goto("/admin/accesos");
    const todos = ursu.getByRole("button", { name: /^Invitar a todos/ });
    const total = Number((await todos.textContent())!.match(/\d+/)![0]);
    expect(total).toBeGreaterThanOrEqual(3);
    await todos.click();
    await expect(ursu.getByText(`Salen ${total} correos a quienes`)).toBeVisible();
    await ursu.getByRole("button", { name: "Cancelar" }).click();
    expect(correos()).toHaveLength(0);
    await todos.click();
    await ursu.getByRole("button", { name: `Enviar ${total} correos` }).dblclick();
    await expect.poll(() => correos().length).toBe(total - 1);
    await expect(ursu.getByRole("button", { name: "Invitar a todos (1)" })).toBeVisible();

    await ursu.getByRole("link", { name: /^Correos \(1 sin salir\)/ }).click();
    await expect(ursu.getByText("Revisa que esté bien escrita.")).toBeVisible();
    sql("update public.correos set destino = 'alta.tres@correo.test' where destino = 'falla@correo.test'; update public.familias set correo = 'alta.tres@correo.test' where correo = 'falla@correo.test'");
    await ursu.getByRole("button", { name: "Reintentar el correo de Alta Falla" }).click();
    await llega("alta.tres@correo.test", 1);
    expect(correos()).toHaveLength(total);
  });

  test("del correo a la cuenta en el teléfono, y recuperar la contraseña", async ({ browser, baseURL }) => {
    const invitacion = await llega("alta.uno@correo.test", 1);
    const contexto = await browser.newContext({ baseURL, viewport: movil, locale: "es-MX" });
    const page = await contexto.newPage();
    await page.goto(enlace(invitacion).pathname);
    await elegir(page, "sendero-largo-1");
    await page.waitForURL(/\/portal\/inicio/);
    await page.goto(enlace(invitacion).pathname);
    await expect(page.locator("p.form-alert")).toContainText("ya se usó");
    await contexto.clearCookies();

    await page.goto("/acceso");
    await page.getByRole("link", { name: "Olvidé mi contraseña" }).click();
    await expect(page.getByRole("heading", { name: "Recuperar contraseña" })).toBeVisible();
    await page.getByLabel("Correo electrónico").fill("no es correo");
    await page.getByRole("button", { name: "Enviarme el enlace" }).click();
    await expect(page.getByText("Escribe una dirección de correo completa.")).toBeVisible();
    await page.getByLabel("Correo electrónico").fill("Alta.Uno@correo.test");
    await page.getByRole("button", { name: "Enviarme el enlace" }).click();
    await expect(page.getByText("Si ese correo está registrado")).toBeVisible();
    const cambio = await llega("alta.uno@correo.test", 2);
    expect(cambio.asunto).toContain("contraseña");
    await page.goto(enlace(cambio).pathname);
    await elegir(page, "sendero-largo-2");
    await page.waitForURL(/\/portal\/inicio\?contrasena=nueva/);
    await contexto.close();
  });

  test("primera vez responde igual exista o no la cuenta", async ({ page }) => {
    sql("update public.familias set correo = 'sin.invitar@correo.test' where correo = 'alta.dos@correo.test'; update public.invitaciones set cancelada_en = now() where email = 'alta.dos@correo.test'");
    const respuestas: string[] = [];
    for (const correo of ["nadie@correo.test", "sin.invitar@correo.test"]) {
      await page.goto("/acceso");
      await page.getByRole("link", { name: "Primera vez" }).click();
      await expect(page.getByRole("heading", { name: "Primera vez" })).toBeVisible();
      await page.getByLabel("Correo electrónico").fill(correo);
      await page.getByRole("button", { name: "Enviarme el enlace" }).click();
      respuestas.push((await page.locator(".access-sent").textContent())!);
    }
    expect(respuestas[0]).toBe(respuestas[1]);
    await llega("sin.invitar@correo.test", 1);
    expect(correos("nadie@correo.test")).toHaveLength(0);
  });

  test("recordar solo después de dos días", async ({ como }) => {
    const ursu = await como("ursu");
    sql("update public.invitaciones set creado_en = now() - interval '1 hour' where usada_en is null and cancelada_en is null");
    await ursu.goto("/admin/accesos");
    await expect(ursu.getByRole("button", { name: "Recordar a los que faltan (0)" })).toBeDisabled();
    sql("update public.invitaciones set creado_en = creado_en - interval '3 days' where email = 'alta.tres@correo.test'; update public.correos set enviado_en = enviado_en - interval '3 days' where destino = 'alta.tres@correo.test'");
    await ursu.reload();
    await ursu.getByRole("button", { name: "Recordar a los que faltan (1)" }).click();
    await ursu.getByRole("button", { name: "Enviar 1 correo" }).click();
    expect((await llega("alta.tres@correo.test", 2)).asunto).toContain("Falta tu contraseña");
  });

  test("la general invita al personal y prueba el envío", async ({ como }) => {
    const general = await como("general");
    await general.goto("/admin/general/personal");
    const forma = general.getByRole("form", { name: "Invitar personal" });
    await forma.getByLabel("Nombre").fill("Administración Nueva");
    await forma.getByLabel("Correo").fill("admin.nueva@correo.test");
    await forma.getByLabel(/Acceso general/).check();
    await forma.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(general.getByText("Invitación en camino a admin.nueva@correo.test.")).toBeVisible();
    await llega("admin.nueva@correo.test", 1);
    await general.goto("/admin/general/correo");
    await general.getByRole("button", { name: "Enviarme una prueba" }).click();
    expect((await llega("general@hope.test", 1)).asunto).toBe("Prueba de correo de Hope Team");
  });
});

test("sin correo activado todo sigue con enlaces a mano", async ({ como, page }) => {
  await page.goto("/acceso");
  await expect(page.getByRole("link", { name: "Primera vez" })).toHaveCount(0);
  for (const ruta of ["/recuperar", "/primera-vez"]) {
    await page.goto(ruta);
    await expect(page.getByText("Escríbele a Tata o a Ursu")).toBeVisible();
    await expect(page.getByLabel("Correo electrónico")).toHaveCount(0);
  }
  const general = await como("general");
  await general.goto("/admin/accesos");
  await expect(general.getByRole("button", { name: /^Crear enlace para/ }).first()).toBeVisible();
  await expect(general.getByRole("button", { name: /Invitar a todos|Enviar/ })).toHaveCount(0);
  await general.goto("/admin/general/correo");
  await expect(general.getByRole("heading", { name: "Activar el envío con Gmail" })).toBeVisible();
});
