import { createHmac, randomInt, randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Browser, type Page, type TestInfo } from "@playwright/test";
import { irA } from "./navegar";

// T025: canal de WhatsApp en modo simulación. Familias, números y cargos
// ficticios creados por cada prueba en el Supabase local. El webhook se
// prueba con cuerpos firmados con el WA_APP_SECRET local de .env.local: nada
// sale a la red.
const password = "prueba-leones-2026";
const administracion = "administracion@ejemplo.test";
const andrade = "familia.andrade@ejemplo.test";
const administracionId = "d0000000-0000-4000-8000-000000000001";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

function entorno() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  expect(process.env.WA_APP_SECRET, "npm run db:env genera WA_APP_SECRET local").toBeTruthy();
  return { url, secreta: process.env.SUPABASE_SECRET_KEY!, appSecret: process.env.WA_APP_SECRET!, verifyToken: process.env.WA_VERIFY_TOKEN! };
}

// El canal es único (configuración, tarifas, presupuesto): una prueba a la vez.
async function conTurno<T>(fn: () => Promise<T>): Promise<T> {
  const ruta = join(tmpdir(), "hope-team-whatsapp.lock");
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
  // Contra el ancho del dispositivo: en móvil un desborde agranda también innerWidth.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(nombre), fullPage: true });
}

function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
}

function sumarDias(fecha: string, dias: number) {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

// Número ficticio ecuatoriano único para la prueba.
function numeroFicticio() {
  return `+5939${randomInt(10_000_000, 99_999_999)}`;
}

// Familia con un alumno, matrícula y un cargo pendiente. Opcionalmente con
// una cuenta propia para ingresar al portal.
async function familiaFicticia(servicio: SupabaseClient, nombre: string, importe: number, conCuenta: boolean) {
  const familia = randomUUID();
  const alumno = randomUUID();
  const plan = randomUUID();
  const matricula = randomUUID();
  const asignacion = randomUUID();
  const alta = "2026-01-01T00:00:00Z";
  const { data: categoria } = await servicio.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const { data: sede } = await servicio.from("sedes").select("id").limit(1).single();
  const pasos: [string, object][] = [
    ["familias", { id: familia, nombre, creado_en: alta }],
    ["alumnos", { id: alumno, nombres: "Bruno", apellidos: nombre.replace("Familia ", ""), categoria_id: categoria!.id }],
    ["familia_alumnos", { familia_id: familia, alumno_id: alumno, vigente_desde: alta }],
    ["planes", { id: plan, nombre: `Plan WhatsApp ${nombre}`, tipo: "mensualidad", periodicidad: "mensual" }],
    ["matriculas", { id: matricula, alumno_id: alumno, sede_id: sede!.id, fecha_alta: alta }],
    ["matricula_planes", { id: asignacion, matricula_id: matricula, plan_id: plan, vigente_desde: "2026-01-01" }],
  ];
  for (const [tabla, fila] of pasos) expect((await servicio.from(tabla).insert(fila)).error, tabla).toBeNull();
  const hoy = hoyEnQuito();
  const cargo = {
    id: randomUUID(),
    matricula_id: matricula,
    alumno_id: alumno,
    asignacion_id: asignacion,
    plan_id: plan,
    plan_nombre: `Plan WhatsApp ${nombre}`,
    periodo_desde: hoy,
    periodo_hasta: sumarDias(hoy, 5),
    vence_el: sumarDias(hoy, 5),
    modo: "manual",
    motivo_importe: "Dato ficticio de WhatsApp",
    importe_centavos: importe,
    emitido_por: administracionId,
    clave_operacion: randomUUID(),
  };
  expect((await servicio.from("cargos").insert(cargo)).error).toBeNull();
  let email: string | null = null;
  let usuario = administracionId;
  if (conCuenta) {
    email = `familia.wa.${randomUUID().slice(0, 8)}@ejemplo.test`;
    const creado = await servicio.auth.admin.createUser({ email, password, email_confirm: true });
    expect(creado.error).toBeNull();
    usuario = creado.data.user!.id;
    expect((await servicio.from("familia_miembros").insert({ familia_id: familia, user_id: usuario, vigente_desde: alta })).error).toBeNull();
  }
  return { familia, alumno, email, usuario };
}

// Tarifas de ejemplo para el modo simulación, solo si faltan. No son precios
// verificados: la prueba necesita una tarifa vigente para no bloquear el envío.
async function tarifaDeEjemplo(servicio: SupabaseClient, categoria: "utility" | "service", micros: number) {
  const { data } = await servicio.from("wa_tarifas").select("id").eq("prefijo", "+593").eq("categoria", categoria).is("vigente_hasta", null);
  if ((data ?? []).length > 0) return false;
  const fila = {
    mercado: "Ecuador (ejemplo de prueba)",
    prefijo: "+593",
    categoria,
    micros,
    vigente_desde: "2026-01-01",
    fuente_url: "https://business.whatsapp.com/products/platform-pricing",
    verificada_en: "2026-12-20",
    nota: "Dato de prueba local, no verificado.",
  };
  expect((await servicio.from("wa_tarifas").insert(fila)).error).toBeNull();
  return true;
}

function webhook(appSecret: string, telefono: string, mensaje: Record<string, unknown>, wamid = `wamid.e2e.${randomUUID()}`) {
  const cuerpo = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "0",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "593990000000", phone_number_id: process.env.WA_TEST_PHONE_NUMBER_ID ?? "0" },
              contacts: [{ wa_id: telefono.slice(1), profile: { name: "Prueba" } }],
              messages: [{ from: telefono.slice(1), id: wamid, timestamp: String(Math.floor(Date.now() / 1000)), ...mensaje }],
            },
          },
        ],
      },
    ],
  });
  const firma = `sha256=${createHmac("sha256", appSecret).update(cuerpo).digest("hex")}`;
  return { cuerpo, firma, wamid };
}

