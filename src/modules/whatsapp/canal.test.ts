import { describe, expect, it, vi } from "vitest";
import { interpretar, responder, type DatosBot } from "./bot";
import { despachar, mensajeDe, type Cola, type Tomado } from "./despacho";
import { crearMundoFicticio, datosBotFicticios, type EstadoSimulador } from "./ficticio";
import { clasificarFallo, clasificarRespuesta, cuerpoMensaje, diagnosticar, enviarAMeta, leerEntornoMeta, presencia, type EntornoMeta } from "./meta";
import { planDePrueba } from "./prueba";
import { desdeMexico } from "./tiempo";
import { crearTransporte, crearTransporteSimulado, ProduccionDeshabilitada } from "./transporte";
import { firmaValida, firmar, leerWebhook, verificarSuscripcion } from "./webhook";

const destinatario = "+593991112233";
const entorno: EntornoMeta = {
  token: "EAAprueba",
  wabaId: "100000000000001",
  phoneNumberId: "200000000000002",
  appSecret: "secreto-de-prueba",
  verifyToken: "verificar",
  graphVersion: "v26.0",
  testRecipients: destinatario,
  webhookUrl: "https://ejemplo.test/api/whatsapp/webhook",
  allowTestSend: true,
};

function fetchFalso(respuesta: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(respuesta), { status, headers: { "content-type": "application/json" } }));
}

describe("modos del canal", () => {
  it("la simulación no usa la red en ningún caso", async () => {
    const red = fetchFalso({ messages: [{ id: "wamid.X" }] });
    const t = crearTransporte("simulacion", entorno, red as unknown as typeof fetch);
    const r = await t.enviar(destinatario, { tipo: "texto", texto: "hola" }, "envio:x:1");
    expect(r).toEqual({ resultado: "aceptado", wamid: "sim.envio:x:1" });
    expect(red).not.toHaveBeenCalled();
  });

  it("pruebas: bloquea sin habilitación explícita o fuera de la lista, antes de llamar a Meta", async () => {
    const red = fetchFalso({ messages: [{ id: "wamid.X" }] });
    const sinPermiso = crearTransporte("pruebas", { ...entorno, allowTestSend: false }, red as unknown as typeof fetch);
    expect(await sinPermiso.enviar(destinatario, { tipo: "texto", texto: "x" }, "r")).toMatchObject({ resultado: "permanente", codigo: "pruebas_no_habilitadas" });
    const t = crearTransporte("pruebas", entorno, red as unknown as typeof fetch);
    expect(await t.enviar("+525500000001", { tipo: "texto", texto: "x" }, "r")).toMatchObject({ resultado: "permanente", codigo: "destinatario_no_autorizado" });
    expect(red).not.toHaveBeenCalled();
    expect(await t.enviar(destinatario, { tipo: "texto", texto: "x" }, "envio:abc:1")).toEqual({ resultado: "aceptado", wamid: "wamid.X", http: 200 });
    expect(red).toHaveBeenCalledTimes(1);
    const [url, init] = red.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v26.0/200000000000002/messages");
    expect(JSON.parse(String(init.body))).toMatchObject({ to: "593991112233", biz_opaque_callback_data: "envio:abc:1" });
  });

  it("producción está deshabilitada por código", () => {
    expect(() => crearTransporte("produccion", entorno, fetch)).toThrow(ProduccionDeshabilitada);
  });

  it("presencia de variables sin exponer valores", () => {
    const env = { WA_TEST_TOKEN: "EAAsecreto", WA_ALLOW_TEST_SEND: "1" };
    const p = presencia(env);
    expect(p).toMatchObject({ WA_TEST_TOKEN: true, WA_TEST_WABA_ID: false, WA_ALLOW_TEST_SEND: false });
    expect(JSON.stringify(p)).not.toContain("EAAsecreto");
    expect(leerEntornoMeta({ WA_ALLOW_TEST_SEND: "true" }).allowTestSend).toBe(true);
  });
});

