import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { formatUsd } from "../../src/shared/format-usd";
import {
  cargarVolumen,
  cargosAlumnoDos,
  cargosAlumnoUno,
  correoVolumen,
  cuentaVolumen,
  esperado,
  familiaVolumen,
  familiaVolumenDos,
  hoyEnQuito,
  password,
} from "./datos-saldos";

// T020: los totales de la familia, de caja y del reporte coinciden al mismo
// corte con más de 1.000 cargos, pagos, aplicaciones y movimientos.

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await cargarVolumen();
});

async function cliente(email: string) {
  process.loadEnvFile(".env.local");
  const c = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  expect((await c.auth.signInWithPassword({ email, password })).error).toBeNull();
  return c;
}

async function captura(page: Page, testInfo: TestInfo, nombre: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: testInfo.outputPath(`${nombre}.png`) });
}

type Reporte = {
  totales: Record<string, number>;
  familias: { id: string; pagado: number; aplicado: number; a_favor: number; pendiente_alumnos: number }[];
  cuentas: { id: string; saldo: number; movimientos: number }[];
};

async function agregados(c: SupabaseClient, corte: string | null) {
  const args = corte === null ? {} : { p_corte: corte };
  const [cargos, familias, cuentas] = await Promise.all([
    c.rpc("saldo_cargos", args).single<{ cargos: number; aplicado: number; pendiente: number; cantidad: number }>(),
    c.rpc("saldos_familias", args),
    c.rpc("saldos_cuentas", args),
  ]);
  for (const r of [cargos, familias, cuentas]) expect(r.error).toBeNull();
  return {
    cargos: cargos.data!,
    familias: familias.data as { familia_id: string; pagado: number; aplicado: number; a_favor: number; pendiente_alumnos: number; pagos: number }[],
    cuentas: cuentas.data as { cuenta_id: string; saldo: number; movimientos: number }[],
  };
}

test("saldos: la familia ve su deuda y su saldo a favor completos con más de 1.000 filas", async ({ page }, testInfo) => {
  const familia = await cliente(correoVolumen);
  // Con la API, una lista sin páginas se corta en 1.000 filas: sumarla daría un total parcial.
  const filas = await familia.from("cargos").select("id");
  expect(filas.error).toBeNull();
  expect(filas.data!.length).toBe(1000);
  const total = esperado(null);
  expect(total.cargosVisibles).toBeGreaterThan(1000);

  const propios = await agregados(familia, null);
  expect(propios.cargos.cantidad).toBe(total.cargosVisibles);
  expect(propios.cargos.pendiente).toBe(total.pendienteUno);
  expect(propios.familias.map((f) => f.familia_id)).toEqual([familiaVolumen]);
  expect(propios.familias[0]).toMatchObject({ pagado: total.uno.pagado, aplicado: total.uno.aplicado, a_favor: total.uno.a_favor });
  expect(propios.cuentas).toEqual([]);

  await page.goto("/acceso");
  await page.getByLabel("Correo electrónico").fill(correoVolumen);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/familia\/inicio$/);
  await page.goto("/familia/pagos");
  const resumen = page.getByRole("definition");
  const etiquetas = page.getByLabel("Resumen de pagos").getByRole("term");
  // T027 C: lo declarado en comprobantes por revisar aparece aparte y no baja la deuda.
  const revision = await familia.from("pagos").select("importe_declarado_centavos").eq("estado", "en_revision");
  expect(revision.error).toBeNull();
  const enRevision = revision.data!.reduce((t, p) => t + p.importe_declarado_centavos, 0);
  await expect(etiquetas).toHaveText(enRevision > 0 ? ["Saldo pendiente", "En revisión", "Saldo a favor"] : ["Saldo pendiente", "Saldo a favor"]);
  await expect(resumen).toHaveText(
    enRevision > 0 ? [formatUsd(total.pendienteUno), formatUsd(enRevision), formatUsd(total.uno.a_favor)] : [formatUsd(total.pendienteUno), formatUsd(total.uno.a_favor)],
  );
  await captura(page, testInfo, "01-familia-saldos-volumen");
});

test("saldos: caja muestra el saldo completo de una cuenta con más de 1.000 movimientos", async ({ page }, testInfo) => {
  const total = esperado(null);
  expect(total.movimientosCuenta).toBeGreaterThan(1000);
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill("administracion@ejemplo.test");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);
  await page.goto("/admin/caja-bancos");
  const cuenta = page.getByLabel("Saldo de las cuentas hoy").locator("div").filter({ hasText: "Banco de volumen T020" });
  await expect(cuenta.getByRole("definition")).toHaveText(formatUsd(total.saldoCuenta));
  await cuenta.scrollIntoViewIfNeeded();
  await captura(page, testInfo, "02-caja-saldo-volumen");
});