async function enviarWebhook(request: APIRequestContext, w: { cuerpo: string; firma: string }) {
  const r = await request.post("/api/whatsapp/webhook", { data: w.cuerpo, headers: { "content-type": "application/json", "x-hub-signature-256": w.firma } });
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as { entradas: number; repetidas: number; respuestas: number };
}

async function respuestas(servicio: SupabaseClient, telefono: string) {
  const { data, error } = await servicio
    .from("wa_envios")
    .select("estado, contenido, contacto_id, familia_id, categoria, creado_en")
    .eq("telefono", telefono)
    .eq("proposito", "consultas")
    .order("creado_en", { ascending: true })
    .order("clave", { ascending: true });
  expect(error).toBeNull();
  return data as { estado: string; contenido: { texto: string }; contacto_id: string | null; familia_id: string | null; categoria: string }[];
}

test("webhook: verificación de suscripción, firma sobre el cuerpo crudo y rechazo sin firma", async ({ request }) => {
  const { appSecret, verifyToken } = entorno();
  const ok = await request.get(`/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(verifyToken)}&hub.challenge=4815162342`);
  expect(ok.status()).toBe(200);
  expect(await ok.text()).toBe("4815162342");
  expect((await request.get("/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=1")).status()).toBe(403);

  const w = webhook(appSecret, numeroFicticio(), { type: "text", text: { body: "hola" } });
  const sinFirma = await request.post("/api/whatsapp/webhook", { data: w.cuerpo, headers: { "content-type": "application/json" } });
  expect(sinFirma.status()).toBe(401);
  const alterado = await request.post("/api/whatsapp/webhook", { data: w.cuerpo.replace("hola", "hola!"), headers: { "content-type": "application/json", "x-hub-signature-256": w.firma } });
  expect(alterado.status()).toBe(401);
  const otraClave = `sha256=${createHmac("sha256", "otra-clave").update(w.cuerpo).digest("hex")}`;
  expect((await request.post("/api/whatsapp/webhook", { data: w.cuerpo, headers: { "content-type": "application/json", "x-hub-signature-256": otraClave } })).status()).toBe(401);
  // Los programadores y el diagnóstico exigen el secreto del servidor.
  expect((await request.post("/api/whatsapp/programador")).status()).toBe(401);
  expect((await request.post("/api/whatsapp/diagnostico", { headers: { authorization: "Bearer otro" } })).status()).toBe(401);
});