describe("respuestas de Meta", () => {
  it("clasifica aceptado, transitorio, permanente y ambiguo", () => {
    expect(clasificarRespuesta(200, { messages: [{ id: "wamid.1" }] })).toMatchObject({ resultado: "aceptado", wamid: "wamid.1" });
    expect(clasificarRespuesta(200, {})).toMatchObject({ resultado: "ambiguo" });
    expect(clasificarRespuesta(429, { error: { code: 130429, message: "Rate limit" } })).toMatchObject({ resultado: "transitorio", codigo: "meta_130429" });
    expect(clasificarRespuesta(500, { error: { code: 131000 } })).toMatchObject({ resultado: "transitorio" });
    expect(clasificarRespuesta(504, null)).toMatchObject({ resultado: "ambiguo", codigo: "http_504" });
    expect(clasificarRespuesta(400, { error: { code: 131026, message: "Message undeliverable to +593991112233" } })).toMatchObject({ resultado: "permanente", codigo: "meta_131026", detalle: "Message undeliverable to [número]" });
    expect(clasificarRespuesta(401, { error: { code: 190, message: "Invalid token EAAabc123" } })).toMatchObject({ codigo: "token_invalido", detalle: "Invalid token [token]" });
    expect(clasificarFallo(Object.assign(new Error("x"), { cause: { code: "ECONNREFUSED" } }))).toMatchObject({ resultado: "transitorio" });
    expect(clasificarFallo(new DOMException("timeout", "TimeoutError"))).toMatchObject({ resultado: "ambiguo" });
  });

  it("una caída de red tras enviar queda por conciliar", async () => {
    const red = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await enviarAMeta(entorno, destinatario, { tipo: "texto", texto: "x" }, "r", red as unknown as typeof fetch)).toMatchObject({ resultado: "ambiguo" });
  });

  it("arma plantillas, botones y listas dentro de los límites de Meta", () => {
    const p = cuerpoMensaje(destinatario, { tipo: "plantilla", clave: "hope_saldo", idioma: "es", parametros: ["Familia X", "$10.00"] }, "r");
    expect(p).toMatchObject({ type: "template", template: { name: "hope_saldo", language: { code: "es" }, components: [{ type: "body", parameters: [{ type: "text", text: "Familia X" }, { type: "text", text: "$10.00" }] }] } });
    const b = cuerpoMensaje(destinatario, { tipo: "botones", texto: "x", botones: [1, 2, 3, 4].map((n) => ({ id: `b${n}`, titulo: "Un título bastante largo" })) }, "r") as { interactive: { action: { buttons: { reply: { title: string } }[] } } };
    expect(b.interactive.action.buttons).toHaveLength(3);
    expect(b.interactive.action.buttons[0].reply.title.length).toBeLessThanOrEqual(20);
    const l = cuerpoMensaje(destinatario, { tipo: "lista", texto: "x", boton: "Ver", filas: Array.from({ length: 12 }, (_, n) => ({ id: `f${n}`, titulo: "Fila con un título demasiado largo" })) }, "r") as { interactive: { action: { sections: { rows: { title: string }[] }[] } } };
    expect(l.interactive.action.sections[0].rows).toHaveLength(10);
    expect(l.interactive.action.sections[0].rows[0].title.length).toBeLessThanOrEqual(24);
  });

  it("diagnóstico sin variables no llama a la red y separa lo pendiente", async () => {
    const red = vi.fn();
    const d = await diagnosticar(leerEntornoMeta({}), {}, red as unknown as typeof fetch);
    expect(red).not.toHaveBeenCalled();
    expect(d.acceso[0]).toMatchObject({ estado: "error" });
    expect(d.webhook.map((c) => c.estado)).toEqual(["pendiente", "pendiente", "pendiente"]);
    expect(d.pendientes.length).toBeGreaterThan(1);
  });

  it.each([
    ["app exacta", "100000000000001", "100000000000001", false, "ok"],
    ["otra app", "100000000000001", "100000000000002", false, "error"],
    ["token sin app", undefined, "100000000000001", false, "pendiente"],
    ["página incompleta", "100000000000001", "100000000000002", true, "pendiente"],
  ])("diagnóstico de suscripción: %s", async (_caso, appId, appSuscrita, otraPagina, estado) => {
    const respuestas: Record<string, unknown> = {
      debug_token: { data: { is_valid: true, app_id: appId, type: "SYSTEM_USER", expires_at: 0, scopes: ["whatsapp_business_messaging", "whatsapp_business_management"], granular_scopes: [{ scope: "whatsapp_business_messaging", target_ids: [entorno.wabaId] }] } },
      "200000000000002?": { verified_name: "Leones Prueba", code_verification_status: "VERIFIED", quality_rating: "GREEN" },
      phone_numbers: { data: [{ id: entorno.phoneNumberId }] },
      subscribed_apps: { data: [{ whatsapp_business_api_data: { id: appSuscrita } }], paging: otraPagina ? { next: "https://graph.facebook.com/siguiente" } : undefined },
      message_templates: { data: [{ name: "hello_world", status: "APPROVED", language: "en_US", category: "UTILITY" }] },
    };
    const red = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.method).toBe("GET");
      const clave = Object.keys(respuestas).find((k) => url.includes(k))!;
      return new Response(JSON.stringify(respuestas[clave]), { status: 200 });
    });
    const env = { WA_TEST_TOKEN: "x", WA_TEST_WABA_ID: "x", WA_TEST_PHONE_NUMBER_ID: "x", WA_APP_SECRET: "x", WA_VERIFY_TOKEN: "x", WA_GRAPH_VERSION: "x", WA_TEST_RECIPIENT: "x", WA_WEBHOOK_URL: "x" };
    const d = await diagnosticar(entorno, env, red as unknown as typeof fetch);
    expect(red).toHaveBeenCalledTimes(5);
    expect([...d.acceso, ...d.caducidad, ...d.permisos, ...d.remitente].every((c) => c.estado === "ok")).toBe(true);
    expect(d.webhook.at(-1)).toMatchObject({ nombre: "Suscripción de la app a la WABA", estado });
    expect(d.plantillas).toEqual([{ nombre: "hello_world", idioma: "en_US", categoria: "UTILITY", estado: "APPROVED" }]);
    expect(JSON.stringify(d)).not.toContain(entorno.token);
  });

  it("la prueba externa solo prepara el comando si falta cualquier condición", async () => {
    const red = fetchFalso({ messages: [{ id: "wamid.P" }] });
    const plan = await planDePrueba({ ...entorno, allowTestSend: false }, null, true, red as unknown as typeof fetch);
    expect(plan.ejecutado).toBe(false);
    expect(red).not.toHaveBeenCalled();
    expect(plan.comando).toContain("$WA_TEST_TOKEN");
    expect(plan.comando).not.toContain(entorno.token);
    const sinOrden = await planDePrueba(entorno, null, false, red as unknown as typeof fetch);
    expect(sinOrden.ejecutado).toBe(false);
    const ajeno = await planDePrueba(entorno, "+525500000001", true, red as unknown as typeof fetch);
    expect(ajeno.ejecutado).toBe(false);
    expect(red).not.toHaveBeenCalled();
    const listo = await planDePrueba(entorno, null, true, red as unknown as typeof fetch);
    expect(listo).toMatchObject({ ejecutado: true, resultado: { resultado: "aceptado" } });
    expect(red).toHaveBeenCalledTimes(1);
  });
});

