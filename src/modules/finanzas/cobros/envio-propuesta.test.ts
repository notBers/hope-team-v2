import { describe, expect, it } from "vitest";
import type { ArchivoLeido } from "../../documentos/archivo";
import { archivoDeEnvio, enviarPropuesta, type EnvioPropuesta, type ServicioEnvio } from "./envio-propuesta";
import { leerCambios } from "./propuestas";

const envio: EnvioPropuesta = {
  usuarioId: "11111111-1111-4111-8111-111111111111",
  familiaId: "22222222-2222-4222-8222-222222222222",
  areaId: "55555555-5555-4555-8555-555555555555",
  centavos: 10000,
  fecha: "2026-12-01",
  referencia: "TRF-1",
  modo: "cargos",
  creditoCentavos: 500,
  lineas: [{ cargoId: "33333333-3333-4333-8333-333333333333", centavos: 9500 }],
  sustituye: null,
  clave: "44444444-4444-4444-8444-444444444444",
};
const archivo: ArchivoLeido = { bytes: new Uint8Array([1, 2, 3]), formato: { mime: "application/pdf", extension: "pdf" }, nombre: "pago.pdf" };

// Imita al almacenamiento y a la base: rutas únicas y clave idempotente.
function simular(cortes: { subida?: "antes" | "despues"; registro?: "antes" | "despues" } = {}) {
  const archivos = new Set<string>();
  const pagos = new Map<string, string>();
  const llamadas: Record<string, unknown>[] = [];
  const servicio: ServicioEnvio = {
    async subir(ruta) {
      if (cortes.subida === "antes") throw new Error("red");
      if (archivos.has(ruta)) return { error: { message: "The resource already exists", statusCode: "409", error: "Duplicate" } };
      archivos.add(ruta);
      if (cortes.subida === "despues") throw new Error("red");
      return { error: null };
    },
    async registrar(argumentos) {
      llamadas.push(argumentos);
      if (cortes.registro === "antes") throw new Error("red");
      const nuevo = !pagos.has(argumentos.p_clave as string);
      if (nuevo) pagos.set(argumentos.p_clave as string, argumentos.p_ruta as string);
      if (cortes.registro === "despues") return { data: null, error: { code: "", message: "TypeError: fetch failed" } };
      return { data: [{ pago_id: "pago", propuesta_id: "propuesta", nuevo }], error: null };
    },
  };
  return { servicio, archivos, pagos, llamadas, cortes };
}

describe("envío de un comprobante con su propuesta", () => {
  it("sube el archivo una vez y registra la propuesta en centavos", async () => {
    const s = simular();
    expect(await enviarPropuesta(s.servicio, envio, archivo)).toEqual({ ok: true, pagoId: "pago", propuestaId: "propuesta", nuevo: true });
    expect(s.llamadas[0]).toMatchObject({
      p_area: envio.areaId,
      p_modo: "cargos",
      p_credito_centavos: 500,
      p_lineas: [{ cargo_id: envio.lineas[0].cargoId, importe_centavos: 9500 }],
    });
    expect([...s.archivos][0]).toMatch(new RegExp(`^${envio.familiaId}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.pdf$`));
  });

  it.each([{ subida: "antes" }, { subida: "despues" }, { registro: "antes" }, { registro: "despues" }] as const)(
    "tras un corte (%o) el reintento termina con un solo archivo y un solo pago",
    async (corte) => {
      const s = simular({ ...corte });
      const primero = await enviarPropuesta(s.servicio, envio, archivo);
      expect(primero).toMatchObject({ ok: false, reintentable: true });
      delete s.cortes.subida;
      delete s.cortes.registro;
      expect(await enviarPropuesta(s.servicio, envio, archivo)).toMatchObject({ ok: true, pagoId: "pago" });
      expect(s.archivos.size).toBe(1);
      expect(s.pagos.size).toBe(1);
      expect([...s.archivos]).toEqual([...s.pagos.values()]);
    },
  );

  it("otro archivo u otra clave usan otra ruta", () => {
    const base = archivoDeEnvio("clave", "huella");
    expect(archivoDeEnvio("clave", "huella")).toBe(base);
    expect(archivoDeEnvio("clave", "otra")).not.toBe(base);
    expect(archivoDeEnvio("otra", "huella")).not.toBe(base);
  });

  it("muestra qué cargo cambió y no promete reintento", async () => {
    const s = simular();
    s.servicio.registrar = async () => ({
      data: null,
      error: {
        code: "HTM02",
        message: "Uno de los cargos cambió.",
        details: JSON.stringify([{ cargo_id: "x", importe_centavos: 9500, motivo: "anulado", ahora: { pendiente_centavos: 0, estado: "anulado" } }]),
      },
    });
    const r = await enviarPropuesta(s.servicio, envio, archivo);
    expect(r).toMatchObject({ ok: false, reintentable: false, cambios: [{ motivo: "anulado" }] });
  });

  it("distingue un rechazo de la base de un resultado incierto", async () => {
    const s = simular();
    s.servicio.registrar = async () => ({ data: null, error: { code: "P0001", message: "Ya enviaste este mismo archivo." } });
    expect(await enviarPropuesta(s.servicio, envio, archivo)).toEqual({ ok: false, mensaje: "Ya enviaste este mismo archivo.", reintentable: false });
    s.servicio.registrar = async () => ({ data: null, error: { code: "57014", message: "canceling statement" } });
    expect(await enviarPropuesta(s.servicio, envio, archivo)).toMatchObject({ ok: false, reintentable: true });
    s.servicio.subir = async () => ({ error: { message: "límite", statusCode: "413" } });
    expect(await enviarPropuesta(s.servicio, envio, archivo)).toMatchObject({ ok: false, mensaje: "No se pudo subir el comprobante. Inténtalo de nuevo." });
  });

  it("descarta un detalle de cambios con otra forma", () => {
    expect(leerCambios("no es json")).toEqual([]);
    expect(leerCambios('{"motivo":"saldo"}')).toEqual([]);
    expect(leerCambios('[{"motivo":"toString","ahora":{}},{"motivo":"saldo"},{"motivo":"saldo","ahora":{"pendiente_centavos":0}}]')).toHaveLength(1);
  });
});