test("familia confirma su número desde el portal, consulta por WhatsApp, retira la autorización y se da de baja", async ({ browser, request }, testInfo) => {
  test.setTimeout(180_000);
  await conTurno(async () => {
    const { url, secreta, appSecret } = entorno();
    const servicio = createClient(url, secreta, opciones);
    await tarifaDeEjemplo(servicio, "service", 0);
    const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
    const f = await familiaFicticia(servicio, `Familia WA ${marca}`, 4500, true);
    const telefono = numeroFicticio();

    const { page, cerrar } = await ingresar(browser, f.email!, "/acceso", /\/familia\/inicio$/);
    await irA(page, "Familia", "WhatsApp");
    await expect(page.getByRole("heading", { level: 1, name: "WhatsApp" })).toBeVisible();
    const formulario = page.getByRole("form", { name: "Vincular número de WhatsApp" });
    await formulario.getByLabel("Tu número de WhatsApp").fill(`0${telefono.slice(4)}`);
    await formulario.getByLabel(/Consultas por WhatsApp/).check();
    // Sin aceptar no se crea el código.
    await formulario.getByRole("button", { name: "Obtener código" }).click();
    await expect(formulario.getByRole("alert")).toHaveText(/Confirma que este número es tuyo/);
    await formulario.getByLabel(/El número es mío/).check();
    await formulario.getByRole("button", { name: "Obtener código" }).click();
    const codigo = page.locator(".wa-codigo-valor");
    await expect(codigo).toHaveText(/^LEONES \d{6}$/);
    const texto = (await codigo.textContent())!;
    await captura(page, testInfo, "01-familia-codigo.png");
    // La base guarda solo el hash del código.
    const { data: desafio } = await servicio.from("wa_desafios").select("codigo_hash, telefono").eq("telefono", telefono).single();
    expect(desafio!.codigo_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(desafio!.codigo_hash).not.toContain(texto.slice(-6));

    // Un código equivocado no confirma; el correcto sí, desde ese número.
    await enviarWebhook(request, webhook(appSecret, telefono, { type: "text", text: { body: "LEONES 000000" } }));
    await enviarWebhook(request, webhook(appSecret, telefono, { type: "text", text: { body: texto } }));
    await page.reload();
    const tarjeta = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: telefono }) });
    await expect(tarjeta.getByText("Confirmado", { exact: true })).toBeVisible();
    await expect(tarjeta.getByRole("list", { name: `Autorizaciones de ${telefono}` }).getByText("Autorizado", { exact: true })).toHaveCount(4);
    let r = await respuestas(servicio, telefono);
    expect(r.map((x) => x.contenido.texto).join("\n")).toMatch(/quedó vinculado/);

    // Consulta de saldo: respuesta en la cola, entregada en simulación, solo con datos de su cuenta.
    const saldo = webhook(appSecret, telefono, { type: "text", text: { body: "Saldo" } });
    // Simula la caída del primer trabajador justo después de guardar el wamid.
    const registrada = await servicio.rpc("servicio_wa_entrada", {
      p_wamid: saldo.wamid, p_telefono: telefono, p_tipo: "text", p_texto: "Saldo",
      p_respuesta_id: null, p_ocurrido: new Date().toISOString(),
    });
    expect(registrada.error).toBeNull();
    expect(registrada.data).toBe(true);
    const antes = r.length;
    const reintentos = await Promise.all([enviarWebhook(request, saldo), enviarWebhook(request, saldo)]);
    expect(reintentos.reduce((n, intento) => n + intento.respuestas, 0)).toBe(1);
    expect(await respuestas(servicio, telefono)).toHaveLength(antes + 1);
    r = await respuestas(servicio, telefono);
    const ultima = r.at(-1)!;
    expect(ultima.contenido.texto).toContain("$45.00");
    expect(ultima.estado).toBe("entregado");
    expect(ultima.categoria).toBe("service");
    expect(ultima.familia_id).toBe(f.familia);
    // Meta reintenta el mismo mensaje: no se responde dos veces.
    const repetido = await enviarWebhook(request, saldo);
    expect(repetido.repetidas).toBe(1);
    expect(await respuestas(servicio, telefono)).toHaveLength(r.length);

    // Otro número sin vínculo no recibe datos.
    const ajeno = numeroFicticio();
    await enviarWebhook(request, webhook(appSecret, ajeno, { type: "text", text: { body: "saldo" } }));
    const deAjeno = (await respuestas(servicio, ajeno)).map((x) => x.contenido.texto).join("\n");
    expect(deAjeno).toContain("no está vinculado");
    expect(deAjeno).not.toContain("$");

    // Retira las consultas: el bot deriva al portal.
    await tarjeta.getByRole("form", { name: /Retirar Consultas por WhatsApp/ }).getByRole("button", { name: "Retirar" }).click();
    await expect(tarjeta.getByText("No autorizado", { exact: true })).toHaveCount(1);
    await enviarWebhook(request, webhook(appSecret, telefono, { type: "text", text: { body: "saldo" } }));
    expect((await respuestas(servicio, telefono)).at(-1)!.contenido.texto).toContain("actívalas en el portal");

    // Una foto no se descarga ni se acepta como comprobante.
    await enviarWebhook(request, webhook(appSecret, telefono, { type: "image", image: { id: "media-e2e", mime_type: "image/jpeg" } }));
    expect((await respuestas(servicio, telefono)).at(-1)!.contenido.texto).toContain("No recibimos archivos");

    // BAJA desde WhatsApp: inmediata.
    await enviarWebhook(request, webhook(appSecret, telefono, { type: "text", text: { body: "BAJA" } }));
    await page.reload();
    await expect(tarjeta.getByText("Baja", { exact: true })).toBeVisible();
    await expect(page.getByRole("list").filter({ hasText: "retiró" }).first()).toBeVisible();
    await captura(page, testInfo, "02-familia-baja.png");
    await cerrar();

    // Otra familia no ve ese número ni sus autorizaciones.
    const otra = await ingresar(browser, andrade, "/acceso", /\/familia\/inicio$/);
    await otra.page.goto("/portal/whatsapp");
    await expect(otra.page.getByText(telefono)).toHaveCount(0);
    expect((await otra.page.request.get("/admin/whatsapp")).status()).toBe(404);
    await otra.cerrar();
  });
});