describe("webhook", () => {
  const cuerpo = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: entorno.phoneNumberId },
              messages: [
                { from: "593991112233", id: "wamid.E1", timestamp: "1798000000", type: "text", text: { body: "Hola" } },
                { from: "593991112233", id: "wamid.E2", timestamp: "1798000001", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "saldo", title: "Saldo" } } },
                { from: "593991112233", id: "wamid.E3", timestamp: "1798000002", type: "image", image: { id: "media-1" } },
              ],
              statuses: [
                { id: "wamid.S1", status: "delivered", timestamp: "1798000003", recipient_id: "593991112233", biz_opaque_callback_data: "envio:0a000000-0000-4000-8000-000000000001:2", pricing: { billable: true, category: "utility" } },
                { id: "wamid.S2", status: "failed", timestamp: "1798000004", errors: [{ code: 131026 }] },
              ],
            },
          },
          { field: "messages", value: { metadata: { phone_number_id: "999" }, messages: [{ from: "1", id: "otro" }] } },
        ],
      },
    ],
  });

  it("sin remitente configurado descarta mensajes y estados incluso con firma válida", () => {
    const lectura = leerWebhook(JSON.parse(cuerpo), null);
    expect(lectura.entradas).toEqual([]);
    expect(lectura.estados).toEqual([]);
  });

  it("verifica la firma sobre el cuerpo crudo", () => {
    const firma = firmar("secreto-de-prueba", cuerpo);
    expect(firmaValida("secreto-de-prueba", cuerpo, firma)).toBe(true);
    expect(firmaValida("secreto-de-prueba", cuerpo.replace("Hola", "Hola "), firma)).toBe(false);
    expect(firmaValida("otro", cuerpo, firma)).toBe(false);
    expect(firmaValida("secreto-de-prueba", cuerpo, "sha1=abc")).toBe(false);
    expect(firmaValida("secreto-de-prueba", cuerpo, null)).toBe(false);
    expect(firmaValida(null, cuerpo, firma)).toBe(false);
  });

  it("verifica la suscripción GET", () => {
    const p = (t: string) => new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": t, "hub.challenge": "12345" });
    expect(verificarSuscripcion(p("verificar"), "verificar")).toBe("12345");
    expect(verificarSuscripcion(p("otro"), "verificar")).toBeNull();
    expect(verificarSuscripcion(p("verificar"), null)).toBeNull();
  });

  it("lee mensajes, respuestas interactivas, adjuntos y estados con su referencia", () => {
    const l = leerWebhook(JSON.parse(cuerpo), entorno.phoneNumberId);
    expect(l.ignorados).toBe(1);
    expect(l.entradas.map((e) => [e.wamid, e.telefono, e.tipo, e.texto, e.respuestaId])).toEqual([
      ["wamid.E1", "+593991112233", "text", "Hola", null],
      ["wamid.E2", "+593991112233", "interactive", "Saldo", "saldo"],
      ["wamid.E3", "+593991112233", "image", null, null],
    ]);
    expect(l.estados).toEqual([
      { wamid: "wamid.S1", estado: "delivered", ocurrido: new Date(1798000003000), envio: "0a000000-0000-4000-8000-000000000001", facturable: true, categoria: "utility", codigoError: null },
      { wamid: "wamid.S2", estado: "failed", ocurrido: new Date(1798000004000), envio: null, facturable: null, categoria: null, codigoError: "131026" },
    ]);
  });
});

