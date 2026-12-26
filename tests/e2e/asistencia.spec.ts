import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { diaEnQuito, lunesDe } from "../../src/modules/actividad/calendario/fechas";
import { irA } from "./navegar";

// T009: cronograma y asistencia con datos ficticios del Supabase local. El
// recorrido prepara un grupo propio con tres alumnos y tres sesiones (una de
// Ruiz que ya empezó, otra suya sin iniciar y una de Vega). Ruiz escribe el
// plan, guarda la asistencia por partes, añade a Mateo Andrade como invitado,
// registra una tardanza y una ausencia justificada y corrige una marca con
// motivo. Después se comprueba qué ve cada perfil.
const password = "prueba-leones-2026";
const administracion = "d0000000-0000-4000-8000-000000000001";
const ruiz = "e3000000-0000-4000-8000-000000000001";
const vega = "e3000000-0000-4000-8000-000000000003";
const cancha = "e2000000-0000-4000-8000-000000000001";

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  // Solo contra el Supabase local: el recorrido crea grupos, alumnos y sesiones.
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

function minutos(n: number) {
  return new Date(Date.now() + n * 60_000).toISOString();
}

type Fila = { id: string };

async function uno<T>(consulta: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await consulta;
  expect(error).toBeNull();
  return data as T;
}

// Datos ficticios propios de esta ejecución.
async function preparar(marca: string) {
  const { url, secreta } = entorno();
  const servicio = createClient(url, secreta, opciones);
  const sede = await uno<Fila>(servicio.from("sedes").select("id").eq("nombre", "Puembo").single());
  const categoria = await uno<Fila>(servicio.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single());
  const grupo = await uno<Fila>(
    servicio.from("grupos").insert({ sede_id: sede.id, categoria_id: categoria.id, nombre: `Asistencia ${marca}` }).select("id").single(),
  );
  const alumnos = await uno<Fila[]>(
    servicio
      .from("alumnos")
      .insert(["Ana", "Bruno", "Carla"].map((nombres) => ({ nombres, apellidos: `Prueba ${marca}`, categoria_id: categoria.id })))
      .select("id"),
  );
  const matriculas = await uno<Fila[]>(servicio.from("matriculas").insert(alumnos.map((a) => ({ alumno_id: a.id, sede_id: sede.id }))).select("id"));
  await uno(servicio.from("asignaciones_grupo").insert(matriculas.map((m) => ({ matricula_id: m.id, grupo_id: grupo.id, vigente_desde: minutos(-60 * 24) }))));
  const sesion = (inicio: number, entrenador: string, titulo: string) => ({
    tipo: "entrenamiento",
    grupo_id: grupo.id,
    titulo,
    inicio: minutos(inicio),
    fin: minutos(inicio + 90),
    cancha_id: cancha,
    entrenador_id: entrenador,
    creado_por: administracion,
  });
  const sesiones = await uno<(Fila & { inicio: string; titulo: string })[]>(
    servicio
      .from("sesiones")
      .insert([sesion(-15, ruiz, `Asistencia ${marca}`), sesion(60 * 48, ruiz, `Futura ${marca}`), sesion(-60, vega, `De Vega ${marca}`)])
      .select("id, inicio, titulo"),
  );
  const porTitulo = (t: string) => sesiones.find((s) => s.titulo === t)!;
  return { empezada: porTitulo(`Asistencia ${marca}`), futura: porTitulo(`Futura ${marca}`), deVega: porTitulo(`De Vega ${marca}`) };
}