test("administración: plantilla aprobada, regla con el editor visual, simulación de 30 días, cola e historial", async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  await conTurno(async () => {
    const { url, secreta } = entorno();
    const servicio = createClient(url, secreta, opciones);
    await tarifaDeEjemplo(servicio, "service", 0);
    const marca = `${testInfo.project.name === "móvil" ? "Movil" : "Escritorio"} ${Date.now().toString(36)}`;
    const nombreFamilia = `Familia Regla ${marca}`;
    const f = await familiaFicticia(servicio, nombreFamilia, 6000, true);
    const telefono = numeroFicticio();
    const { data: contacto } = await servicio.from("wa_contactos").insert({ familia_id: f.familia, user_id: f.usuario, telefono }).select("id").single();
    expect((await servicio.from("wa_consentimientos").insert({ contacto_id: contacto!.id, finalidad: "cobros", otorgado: true, origen: "portal", actor: f.usuario, texto_version: "C1" })).error).toBeNull();

    const { page, cerrar } = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
    await irA(page, "Administración", "WhatsApp");
    await expect(page.getByText("Producción no está disponible.")).toBeVisible();
    // Pasar a pruebas exige las variables de Meta en el servidor.
    const modo = page.getByRole("form", { name: "Cambiar modo" });
    await modo.getByLabel("Pruebas con Meta").check();
    await modo.getByRole("button", { name: "Cambiar modo" }).click();
    await expect(modo.getByRole("alert")).toHaveText(/Faltan variables del servidor/);
    await expect(modo.getByLabel("Producción (no disponible)")).toBeDisabled();
    await captura(page, testInfo, "03-admin-resumen.png");

    // Tarifa utility desde la interfaz si falta (el solape se rechaza).
    const secciones = page.getByRole("navigation", { name: "Secciones de WhatsApp" });
    await secciones.getByRole("link", { name: "Tarifas" }).click();
    const { data: utility } = await servicio.from("wa_tarifas").select("id").eq("prefijo", "+593").eq("categoria", "utility").is("vigente_hasta", null);
    if ((utility ?? []).length === 0) {
      const form = page.getByRole("form", { name: "Registrar tarifa" });
      await form.getByLabel("Mercado (como lo nombra Meta)").fill("Ecuador (ejemplo de prueba)");
      await form.getByLabel("Precio por mensaje (USD)").fill("0.0113");
      await form.getByLabel("Verificada el").fill(hoyEnQuito());
      await form.getByLabel("Vigente desde").fill("2026-01-01");
      await form.getByLabel("Enlace oficial de Meta").fill("https://business.whatsapp.com/products/platform-pricing");
      await form.getByLabel("Nota").fill("Ejemplo local para la simulación; no verificado.");
      await form.getByRole("button", { name: "Guardar tarifa" }).click();
      await expect(form.getByRole("status")).toHaveText("Tarifa guardada.");
    }
    await expect(page.getByRole("table").getByText("Utilidad")).toBeVisible();

    // Plantilla aprobada en Meta (registrado a mano por la administración).
    await secciones.getByRole("link", { name: "Plantillas" }).click();
    const plantilla = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "leones_saldo_pendiente · v1" }) });
    await plantilla.getByText("Registrar estado en Meta").click();
    await plantilla.getByLabel("Estado", { exact: true }).selectOption("aprobada");
    await plantilla.getByRole("button", { name: "Registrar estado" }).click();
    await expect(plantilla.locator(".status-tag")).toHaveText("Aprobada por Meta");

    // Regla nueva con el editor visual: cobros, hoy, solo la familia de la prueba.
    await secciones.getByRole("link", { name: "Reglas" }).click();
    await page.getByRole("link", { name: "Nueva regla" }).click();
    const nombreRegla = `Saldo ${marca}`;
    await page.getByLabel("Nombre de la regla").fill(nombreRegla);
    await page.getByLabel("Se envía").selectOption("fecha");
    await page.getByLabel("Fecha", { exact: true }).fill(hoyEnQuito());
    await page.getByLabel("Hora (Quito)").fill("00:00");
    await page.getByRole("button", { name: "Añadir condición" }).click();
    await page.getByLabel("Dato").selectOption("familia");
    await page.getByLabel("Familia", { exact: true }).selectOption({ label: nombreFamilia });
    await page.getByRole("button", { name: "Añadir subgrupo" }).click();
    await page.getByRole("group", { name: "Subgrupo 2" }).getByRole("button", { name: "Añadir condición" }).click();
    await page.getByRole("group", { name: "Subgrupo 2" }).getByLabel("Dato").selectOption("deuda");
    await page.getByRole("group", { name: "Subgrupo 2" }).getByLabel("Importe (USD)").fill("10");
    await page.getByLabel("Enviar desde (Quito)").fill("00:00");
    await page.getByLabel("Enviar hasta (Quito)").fill("23:59");
    await page.getByLabel("Domingo").check();
    await captura(page, testInfo, "04-admin-editor-regla.png");
    await page.getByRole("button", { name: "Crear regla en borrador" }).click();
    await expect(page.getByRole("heading", { level: 1, name: nombreRegla })).toBeVisible();

    // Simulación de 30 días: un mensaje a una familia, con su costo.
    await page.getByRole("button", { name: "Simular 30 días" }).click();
    const simulacion = page.locator(".wa-simulacion");
    await expect(simulacion).toContainText("1 mensaje a 1 familia");
    await expect(simulacion).toContainText("US$ 0.0113");
    await captura(page, testInfo, "05-admin-simulacion.png");

    // Un cambio crea la versión 2; restaurar la 1 crea la 3.
    await page.getByLabel("Nota del cambio (opcional)").fill("Prueba de versiones");
    await page.getByRole("button", { name: "Guardar nueva versión" }).click();
    await expect(page.getByRole("heading", { name: "Versión 2 (actual)" })).toBeVisible();
    await page.getByRole("button", { name: "Restaurar versión 1" }).click();
    await expect(page.getByRole("heading", { name: "Versión 3 (actual)" })).toBeVisible();

    await page.getByRole("form", { name: "Activar regla" }).getByRole("button", { name: "Activar" }).click();
    await expect(page.getByText("Activa", { exact: true })).toBeVisible();

    // Planificar y procesar: la cola entrega en simulación y reserva el costo.
    await page.goto("/admin/whatsapp/historial");
    await page.getByRole("button", { name: "Planificar y procesar ahora" }).click();
    await expect(page.getByRole("form", { name: "Planificar y procesar" }).getByRole("status")).toContainText("reglas activas");
    await page.getByLabel("Regla", { exact: true }).selectOption({ label: nombreRegla });
    await page.getByRole("search").getByRole("button", { name: "Buscar" }).click();
    await expect(page).toHaveURL(/[?&]regla=/);
    await expect(page.getByRole("status").filter({ hasText: /^1 envío$/ })).toBeVisible();
    const envio = page.getByRole("list", { name: "Envíos" }).getByRole("listitem").first();
    await expect(envio).toContainText(nombreFamilia);
    await expect(envio).toContainText("Entregado");
    await expect(envio).toContainText("US$ 0.0113 (consumido)");
    await captura(page, testInfo, "06-admin-historial.png");
    // Un segundo proceso no duplica el envío.
    await page.getByRole("button", { name: "Planificar y procesar ahora" }).click();
    await expect(page.getByRole("form", { name: "Planificar y procesar" }).getByRole("status")).toContainText("reglas activas");
    const { data: enCola } = await servicio.from("wa_envios").select("id").eq("telefono", telefono);
    expect(enCola).toHaveLength(1);

    // Archivar la regla deja de planificarla.
    await page.goto("/admin/whatsapp/reglas");
    await page.getByRole("link", { name: nombreRegla }).click();
    await page.getByRole("form", { name: "Archivar regla" }).getByRole("button", { name: "Archivar" }).click();
    await expect(page.getByText("Archivada", { exact: true })).toBeVisible();
    await cerrar();
  });
});