describe("bot", () => {
  const ahora = desdeMexico("2027-01-04", "10:00");
  const mundo = crearMundoFicticio(ahora, [{ id: "e0000000-0000-4000-8000-000000000001" }, { id: "e0000000-0000-4000-8000-000000000002" }]);
  const nuevo = (): [DatosBot, EstadoSimulador] => {
    const estado: EstadoSimulador = { bajas: [], sesiones: {} };
    return [datosBotFicticios(mundo, estado, ahora), estado];
  };
  const decir = (datos: DatosBot, telefono: string, texto: string | null, respuestaId: string | null = null, cuando = ahora, tipo = "text") =>
    responder({ telefono, tipo: respuestaId ? "interactive" : tipo, texto, respuestaId, ahora: cuando }, datos, { sesionMinutos: 10 });
  const textoDe = (r: Awaited<ReturnType<typeof decir>>) => r.mensajes.map((m) => m.texto).join("\n");

  it("interpreta palabras clave con o sin tildes", () => {
    expect(interpretar("Menú", null)).toBe("menu");
    expect(interpretar("  MÉTODOS de pago ", null)).toBe("metodos");
    expect(interpretar("¿Cuánto debo?", null)).toBe("saldo");
    expect(interpretar("x", "alumno:abc")).toEqual({ alumno: "abc" });
    expect(interpretar("blabla", "inyectado")).toBeNull();
  });

  it("contesta el saldo de cada área por separado, sin sumar", async () => {
    const [datos] = nuevo();
    const menu = await decir(datos, "+525500000006", "hola");
    expect(menu.mensajes[0]).toMatchObject({ tipo: "lista" });
    const saldo = await decir(datos, "+525500000006", null, "saldo");
    expect(saldo.mensajes.map((m) => m.texto.split("\n")[0])).toEqual(["Equipo:", "Tienda y taller:"]);
    expect(saldo.mensajes[0].texto).toContain("Pendiente: $60.00");
    expect(saldo.mensajes[1]).toMatchObject({ tipo: "botones", botones: [{ id: "metodos" }, { id: "menu" }] });
  });

  it("pide elegir hijo, rechaza un alumno ajeno y la sesión caduca", async () => {
    const [datos] = nuevo();
    const f1 = mundo.familias[0];
    const eleccion = await decir(datos, "+525500000001", "entrenamientos");
    expect(eleccion.accion).toBe("elegir_alumno");
    expect(eleccion.mensajes[0]).toMatchObject({ tipo: "botones", botones: f1.alumnos.map((a) => ({ id: `alumno:${a.id}`, titulo: a.nombre })) });
    const ajeno = await decir(datos, "+525500000001", null, `alumno:${mundo.familias[5].alumnos[0].id}`);
    expect(ajeno.accion).toBe("alumno_ajeno");
    const elegido = await decir(datos, "+525500000001", null, `alumno:${f1.alumnos[1].id}`);
    expect(textoDe(elegido)).toContain(`Próximos entrenamientos de ${f1.alumnos[1].nombre}`);
    // Elegir y volver tras 11 minutos: la sesión caducó.
    await decir(datos, "+525500000001", "eventos");
    const tarde = await decir(datos, "+525500000001", null, `alumno:${f1.alumnos[0].id}`, new Date(ahora.getTime() + 11 * 60_000));
    expect(tarde.accion).toBe("alumno_sin_consulta");
    expect(textoDe(tarde)).toContain("caducó");
  });

  it("número compartido, sin autorización o desconocido: deriva al portal sin datos", async () => {
    const [datos] = nuevo();
    for (const [telefono, accion] of [["+525500000002", "ambiguo"], ["+525500000004", "sin_consentimiento"], ["+525500009999", "desconocido"]] as const) {
      const r = await decir(datos, telefono, "saldo");
      expect(r.accion).toBe(accion);
      expect(textoDe(r)).toContain("portal");
      expect(textoDe(r)).not.toMatch(/\$|Familia|Pendiente/);
    }
  });

  it("responde taller, pedidos y eventos de su cuenta", async () => {
    const grande = crearMundoFicticio(ahora, [{ id: "e0000000-0000-4000-8000-000000000001" }], 7);
    const datos = datosBotFicticios(grande, { bajas: [], sesiones: {} }, ahora);
    expect(textoDe(await decir(datos, "+525500000007", "taller"))).toContain("No tienes trabajos abiertos");
    expect(textoDe(await decir(datos, "+525500000007", "pedidos"))).toContain("No tienes pedidos");
    expect(textoDe(await decir(datos, "+525500000006", "taller"))).toContain("Voucher n.º 40");
    expect(textoDe(await decir(datos, "+525500000006", "eventos"))).toContain("Rodada de equipo");
  });

  it("baja inmediata y luego solo el aviso de baja", async () => {
    const [datos, estado] = nuevo();
    const r = await decir(datos, "+525500000006", "BAJA");
    expect(r.accion).toBe("baja");
    expect(estado.bajas).toHaveLength(1);
    expect((await decir(datos, "+525500000006", "saldo")).accion).toBe("baja");
  });

  it("no descarga adjuntos ni atiende pedidos fuera de alcance", async () => {
    const [datos] = nuevo();
    const r = await decir(datos, "+525500000006", null, null, ahora, "image");
    expect(r.accion).toBe("adjunto");
    expect((await decir(datos, "+525500000006", "quiero inscribir a mi hijo")).accion).toBe("no_entendido");
  });

  it("un código de vínculo va a verificación aunque el número no esté vinculado", async () => {
    const verificar = vi.fn(async () => "vencido");
    const [datos] = nuevo();
    const r = await responder({ telefono: "+525500009999", tipo: "text", texto: "HOPE-123456", respuestaId: null, ahora }, { ...datos, verificarCodigo: verificar }, { sesionMinutos: 10 });
    expect(verificar).toHaveBeenCalledWith("+525500009999", "123456");
    expect(r.accion).toBe("codigo_vencido");
  });
});

