import ExcelJS from "exceljs";
import { COMERCIAL, EQUIPO, expect, familiaDe, formatMxn, pendiente, sql, test } from "./ayudas";

const comprobante = (familia: string, area = EQUIPO) =>
  sql(`select id from public.pagos where familia_id = '${familia}' and area_id = '${area}' and estado = 'en_revision' order by registrado_en limit 1`);
const sumarDias = (n: number) => new Date(Date.parse(`${hoy()}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());

// La historia de Tata en orden: cada paso usa cuentas que ninguna otra prueba toca.
test.describe("Tata", () => {
  test("aprueba una parte de un comprobante y el saldo queda bien", async ({ como }) => {
    const page = await como("tata");
    const id = familiaDe("Familia Correa Nieto");
    const antes = pendiente(id, EQUIPO);
    const pago = comprobante(id);
    await page.goto(`/admin/pagos/${pago}`);
    const revision = page.getByRole("form", { name: "Revisar comprobante" });
    await revision.getByLabel("Importe que llegó al banco").fill("1000.00");
    await revision.getByRole("table", { name: "Reparto del pago" }).getByLabel(/^Iker Correa/).fill("1000.00");
    await revision.getByLabel(/^Explica el cambio a la cuenta/).fill("El banco reporta un depósito de $1,000.00.");
    await revision.getByRole("button", { name: "Validar y aplicar $1,000.00" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Recibo/ }).first()).toBeVisible();
    expect(pendiente(id, EQUIPO)).toBe(antes - 100000);

    const rider = await como("correa");
    await rider.goto("/portal/pagos");
    await expect(rider.getByRole("article", { name: "Equipo · Tata" }).locator(".cuentas-monto")).toHaveText(formatMxn(antes - 100000));
    await expect(rider.getByRole("main")).toContainText("El banco reporta un depósito de $1,000.00.");
  });

  test("pide corrección de otro comprobante sin aplicar nada", async ({ como }) => {
    const page = await como("tata");
    const id = familiaDe("Óscar Medrano");
    const antes = pendiente(id, EQUIPO);
    const pago = comprobante(id);
    await page.goto(`/admin/pagos/${pago}`);
    await page.getByText("Pedir corrección", { exact: true }).first().click();
    const formulario = page.getByRole("form", { name: "Pedir corrección del pago" });
    await formulario.getByLabel("Qué debe corregir").fill("Falta la referencia en la imagen.");
    await formulario.getByRole("button", { name: "Pedir corrección" }).click();
    await expect.poll(() => sql(`select estado from public.pagos where id = '${pago}'`)).toBe("observado");
    expect(pendiente(id, EQUIPO)).toBe(antes);
    await page.goto("/admin/pagos?estado=observado");
    await expect(page.getByRole("list", { name: "Corrección pedida" })).toContainText("Falta la referencia en la imagen.");
  });

  test("cobra en efectivo en caja", async ({ como }) => {
    const page = await como("tata");
    const id = familiaDe("Familia Vega Prado");
    const antes = pendiente(id, EQUIPO);
    await page.goto("/admin/pagos");
    const elegir = page.getByRole("form", { name: "Elegir cuenta para registrar un pago" });
    await elegir.getByLabel("Cuenta").selectOption({ label: "Familia Vega Prado" });
    await elegir.getByRole("button", { name: "Continuar" }).click();
    const cobro = page.getByRole("form", { name: "Registrar pago" });
    await cobro.getByLabel("Importe recibido").fill("807.50");
    await cobro.getByRole("table", { name: "Reparto del pago" }).getByRole("textbox", { name: /Ana Sofía Vega/ }).first().fill("807.50");
    await expect(cobro.getByRole("combobox", { name: "Cuenta donde entró" })).toContainText("Caja del equipo");
    await cobro.getByRole("button", { name: "Registrar y aplicar $807.50" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Recibo/ }).first()).toBeVisible();
    expect(pendiente(id, EQUIPO)).toBe(antes - 80750);
    expect(
      sql(`select c.nombre from public.pagos p join public.movimientos_financieros m on m.pago_id = p.id join public.cuentas_financieras c on c.id = m.cuenta_id where p.familia_id = '${id}' and p.importe_centavos = 80750 order by p.registrado_en desc limit 1`),
    ).toBe("Caja del equipo");
  });

  test("da de alta un alumno, le asigna plan y el cobro automático no duplica", async ({ como }) => {
    const page = await como("tata");
    await page.goto("/admin/alumnos/nuevo");
    const alta = page.getByRole("form", { name: "Nuevo alumno" });
    await alta.getByLabel("Nombres").fill("Pruebas");
    await alta.getByLabel("Apellidos").fill("De Punta");
    await alta.getByLabel("Categoría").selectOption({ label: "Selección B" });
    await alta.getByRole("radio", { name: "Nueva cuenta individual (adulto)" }).check();
    await alta.getByRole("button", { name: "Crear alumno" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Pruebas De Punta" })).toBeVisible();
    const alumno = sql("select id from public.alumnos where apellidos = 'De Punta'");

    const asignar = page.getByRole("form", { name: "Asignar plan" });
    await asignar.getByLabel("Plan").selectOption({ label: "Plan Ascenso" });
    await asignar.getByLabel("Desde").fill(`${hoy().slice(0, 7)}-01`);
    await asignar.getByRole("button", { name: "Asignar plan" }).click();
    await expect(page.getByRole("list", { name: "Planes del alumno" })).toContainText("Plan Ascenso");

    const cargos = () => Number(sql(`select count(*) from public.cargos c join public.matriculas m on m.id = c.matricula_id where m.alumno_id = '${alumno}' and c.anulado_en is null`));
    expect(cargos()).toBe(0);
    const vista = async () => {
      await page.goto("/admin/emision");
      await page.getByRole("form", { name: "Preparar vista previa" }).getByRole("button", { name: "Ver vista previa" }).click();
      await expect(page).toHaveURL(/vista=si/);
    };
    await vista();
    await expect(page.getByRole("table", { name: "Candidatos de la vista previa" })).toContainText("Pruebas De Punta");
    await page.getByRole("form", { name: "Crear lote de emisión" }).getByRole("button", { name: "Crear lote" }).click();
    await expect(page).toHaveURL(/\/admin\/emision\/lotes\//);
    await page.getByRole("button", { name: "Procesar pendientes" }).click();
    await expect.poll(cargos).toBe(1);
    const total = sql("select count(*) from public.cargos");

    // Volver a preparar la misma fecha ya no propone nada nuevo para emitir.
    await vista();
    await expect(page.getByLabel("Totales de la vista previa")).toContainText("Se emiten0");
    await expect(page.getByRole("main")).toContainText(/\d+ candidatos: \d+ ya procesados/);
    await expect(page.getByRole("form", { name: "Crear lote de emisión" })).toHaveCount(0);
    expect(sql("select count(*) from public.cargos")).toBe(total);
    expect(cargos()).toBe(1);
  });

  test("programa una actividad y la cancela con motivo", async ({ como }) => {
    const page = await como("tata");
    await page.goto("/admin/calendario/nueva");
    const nueva = page.getByRole("form", { name: "Programar actividad" });
    await nueva.getByLabel("Tipo").selectOption({ label: "Rodada" });
    await nueva.getByLabel("Nombre").fill("Rodada de prueba e2e");
    await nueva.getByLabel("Fecha", { exact: true }).fill(sumarDias(3));
    await nueva.getByLabel("Hora de inicio").fill("06:30");
    await nueva.getByRole("button", { name: "Programar" }).click();
    await expect.poll(() => sql("select count(*) from public.sesiones where titulo = 'Rodada de prueba e2e'")).toBe("1");
    const sesion = sql("select id from public.sesiones where titulo = 'Rodada de prueba e2e'");

    await page.goto(`/admin/calendario/sesiones/${sesion}`);
    await page.getByText("Cancelar actividad", { exact: true }).first().click();
    const cancelar = page.getByRole("form", { name: "Cancelar actividad" });
    await cancelar.getByLabel("Motivo (lo ven las cuentas)").fill("Lluvia en el sendero");
    await cancelar.getByRole("button", { name: "Cancelar actividad" }).click();
    await expect.poll(() => sql(`select estado from public.sesiones where id = '${sesion}'`)).toBe("cancelada");

    const rider = await como("ximena");
    await rider.goto(`/portal/calendario?dia=${sumarDias(3)}`);
    await expect(rider.getByRole("main")).toContainText("Lluvia en el sendero");
  });

  test("descarga el Excel de reportes solo con lo del equipo", async ({ como }) => {
    const page = await como("tata");
    await page.goto("/admin/reportes");
    const [descarga] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Descargar Excel" }).click()]);
    expect(descarga.suggestedFilename()).toMatch(/\.xlsx$/);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile((await descarga.path())!);
    const celdas: string[] = [];
    libro.eachSheet((hoja) => hoja.eachRow((fila) => fila.eachCell((celda) => celdas.push(celda.text))));
    const todo = celdas.join("\n");
    expect(todo).toContain("Banco del equipo");
    expect(todo).not.toContain("Banco tienda y taller");
    expect(todo).not.toContain("Caja de mostrador");
    const excel = await page.request.get(`/admin/reportes/excel?corte=${hoy()}&area=${COMERCIAL}`);
    expect(excel.status()).toBe(404);
  });
});