test("asistencia: guardado parcial, invitado, tardanza, ausencia justificada, corrección y permisos", async ({ browser }, testInfo) => {
  test.setTimeout(180_000);
  const marca = `${testInfo.project.name === "móvil" ? "M" : "E"}${Date.now().toString(36)}`;
  const { empezada, futura, deVega } = await preparar(marca);
  const titulo = `Entrenamiento · Asistencia ${marca}`;
  const apellido = `Prueba ${marca}`;
  const nota = `Nota interna ${marca}`;
  const motivo = `Llegó después del calentamiento ${marca}`;

  // 1. Ruiz abre la sesión desde su calendario y escribe el plan.
  const entrenador = await ingresar(browser, "entrenador.ruiz@ejemplo.test", "/entrenador/acceso", /\/entrenador\/calendario$/);
  const p = entrenador.page;
  await p.goto(`/entrenador/calendario?semana=${lunesDe(diaEnQuito(empezada.inicio))}`);
  await p.getByRole("link", { name: titulo }).click();
  await expect(p).toHaveURL(`/entrenador/sesiones/${empezada.id}`);
  await expect(p.getByRole("heading", { name: titulo })).toBeVisible();
  const plan = p.getByRole("form", { name: "Plan de la sesión" });
  await plan.getByLabel("Objetivos y ejercicios").fill("Calentamiento con balón\nRondos 4 contra 2\nDefinición");
  await plan.getByRole("button", { name: "Guardar plan" }).click();
  await expect(plan.getByRole("status")).toHaveText("Plan guardado.");

  // 2. Guardado parcial: Ana presente y Bruno tarde; Carla queda pendiente.
  const asistencia = p.getByRole("form", { name: "Asistencia" });
  const fila = (nombre: string) => asistencia.getByRole("group", { name: new RegExp(`^${nombre}`) });
  await expect(asistencia.getByText("0 de 3 con marca · 3 pendientes")).toBeVisible();
  await fila(`Ana ${apellido}`).getByLabel("Presente").check();
  await fila(`Bruno ${apellido}`).getByLabel("Tarde").check();
  await asistencia.getByLabel(`Nota interna de Bruno ${apellido}`).fill("Llegó 15 minutos tarde");
  await asistencia.getByRole("button", { name: "Guardar asistencia" }).click();
  await expect(asistencia.getByRole("status")).toHaveText("Se guardaron 2 marcas.");
  await expect(asistencia.getByText("2 de 3 con marca · 1 pendiente")).toBeVisible();
  await captura(p, testInfo, "01-entrenador-guardado-parcial.png");

  // 3. Se retoma la lista: lo guardado sigue ahí. Carla con ausencia justificada
  // y Mateo Andrade, de otro grupo, como invitado.
  await p.reload();
  await expect(asistencia.getByText("2 de 3 con marca · 1 pendiente")).toBeVisible();
  await expect(fila(`Ana ${apellido}`).getByLabel("Presente")).toBeChecked();
  await expect(fila(`Bruno ${apellido}`).getByLabel("Tarde")).toBeChecked();
  await expect(fila(`Carla ${apellido}`)).toContainText("Pendiente");
  await fila(`Carla ${apellido}`).getByLabel("Ausencia justificada").check();
  await asistencia.getByLabel(`Nota interna de Carla ${apellido}`).fill("Cita médica");
  await asistencia.getByLabel("Añadir invitado").selectOption({ label: "Mateo Andrade (Sub 12 masculino)" });
  await asistencia.getByRole("button", { name: "Añadir a la lista" }).click();
  await expect(fila("Mateo Andrade")).toContainText("Invitado");
  await fila("Mateo Andrade").getByLabel("Presente").check();
  await expect(asistencia.getByLabel("Motivo de la corrección")).toHaveCount(0);
  await asistencia.getByRole("button", { name: "Guardar asistencia" }).click();
  await expect(asistencia.getByRole("status")).toHaveText("Se guardaron 2 marcas.");
  await expect(asistencia.getByText("4 de 4 con marca")).toBeVisible();
  await expect(asistencia.getByRole("listitem").filter({ hasText: "Mateo Andrade" })).toContainText("Guardado por Diego Ruiz");
  await captura(p, testInfo, "02-entrenador-invitado-y-justificada.png");

  // 4. Corrección: Mateo llegó tarde. Cambiar una marca guardada pide motivo.
  await fila("Mateo Andrade").getByLabel("Tarde").check();
  await asistencia.getByLabel("Nota interna de Mateo Andrade").fill(nota);
  await asistencia.getByRole("button", { name: "Guardar asistencia" }).click();
  await expect(asistencia.getByRole("alert")).toHaveText("Escribe el motivo de la corrección.");
  await asistencia.getByLabel("Motivo de la corrección").fill(motivo);
  await asistencia.getByRole("button", { name: "Guardar asistencia" }).click();
  await expect(asistencia.getByRole("status")).toHaveText("Se guardó 1 marca.");
  await expect(asistencia.getByLabel("Motivo de la corrección")).toHaveCount(0);
  const historial = p.getByRole("list", { name: "Historial de asistencia" });
  await expect(historial.getByRole("listitem").first()).toContainText("Mateo Andrade: Presente → Tarde");
  await expect(historial.getByRole("listitem").first()).toContainText(`Motivo: ${motivo}`);
  await expect(historial.getByRole("listitem").first()).toContainText("Por Diego Ruiz");
  await captura(p, testInfo, "03-entrenador-correccion.png");

  // 5. Una sesión sin iniciar no lleva asistencia; la de otra responsable no se abre.
  await p.goto(`/entrenador/sesiones/${futura.id}`);
  await expect(p.getByText("La asistencia se registra cuando empiece la sesión.")).toBeVisible();
  await expect(p.getByRole("form", { name: "Asistencia" })).toHaveCount(0);
  await captura(p, testInfo, "04-entrenador-sesion-sin-iniciar.png");
  await p.goto(`/entrenador/sesiones/${deVega.id}`);
  await expect(p.getByRole("heading", { name: "Sesión no encontrada" })).toBeVisible();
  await entrenador.cerrar();

  const otra = await ingresar(browser, "entrenadora.vega@ejemplo.test", "/entrenador/acceso", /\/entrenador\/calendario$/);
  await otra.page.goto(`/entrenador/sesiones/${empezada.id}`);
  await expect(otra.page.getByRole("heading", { name: "Sesión no encontrada" })).toBeVisible();
  await expect(otra.page.getByText(`Ana ${apellido}`)).toHaveCount(0);
  await otra.cerrar();

  // 6. La familia Andrade ve la marca corregida de Mateo, sin notas ni motivo.
  const familia = await ingresar(browser, "familia.andrade@ejemplo.test", "/acceso", /\/familia\/inicio$/);
  await irA(familia.page, "Familia", "Asistencia");
  const mateo = familia.page.getByRole("list", { name: "Asistencia de Mateo Andrade" }).getByRole("listitem").filter({ hasText: titulo });
  await expect(mateo).toContainText("Tarde");
  await expect(mateo).toContainText("Invitado");
  await expect(familia.page.getByText(nota)).toHaveCount(0);
  await expect(familia.page.getByText(motivo)).toHaveCount(0);
  await expect(familia.page.getByText(apellido)).toHaveCount(0);
  await captura(familia.page, testInfo, "05-familia-asistencia.png");
  const ajena = await familia.page.goto(`/entrenador/sesiones/${empezada.id}`);
  expect(ajena?.status()).toBe(404);
  await familia.cerrar();

  // Desde la API, la familia tampoco registra ni lee notas internas.
  const { url, publicable } = entorno();
  const cliente = createClient(url, publicable, opciones);
  expect((await cliente.auth.signInWithPassword({ email: "familia.andrade@ejemplo.test", password })).error).toBeNull();
  const intento = await cliente.rpc("guardar_asistencia", {
    p_sesion: empezada.id,
    p_operacion: crypto.randomUUID(),
    p_marcas: [{ alumno_id: "a0000000-0000-4000-8000-0000000000a1", estado: "presente", version: 0 }],
    p_motivo: null,
  });
  expect(intento.error?.code).toBe("42501");
  expect((await cliente.from("asistencias").select("nota_interna")).error?.code).toBe("42501");

  // 7. Otra familia no ve la asistencia de Mateo.
  const benitez = await ingresar(browser, "familia.benitez@ejemplo.test", "/acceso", /\/familia\/inicio$/);
  await benitez.page.goto("/familia/asistencia");
  await expect(benitez.page.getByRole("heading", { name: "Asistencia", level: 1 })).toBeVisible();
  await expect(benitez.page.getByText(titulo)).toHaveCount(0);
  await expect(benitez.page.getByText("Mateo Andrade")).toHaveCount(0);
  await benitez.cerrar();

  // 8. La administración revisa la asistencia, las notas y el historial.
  const admin = await ingresar(browser, "administracion@ejemplo.test", "/admin/acceso", /\/admin\/alumnos$/);
  await admin.page.goto(`/admin/calendario/sesiones/${empezada.id}`);
  const revision = admin.page.getByRole("form", { name: "Asistencia" });
  await expect(revision.getByRole("group", { name: /^Mateo Andrade/ }).getByLabel("Tarde")).toBeChecked();
  await expect(revision.getByLabel("Nota interna de Mateo Andrade")).toHaveValue(nota);
  await expect(admin.page.getByRole("list", { name: "Historial de asistencia" })).toContainText(`Carla ${apellido}: Ausencia justificada`);
  await captura(admin.page, testInfo, "06-admin-revision.png");
  await admin.cerrar();
});