describe("despacho", () => {
  const tomado = (n: number, simulado = true): Tomado => ({
    envio_id: `0a000000-0000-4000-8000-00000000000${n}`,
    intento: 1,
    telefono: destinatario,
    proposito: "cobros",
    categoria: "utility",
    contenido: { tipo: "plantilla", variables: { familia: "Familia X", saldo: "$10.00" } },
    plantilla: { clave: "hope_saldo", idioma: "es", cuerpo: "{{1}} {{2}}", variables: ["familia", "saldo"] },
    simulado,
  });

  function colaFalsa(tomados: Tomado[]) {
    const resultados: unknown[] = [];
    const estados: unknown[] = [];
    const cola: Cola = {
      tomar: async () => ({ data: tomados, error: null }),
      resultado: async (envio, intento, r) => {
        resultados.push({ envio, intento, r });
        return { error: null };
      },
      estado: async (...a) => {
        estados.push(a);
        return { error: null };
      },
    };
    return { cola, resultados, estados };
  }

  it("ordena los parámetros de la plantilla", () => {
    expect(mensajeDe(tomado(1))).toEqual({ tipo: "plantilla", clave: "hope_saldo", idioma: "es", parametros: ["Familia X", "$10.00"] });
  });

  it("simulación: acepta y confirma la entrega con un estado simulado", async () => {
    const { cola, resultados, estados } = colaFalsa([tomado(1), tomado(2)]);
    const r = await despachar(cola, crearTransporteSimulado(), { limite: 10, ahora: () => new Date() });
    expect(r).toMatchObject({ tomados: 2, aceptados: 2 });
    expect(resultados).toHaveLength(2);
    expect(estados).toHaveLength(2);
  });

  it("un envío de otro modo no sale y un error del transporte queda por conciliar", async () => {
    const { cola, resultados } = colaFalsa([tomado(1, false)]);
    await despachar(cola, crearTransporteSimulado(), { limite: 10, ahora: () => new Date() });
    expect(resultados[0]).toMatchObject({ r: { resultado: "permanente", codigo: "modo_distinto" } });
    const { cola: otra, resultados: res2 } = colaFalsa([tomado(2)]);
    const roto = { modo: "simulacion" as const, enviar: async () => Promise.reject(new Error("caída")) };
    const r = await despachar(otra, roto, { limite: 10, ahora: () => new Date() });
    expect(r.conciliar).toBe(1);
    expect(res2[0]).toMatchObject({ r: { resultado: "ambiguo" } });
  });
});
