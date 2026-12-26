import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { listarPosiblesDuplicados, pagosSinResolver } from "../../src/modules/finanzas/cobros/datos";

// Aislado de los recorridos: los datos temporales alteran la bandeja de toda la academia.
test("no se pierden comprobantes ni pares al superar 100 y 1.000 filas", async () => {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(["127.0.0.1", "localhost"]).toContain(new URL(url).hostname);
  const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
  const servicio = createClient(url, process.env.SUPABASE_SECRET_KEY!, opciones);
  async function entrar(email: string) {
    const cliente = createClient(url, process.env.SUPABASE_PUBLISHABLE_KEY!, opciones);
    const { data, error } = await cliente.auth.signInWithPassword({ email, password: "prueba-leones-2026" });
    expect(error).toBeNull();
    return { cliente, id: data.user!.id };
  }
  const familia = await entrar("familia.benitez@ejemplo.test");
  const admin = await entrar("administracion@ejemplo.test");
  const lote = randomUUID();
  const filas = Array.from({ length: 101 }, (_, i) => ({
    id: randomUUID(), familia_id: "b0000000-0000-4000-8000-0000000000f1",
    origen: "familia", medio: "transferencia", fecha_pago: "2025-01-01",
    importe_declarado_centavos: i < 46 ? 100 : 100 + i, estado: "en_revision",
    referencia: i < 46 ? lote : randomUUID(), ruta: lote + "/" + i,
    nombre_original: "prueba.pdf", tipo_mime: "application/pdf", tamano_bytes: 10,
    huella_archivo: randomUUID().replaceAll("-", "").repeat(2),
    registrado_por: familia.id, clave_operacion: randomUUID(),
  }));
  const ids = new Set<string>(filas.map((f) => f.id));
  expect((await servicio.from("pagos").insert(filas)).error).toBeNull();
  try {
    const pagos = await pagosSinResolver(familia.cliente);
    expect(new Set(pagos.filter((p) => ids.has(p.id)).map((p) => p.id))).toEqual(ids);
    const pares = (await listarPosiblesDuplicados(admin.cliente)).filter((p) => ids.has(p.pago_id) && ids.has(p.coincide_con));
    expect(pares).toHaveLength(1035);
    expect(new Set(pares.map((p) => p.pago_id + p.coincide_con)).size).toBe(1035);
  } finally {
    // Los comprobantes se conservan. Retirarlos de revisión por el flujo normal.
    for (const id of ids) {
      expect((await admin.cliente.rpc("admin_observar_pago", { p_pago: id, p_observacion: "Fin del ensayo sintético" })).error).toBeNull();
    }
  }
});
