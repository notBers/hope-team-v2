import { createServer, type AddressInfo } from "node:net";
import nodemailer from "nodemailer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claveDeCorreo, correoListo, direccionPublica, transporteDe } from "./config";
import { componer } from "./plantillas";
import { prepararDominio, textoRegistros } from "./resend";
import { abrirTransporte, resultadoGmail, resultadoResend } from "./transportes";

const gmail = { GMAIL_USUARIO: " Equipo@Gmail.test ", GMAIL_CLAVE_APP: "abcd efgh ijkl mnop" };
const resend = { RESEND_API_KEY: "re_1", RESEND_DOMINIO: "hopeteam.app" };
afterEach(() => vi.unstubAllGlobals());

describe("transporte", () => {
  it("sin claves no hay envío", () => {
    expect(transporteDe({})).toBeNull();
    expect(transporteDe({ GMAIL_USUARIO: "equipo@gmail.test" })).toBeNull();
    expect(transporteDe({ GMAIL_USUARIO: "equipo", GMAIL_CLAVE_APP: "x" })).toBeNull();
    expect(correoListo({ ...gmail })).toBe(false);
    expect(claveDeCorreo({})).toBeUndefined();
  });
  it("acepta la clave de Google con espacios", () => {
    expect(transporteDe(gmail)).toMatchObject({ tipo: "gmail", usuario: "equipo@gmail.test", clave: "abcdefghijklmnop", remitente: "Hope Team <equipo@gmail.test>" });
    expect(correoListo({ ...gmail, URL_APLICACION: "https://club.example" })).toBe(true);
  });
  it("Resend toma el relevo solo con su dominio comprobado", () => {
    expect(transporteDe({ ...gmail, RESEND_API_KEY: "re_1" })?.tipo).toBe("gmail");
    expect(transporteDe({ RESEND_API_KEY: "re_1", RESEND_DOMINIO: "no es dominio" })).toBeNull();
    expect(transporteDe({ ...gmail, ...resend })).toMatchObject({ tipo: "resend", remitente: "Hope Team <hola@hopeteam.app>", responder: "equipo@gmail.test" });
  });
  it("el de prueba no existe en un servidor alojado", () => {
    expect(transporteDe({ CORREO_ARCHIVO_PRUEBA: "/tmp/x" })?.tipo).toBe("prueba");
    expect(transporteDe({ CORREO_ARCHIVO_PRUEBA: "/tmp/x", VERCEL: "1" })).toBeNull();
  });
});

describe("dirección pública", () => {
  it("sale de la configuración, nunca de la petición", () => {
    expect(direccionPublica({ URL_APLICACION: "https://club.example/ruta" })).toBe("https://club.example");
    expect(direccionPublica({ VERCEL_PROJECT_PRODUCTION_URL: "club.vercel.app" })).toBe("https://club.vercel.app");
    expect(direccionPublica({ URL_APLICACION: "http://127.0.0.1:3200" })).toBe("http://127.0.0.1:3200");
    for (const mala of ["http://club.example", "no es url", "ftp://localhost", "https://usuario:clave@club.example", ""]) expect(direccionPublica({ URL_APLICACION: mala })).toBeNull();
  });
});

describe("plantillas", () => {
  const base = "https://club.example";
  const caduca = "2027-01-08T20:00:00Z";
  it("cada correo lleva su enlace, en HTML y en texto", () => {
    for (const [tipo, ruta] of [["invitacion", "invitacion"], ["recordatorio", "invitacion"], ["contrasena", "contrasena"]] as const) {
      const m = componer({ tipo, destino: "ana@correo.test", token: "tok_1-a", caduca }, base);
      expect(m.html).toContain(`href="${base}/${ruta}/tok_1-a"`);
      expect(m.texto).toContain(`${base}/${ruta}/tok_1-a`);
      expect(m.html).toContain("viernes, 8 de enero");
      expect(m.html).toContain("ana@correo.test");
    }
    expect(componer({ tipo: "prueba", destino: "ana@correo.test", token: null, caduca: null }, base).html).not.toContain("vence");
  });
  it("no interpreta lo que traiga el correo", () => {
    expect(componer({ tipo: "invitacion", destino: '"<b>"@correo.test', token: "t", caduca }, base).html).not.toContain("<b>");
  });
});