test("saldos: familias, cargos y cuentas coinciden con el reporte al mismo corte", async () => {
  const admin = await cliente("administracion@ejemplo.test");
  const hoy = hoyEnQuito();
  for (const corte of ["2023-06-30", "2024-12-31", "2025-12-31", hoy]) {
    const total = esperado(corte);
    const [{ cargos, familias, cuentas }, reporte] = await Promise.all([
      agregados(admin, corte),
      admin.rpc("admin_reporte_financiero", { p_corte: corte }).then((r) => {
        expect(r.error).toBeNull();
        return r.data as Reporte;
      }),
    ]);
    const t = reporte.totales;
    expect({ corte, cargos: cargos.cargos, aplicado: cargos.aplicado, pendiente: cargos.pendiente }).toEqual({
      corte,
      cargos: t.cargos,
      aplicado: t.cargos_aplicado,
      pendiente: t.cargos_pendiente,
    });
    const suma = (k: "pagado" | "aplicado" | "a_favor") => familias.reduce((s, f) => s + f[k], 0);
    expect({ corte, pagado: suma("pagado"), aplicado: suma("aplicado"), a_favor: suma("a_favor") }).toEqual({
      corte,
      pagado: t.pagos_validados,
      aplicado: t.pagos_aplicado,
      a_favor: t.saldo_a_favor,
    });
    expect(cuentas.reduce((s, c) => s + c.saldo, 0)).toBe(t.saldo_cuentas);
    for (const c of reporte.cuentas) expect(cuentas.find((x) => x.cuenta_id === c.id), `${corte} ${c.id}`).toMatchObject({ saldo: c.saldo, movimientos: c.movimientos });
    for (const f of reporte.familias) {
      const propia = familias.find((x) => x.familia_id === f.id);
      expect(propia, `${corte} ${f.id}`).toMatchObject({ pagado: f.pagado, aplicado: f.aplicado, a_favor: f.a_favor, pendiente_alumnos: f.pendiente_alumnos });
    }
    // Y con lo calculado en la prueba a partir de los datos generados.
    const uno = familias.find((f) => f.familia_id === familiaVolumen)!;
    const dos = familias.find((f) => f.familia_id === familiaVolumenDos)!;
    expect(uno).toMatchObject({ ...total.uno, pendiente_alumnos: total.pendienteUno });
    expect(dos).toMatchObject({ ...total.dos, pendiente_alumnos: total.pendienteDos });
    expect(cuentas.find((c) => c.cuenta_id === cuentaVolumen)).toMatchObject({ saldo: total.saldoCuenta, movimientos: total.movimientosCuenta });
  }
  // El cargo de un período futuro solo cuenta sin corte.
  const sinCorte = await agregados(admin, null);
  const alDia = await agregados(admin, hoy);
  expect(sinCorte.cargos.cantidad - alDia.cargos.cantidad).toBeGreaterThanOrEqual(1);
  expect(cargosAlumnoUno + cargosAlumnoDos).toBeGreaterThan(1000);
});

test("saldos: cada perfil suma solo lo que puede ver", async () => {
  const benitez = await cliente("familia.benitez@ejemplo.test");
  const propios = await agregados(benitez, null);
  expect(propios.familias.map((f) => f.familia_id)).toEqual(["b0000000-0000-4000-8000-0000000000f1"]);
  expect(propios.cuentas).toEqual([]);
  const visibles = await benitez.from("cargos").select("importe_centavos, anulado_en, aplicaciones_pago(importe_centavos)");
  const deuda = visibles.data!.filter((c) => c.anulado_en === null).reduce((t, c) => t + c.importe_centavos - c.aplicaciones_pago.reduce((s, a) => s + a.importe_centavos, 0), 0);
  expect(propios.cargos.pendiente).toBe(deuda);

  const entrenador = await cliente("entrenador.ruiz@ejemplo.test");
  const nada = await agregados(entrenador, null);
  expect(nada.cargos).toEqual({ cargos: 0, aplicado: 0, pendiente: 0, cantidad: 0 });
  expect(nada.familias).toEqual([]);
  expect(nada.cuentas).toEqual([]);

  process.loadEnvFile(".env.local");
  const anonimo = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  for (const funcion of ["saldo_cargos", "saldos_familias", "saldos_cuentas"]) {
    const { error } = await anonimo.rpc(funcion);
    expect(error?.code, funcion).toBe("42501");
  }
  for (const funcion of ["saldo_cargos", "saldos_familias", "saldos_cuentas"]) {
    const futuro = await entrenador.rpc(funcion, { p_corte: "2999-01-01" });
    expect(futuro.error?.message, funcion).toBe("La fecha de corte no puede ser futura.");
  }
  const futuro = await benitez.rpc("saldo_cargos", { p_corte: "2999-01-01" });
  expect(futuro.error?.message).toBe("La fecha de corte no puede ser futura.");
});

test("saldos: la bandeja de pagos abre con más de 1.000 operaciones de historial", async ({ page }) => {
  await page.goto("/admin/acceso");
  await page.getByLabel("Correo electrónico").fill("administracion@ejemplo.test");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos$/);

  await page.goto("/admin/pagos?estado=en_revision");
  await expect(page.getByRole("heading", { level: 1, name: "Pagos" })).toBeVisible();
  const estados = page.getByRole("navigation", { name: "Estado de los pagos" });
  await expect(estados.getByRole("link", { name: "Por revisar" })).toHaveAttribute("aria-current", "page");
  await estados.getByRole("link", { name: /Posibles repetidos/ }).click();
  await expect(page.getByRole("region", { name: "Sin revisar" })).toBeVisible();
});
