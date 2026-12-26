import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { hoyEnQuito } from "../../src/modules/finanzas/planes/vigencia";
import { irA } from "./navegar";

// T010: avisos internos y cola simulada con datos ficticios del Supabase local.
// La administración escribe un aviso para el grupo de Mateo Andrade, revisa la
// vista previa y los destinatarios y lo publica. La familia Andrade lo lee; la
// familia Benítez y una sesión sin autenticar no. Después se pausa la cola, se
// simula un fallo del canal, se reintenta y se entrega. Por último, un
// recordatorio de pago se omite al procesarse porque la deuda ya no existe.
const password = "prueba-leones-2026";

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  // Solo contra el Supabase local: el recorrido crea familias, alumnos y avisos.
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return { url, publicable: process.env.SUPABASE_PUBLISHABLE_KEY!, secreta: process.env.SUPABASE_SECRET_KEY! };
}

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

async function ingresar(browser: Browser, email: string, acceso: string, destino: RegExp) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto(acceso);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(destino);
  return { page, cerrar: () => contexto.close() };
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

async function uno<T>(consulta: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await consulta;
  expect(error).toBeNull();
  return data as T;
}

// La cola es una sola para toda la base: los recorridos de escritorio y móvil
// la usan por turnos para que la pausa o el fallo simulado de uno no se crucen
// con el otro.
async function conTurno<T>(fn: () => Promise<T>): Promise<T> {
  const ruta = join(tmpdir(), "leones-fc-cola-envios.lock");
  for (;;) {
    try {
      mkdirSync(ruta);
      break;
    } catch {
      try {
        if (Date.now() - statSync(ruta).mtimeMs > 300_000) rmSync(ruta, { recursive: true, force: true });
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(ruta, { recursive: true, force: true });
  }
}

// Una familia ficticia propia con un alumno y su plan, para el recordatorio.
async function prepararDeuda(marca: string) {
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  await uno(servicio.from("cola_envios").update({ pausada: false, motivo: null }).eq("id", true));
  const sede = await uno<{ id: string }>(servicio.from("sedes").select("id").eq("nombre", "Puembo").single());
  const categoria = await uno<{ id: string }>(servicio.from("categorias").select("id").eq("nombre", "Sub 10 femenino").single());
  const plan = await uno<{ id: string }>(servicio.from("planes").select("id").eq("nombre", "Mensualidad Sub 10 a Sub 12").single());
  const familia = await uno<{ id: string }>(servicio.from("familias").insert({ nombre: `Familia Recordatorio ${marca}` }).select("id").single());
  const alumno = await uno<{ id: string }>(
    servicio.from("alumnos").insert({ nombres: "Sara", apellidos: `Recordatorio ${marca}`, categoria_id: categoria.id }).select("id").single(),
  );
  await uno(servicio.from("familia_alumnos").insert({ familia_id: familia.id, alumno_id: alumno.id }));
  const matricula = await uno<{ id: string }>(servicio.from("matriculas").insert({ alumno_id: alumno.id, sede_id: sede.id }).select("id").single());
  const asignacion = await uno<{ id: string }>(
    servicio.from("matricula_planes").insert({ matricula_id: matricula.id, plan_id: plan.id, vigente_desde: hoyEnQuito() }).select("id").single(),
  );
  return { familia: `Familia Recordatorio ${marca}`, asignacion: asignacion.id };
}

test("avisos: vista previa, publicación, lectura por familia, pausa, fallo simulado, reintento y recordatorio", async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const marca = `${testInfo.project.name === "móvil" ? "M" : "E"}${Date.now().toString(36)}`;
  const titulo = `Cambio de cancha ${marca}`;
  const { url, publicable } = entorno();

  await conTurno(async () => {
    const deuda = await prepararDeuda(marca);

    // 1. La administración escribe el borrador para el grupo de Mateo.
    const admin = await ingresar(browser, "administracion@ejemplo.test", "/admin/acceso", /\/admin\/alumnos$/);
    const a = admin.page;
    await irA(a, "Administración", "Avisos");
    await a.getByRole("link", { name: "Nuevo aviso" }).click();
    const alta = a.getByRole("form", { name: "Nuevo aviso" });
    await alta.getByLabel("Para").selectOption({ label: "Sub 12 masculino A" });
    await alta.getByLabel("Título").fill(titulo);
    await alta.getByLabel("Texto").fill("El jueves entrenamos en la Cancha 2.\n\nLleven agua.");
    await alta.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(a).toHaveURL(/\/admin\/avisos\/[0-9a-f-]{36}$/);
    const avisoId = a.url().split("/").pop()!;

    // Corrige el texto: la vista previa muestra lo nuevo.
    const edicion = a.getByRole("form", { name: "Editar borrador" });
    await edicion.getByLabel("Texto").fill("El jueves entrenamos en la Cancha 2.\n\nLleven agua y canilleras.");
    await edicion.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(edicion.getByRole("status")).toHaveText("Borrador guardado. Revisa la vista previa antes de publicar.");
    const previa = a.getByRole("article", { name: "Aviso como lo ve la familia" });
    await expect(previa).toContainText("Lleven agua y canilleras.");
    const destinatarios = a.getByRole("table", { name: "Familias destinatarias" });
    // Otros recorridos pueden añadir alumnos a este grupo: se comprueba quién entra y quién no.
    await expect(destinatarios).toContainText("Familia Andrade");
    await expect(destinatarios).toContainText("Mateo Andrade");
    await expect(destinatarios).not.toContainText("Familia Benítez");
    await captura(a, testInfo, "01-admin-vista-previa.png");

    // 2. Publicar exige confirmar la revisión.
    const publicar = a.getByRole("form", { name: "Publicar aviso" });
    await publicar.getByRole("button", { name: /^Publicar para \d+ familias?$/ }).click();
    await expect(publicar.getByRole("alert")).toHaveText("Confirma que revisaste el texto y los destinatarios.");
    const familiasConfirmadas = (await publicar.locator('input[name="destinatarios"]').inputValue()).split(",");
    await publicar.getByLabel("Revisé el texto y los destinatarios").check();
    await publicar.getByRole("button", { name: /^Publicar para \d+ familias?$/ }).click();
    // La página pasa a mostrar la audiencia guardada.
    await expect(a.getByRole("heading", { name: "Destinatarios guardados" })).toBeVisible();
    await expect(a.getByText(/^Publicado .* para Grupo Sub 12 masculino A\./)).toBeVisible();
    const guardados = a.getByRole("table", { name: "Familias destinatarias" });
    await expect(guardados.getByRole("row", { name: /Familia Andrade/ })).toContainText("Sin abrir");
    await expect(guardados.getByRole("row", { name: /Familia Andrade/ })).toContainText("Pendiente · 0 intentos");
    await expect(a.getByRole("form", { name: "Editar borrador" })).toHaveCount(0);
    await captura(a, testInfo, "02-admin-publicado.png");

    // Repetir la publicación desde la API no duplica el aviso ni el envío.
    const api = createClient(url, publicable, opciones);
    expect((await api.auth.signInWithPassword({ email: "administracion@ejemplo.test", password })).error).toBeNull();
    const repetida = await api.rpc("admin_publicar_aviso", { p_aviso: avisoId, p_version: 2, p_destinatarios: familiasConfirmadas });
    expect(repetida.error).toBeNull();
    const enviosDelAviso = (await api.from("envios").select("familia_id").eq("aviso_id", avisoId)).data ?? [];
    expect(enviosDelAviso).toHaveLength(repetida.data as number);
    expect(new Set(enviosDelAviso.map((e) => e.familia_id)).size).toBe(enviosDelAviso.length);

    // 3. La familia Andrade lo ve como nuevo y lo abre.
    const andrade = await ingresar(browser, "familia.andrade@ejemplo.test", "/acceso", /\/familia\/inicio$/);
    const f = andrade.page;
    await expect(f.getByRole("link", { name: /aviso(s)? nuevo(s)? del club/ })).toBeVisible();
    await irA(f, "Familia", "Avisos");
    const tarjeta = f.getByRole("listitem").filter({ hasText: titulo });
    await expect(tarjeta).toContainText("Nuevo");
    await expect(tarjeta).toContainText("El jueves entrenamos en la Cancha 2.");
    await captura(f, testInfo, "03-familia-bandeja.png");
    await tarjeta.getByRole("link", { name: titulo }).click();
    await expect(f.getByRole("heading", { name: titulo, level: 1 })).toBeVisible();
    await expect(f.getByText("Lleven agua y canilleras.")).toBeVisible();
    await captura(f, testInfo, "04-familia-aviso.png");
    await f.getByRole("link", { name: "Volver a avisos" }).click();
    await expect(f.getByRole("listitem").filter({ hasText: titulo })).not.toContainText("Nuevo");
    await andrade.cerrar();

    // 4. Otra familia no lo ve ni abriendo el enlace; sin sesión, se pide acceso.
    const benitez = await ingresar(browser, "familia.benitez@ejemplo.test", "/acceso", /\/familia\/inicio$/);
    await benitez.page.goto("/familia/avisos");
    await expect(benitez.page.getByRole("heading", { name: "Avisos", level: 1 })).toBeVisible();
    await expect(benitez.page.getByText(titulo)).toHaveCount(0);
    const ajeno = await benitez.page.goto(`/familia/avisos/${avisoId}`);
    expect(ajeno?.status()).toBe(404);
    await expect(benitez.page.getByRole("heading", { name: "Aviso no disponible" })).toBeVisible();
    await expect(benitez.page.getByText("Lleven agua")).toHaveCount(0);
    await benitez.cerrar();

    const otra = createClient(url, publicable, opciones);
    expect((await otra.auth.signInWithPassword({ email: "familia.benitez@ejemplo.test", password })).error).toBeNull();
    expect((await otra.from("avisos").select("id").eq("id", avisoId)).data).toEqual([]);
    expect((await otra.rpc("admin_destinatarios_aviso", { p_aviso: avisoId })).error?.code).toBe("42501");
    const anonimo = createClient(url, publicable, opciones);
    expect((await anonimo.from("avisos").select("id").eq("id", avisoId)).error?.code).toBe("42501");
    const sinSesion = await browser.newContext();
    const s = await sinSesion.newPage();
    await s.goto(`/familia/avisos/${avisoId}`);
    await expect(s).toHaveURL(/\/acceso\?siguiente=/);
    await sinSesion.close();

    // 5. La administración ve la lectura y pausa la cola antes de procesar.
    await a.reload();
    await expect(a.getByRole("table", { name: "Familias destinatarias" }).getByRole("row", { name: /Familia Andrade/ })).toContainText("Visto");
    await a.getByRole("link", { name: "Ver la cola de envíos" }).click();
    await expect(a.getByRole("heading", { name: "Cola de envíos", level: 1 })).toBeVisible();
    const pausa = a.getByRole("form", { name: "Pausar cola" });
    await pausa.getByRole("button", { name: "Pausar cola" }).click();
    await expect(pausa.getByRole("alert")).toHaveText("Escribe el motivo de la pausa.");
    await pausa.getByLabel("Motivo de la pausa").fill(`Revisión del texto ${marca}`);
    await pausa.getByRole("button", { name: "Pausar cola" }).click();
    await expect(a.getByText(`En pausa · Revisión del texto ${marca}`)).toBeVisible();
    const procesar = a.getByRole("form", { name: "Procesar cola" });
    await procesar.getByRole("button", { name: "Procesar ahora" }).click();
    await expect(procesar.getByRole("alert")).toHaveText("La cola está en pausa. Reanúdala para procesar los envíos.");
    const envio = a.getByRole("listitem").filter({ hasText: `Familia Andrade · ${titulo}` });
    await expect(envio.getByText("Pendiente", { exact: true })).toBeVisible();
    await expect(envio).toContainText("intento 0 de 3");
    // La base tampoco entrega envíos mientras la cola está en pausa.
    expect((await api.rpc("admin_tomar_envios", { p_limite: 50 })).data).toEqual([]);
    await captura(a, testInfo, "05-admin-cola-pausada.png");

    // 6. Al reanudar, un fallo simulado deja el envío para reintento.
    await a.getByRole("form", { name: "Reanudar cola" }).getByRole("button", { name: "Reanudar cola" }).click();
    await expect(a.getByRole("form", { name: "Pausar cola" })).toBeVisible();
    await procesar.getByLabel("Simular un fallo del canal en este lote").check();
    await procesar.getByRole("button", { name: "Procesar ahora" }).click();
    await expect(procesar.getByRole("status")).toContainText("con fallo");
    await expect(envio.getByText("Pendiente", { exact: true })).toBeVisible();
    await expect(envio).toContainText("intento 1 de 3");
    await expect(envio).toContainText("Último error: Fallo simulado del canal.");
    await expect(envio).toContainText("Próximo intento");
    await expect(envio.getByRole("list", { name: "Intentos de Familia Andrade" })).toContainText("fallido");
    await captura(a, testInfo, "06-admin-fallo-simulado.png");

    // 7. Reintento: se adelanta y el siguiente lote lo entrega.
    await envio.getByRole("button", { name: "Reintentar ahora" }).click();
    await expect(envio).toContainText("En espera del próximo lote");
    await expect(procesar.getByLabel("Simular un fallo del canal en este lote")).not.toBeChecked();
    await procesar.getByRole("button", { name: "Procesar ahora" }).click();
    await expect(procesar.getByRole("status")).toContainText("entregado");
    await expect(envio.getByText("Enviado", { exact: true })).toBeVisible();
    const intentos = envio.getByRole("list", { name: "Intentos de Familia Andrade" }).getByRole("listitem");
    await expect(intentos).toHaveCount(2);
    await expect(intentos.nth(0)).toContainText("Intento 1");
    await expect(intentos.nth(0)).toContainText("fallido");
    await expect(intentos.nth(1)).toContainText("Intento 2");
    await expect(intentos.nth(1)).toContainText("enviado");
    await expect(envio.getByRole("button", { name: "Reintentar ahora" })).toHaveCount(0);
    await captura(a, testInfo, "07-admin-reintento-enviado.png");

    // 8. Recordatorio de pago: se prepara con la deuda y se omite al procesar
    // porque el cargo se anuló antes.
    const cargo = await api.rpc("admin_emitir_cargo", {
      p_asignacion: deuda.asignacion,
      p_desde: hoyEnQuito(),
      p_hasta: hoyEnQuito(),
      p_vence: hoyEnQuito(),
      p_importe_centavos: 6000,
      p_motivo: `Cargo de prueba ${marca}`,
      p_clave: crypto.randomUUID(),
    });
    expect(cargo.error).toBeNull();
    await a.reload();
    const previaRecordatorios = a.getByRole("table", { name: "Familias con saldo pendiente" });
    await expect(previaRecordatorios.getByRole("row", { name: new RegExp(deuda.familia) })).toContainText("$60.00");
    await expect(previaRecordatorios.getByRole("row", { name: new RegExp(deuda.familia) })).toContainText("Sin recordatorio");
    const preparar = a.getByRole("form", { name: "Preparar recordatorios" });
    await preparar.getByRole("button", { name: /Poner en cola/ }).click();
    await expect(preparar.getByRole("status")).toContainText("a la cola");
    await a.reload();
    await expect(previaRecordatorios.getByRole("row", { name: new RegExp(deuda.familia) })).toContainText("Ya en la cola");
    const recordatorio = a.getByRole("listitem").filter({ hasText: `${deuda.familia} · Recordatorio de pago` });
    await expect(recordatorio.getByText("Pendiente", { exact: true })).toBeVisible();
    expect((await api.rpc("admin_anular_cargo", { p_cargo: cargo.data, p_motivo: `Anulado en la prueba ${marca}` })).error).toBeNull();
    await procesar.getByRole("button", { name: "Procesar ahora" }).click();
    await expect(procesar.getByRole("status")).toBeVisible();
    await expect(recordatorio.getByText("Omitido", { exact: true })).toBeVisible();
    await expect(recordatorio).toContainText("La familia ya no reúne las condiciones del recordatorio.");
    await captura(a, testInfo, "08-admin-recordatorio-omitido.png");
    await admin.cerrar();
  });
});