test("simulador aislado del bot y diagnóstico sin credenciales", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const { page, cerrar } = await ingresar(browser, administracion, "/admin/acceso", /\/admin\/alumnos$/);
  await page.goto("/admin/whatsapp/simulador");
  const chat = page.getByRole("form", { name: "Mensaje simulado" });
  await chat.getByRole("textbox", { name: "Mensaje" }).fill("hola");
  await chat.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByRole("list", { name: "Conversación" })).toContainText("¿Qué quieres consultar?");
  await page.getByRole("group", { name: "Opciones del último mensaje" }).getByRole("button", { name: "Asistencia" }).click();
  await expect(page.getByRole("list", { name: "Conversación" })).toContainText("¿de quién?");
  await page.getByRole("group", { name: "Opciones del último mensaje" }).getByRole("button").first().click();
  await expect(page.getByRole("list", { name: "Conversación" })).toContainText("Asistencia reciente de");
  // Número compartido por dos familias: sin datos, al portal.
  await chat.getByLabel("Escribe desde").selectOption({ index: 1 });
  await chat.getByRole("textbox", { name: "Mensaje" }).fill("saldo");
  await chat.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByRole("list", { name: "Conversación" })).toContainText("más de una cuenta familiar");
  await page.getByRole("button", { name: "Evaluar reglas" }).click();
  await expect(page.locator(".wa-plan, .empty-note").first()).toBeVisible();
  await captura(page, testInfo, "07-admin-simulador.png");

  await page.goto("/admin/whatsapp/diagnostico");
  await expect(page.getByRole("listitem").filter({ hasText: "WA_TEST_TOKEN" })).toContainText("Ausente");
  await page.getByRole("button", { name: "Ejecutar diagnóstico" }).click();
  await expect(page.locator(".wa-diagnostico").first()).toContainText("Pruebas pendientes");
  await page.getByLabel(/Confirmo que el destinatario/).check();
  await page.getByRole("button", { name: "Comprobar y enviar si procede" }).click();
  await expect(page.getByText("No se envió nada: faltan condiciones.")).toBeVisible();
  await captura(page, testInfo, "08-admin-diagnostico.png");
  await cerrar();
});