describe("resultados", () => {
  it("Gmail", () => {
    expect(resultadoGmail({ code: "EAUTH", responseCode: 535 }).resultado).toBe("pausar");
    expect(resultadoGmail({ responseCode: 550, response: "550 5.4.5 Daily user sending limit exceeded" }).resultado).toBe("pausar");
    expect(resultadoGmail({ responseCode: 550, response: "550 5.1.1 No such user" }).resultado).toBe("fallido");
    expect(resultadoGmail({ responseCode: 451, response: "451 4.3.0 Try later" }).resultado).toBe("reintentar");
    expect(resultadoGmail({ code: "ETIMEDOUT", command: "CONN" }).resultado).toBe("reintentar");
    expect(resultadoGmail({ code: "ETIMEDOUT", command: "DATA" })).toMatchObject({ resultado: "fallido", motivo: expect.stringContaining("no sabemos") });
  });
  it("Resend", () => {
    expect(resultadoResend(200, null).resultado).toBe("enviado");
    expect(resultadoResend(403, null).resultado).toBe("pausar");
    expect(resultadoResend(429, { name: "daily_quota_exceeded" }).resultado).toBe("pausar");
    expect(resultadoResend(429, { name: "rate_limit_exceeded" }).resultado).toBe("reintentar");
    expect(resultadoResend(422, null).resultado).toBe("fallido");
    expect(resultadoResend(500, null).resultado).toBe("reintentar");
  });
});

describe("entrega", () => {
  const mensaje = componer({ tipo: "invitacion", destino: "ana@correo.test", token: "t", caduca: "2027-01-08T20:00:00Z" }, "https://club.example");

  it("habla SMTP de verdad con la cuenta y la clave", async () => {
    const recibido: string[] = [];
    const servidor = createServer((s) => {
      let datos = false;
      s.write("220 prueba ESMTP\r\n");
      s.on("data", (b) => {
        const t = b.toString();
        recibido.push(t);
        if (datos) {
          if (t.endsWith("\r\n.\r\n")) {
            datos = false;
            s.write("250 listo\r\n");
          }
        } else if (/^EHLO/.test(t)) s.write("250-prueba\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/.test(t)) s.write("235 ok\r\n");
        else if (/^DATA/.test(t)) {
          datos = true;
          s.write("354 adelante\r\n");
        } else s.write("250 ok\r\n");
      });
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    const real = nodemailer.createTransport.bind(nodemailer);
    const puerto = (servidor.address() as AddressInfo).port;
    const espia = vi.spyOn(nodemailer, "createTransport").mockImplementation(((o: object) => real({ ...o, host: "127.0.0.1", port: puerto, secure: false, ignoreTLS: true })) as never);
    const { entregar, cerrar } = abrirTransporte(transporteDe(gmail)!);
    expect(await entregar("ana@correo.test", mensaje)).toEqual({ resultado: "enviado" });
    cerrar();
    servidor.close();
    expect(espia.mock.calls[0][0]).toMatchObject({ host: "smtp.gmail.com", port: 465, secure: true });
    const todo = recibido.join("");
    expect(todo).toContain(Buffer.from("\0equipo@gmail.test\0abcdefghijklmnop").toString("base64"));
    expect(todo).toContain("RCPT TO:<ana@correo.test>");
    expect(todo).toContain("From: Hope Team <equipo@gmail.test>");
  });

  it("pide a Resend con el remitente del dominio", async () => {
    const pedir = vi.fn(async () => Response.json({ id: "1" }));
    vi.stubGlobal("fetch", pedir);
    expect(await abrirTransporte(transporteDe(resend)!).entregar("ana@correo.test", mensaje)).toEqual({ resultado: "enviado" });
    const [url, opciones] = pedir.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(opciones.body))).toMatchObject({ from: "Hope Team <hola@hopeteam.app>", to: ["ana@correo.test"] });
  });
});

describe("dominio en Resend", () => {
  const dominio = { id: "d1", name: "hopeteam.app", status: "not_started", records: [{ record: "SPF", name: "send", type: "MX", value: "smtp.ejemplo", priority: 10, status: "not_started" }] };
  const servidor = (lista: object[]) =>
    vi.fn(async (url: string | URL | Request, o?: RequestInit) => Response.json(String(url).endsWith("/domains") && o?.method === "GET" ? { data: lista } : dominio)) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  it("lo crea una vez y después solo lo comprueba", async () => {
    const nuevo = servidor([]);
    expect(await prepararDominio("re_1", "hopeteam.app", nuevo)).toEqual({ dominio });
    expect(nuevo.mock.calls[1]).toMatchObject(["https://api.resend.com/domains", { method: "POST" }]);
    const repetido = servidor([dominio]);
    await prepararDominio("re_1", "hopeteam.app", repetido);
    expect(repetido.mock.calls.map(([u]) => u)).toEqual(["https://api.resend.com/domains", "https://api.resend.com/domains/d1/verify", "https://api.resend.com/domains/d1"]);
    expect(textoRegistros(dominio)).toContain("MX | send | smtp.ejemplo | prioridad 10");
  });
  it("explica una clave sin permiso", async () => {
    expect(await prepararDominio("re_1", "hopeteam.app", (async () => Response.json({}, { status: 401 })) as unknown as typeof fetch)).toMatchObject({ error: expect.stringContaining("Full access") });
  });
});
