import { COMERCIAL, EQUIPO, archivoMuestra, esperarNoExiste, expect, familiaDe, formatMxn, pendiente, sql, test } from "./ayudas";

test.describe("Ursu y el mecánico", () => {
  test("un voucher de punta a punta: recibir, asignar, cotizar, aprobar, trabajar, cobrar y entregar", async ({ como }) => {
    test.setTimeout(180_000);
    const id = familiaDe("Daniela Fuentes");
    const antes = pendiente(id, COMERCIAL);
    const equipoAntes = pendiente(id, EQUIPO);

    const ursu = await como("ursu");
    await ursu.goto("/admin/taller/nuevo");
    await ursu.getByRole("link", { name: "Daniela Fuentes", exact: true }).click();
    const recepcion = ursu.getByRole("form", { name: "Recepción" });
    await recepcion.getByLabel("Qué necesita").fill("Voucher de prueba e2e");
    await recepcion.getByLabel("Qué le pasa, en palabras del cliente").fill("La cadena salta al pedalear fuerte.");
    await recepcion.getByRole("button", { name: "Abrir voucher" }).click();
    await expect(ursu.getByRole("heading", { level: 1 })).toContainText("Voucher de prueba e2e");
    const voucher = sql("select id from public.vouchers where titulo = 'Voucher de prueba e2e'");

    const asignacion = ursu.getByRole("form", { name: "Asignación" });
    await asignacion.getByLabel("Mecánico").selectOption({ label: "Beto Salas · cotiza" });
    await asignacion.getByRole("button", { name: "Guardar" }).click();
    const estado = () => sql(`select estado from public.vouchers where id = '${voucher}'`);
    await expect.poll(() => sql(`select count(*) from public.vouchers where id = '${voucher}' and mecanico_id is not null`)).toBe("1");

    // Solo quien lo tiene asignado puede verlo.
    const nico = await como("nico");
    await esperarNoExiste(nico, `/mecanico/vouchers/${voucher}`);

    const beto = await como("beto");
    await beto.goto(`/mecanico/vouchers/${voucher}`);
    await beto.getByRole("button", { name: "Empezar revisión" }).click();
    await expect.poll(estado).toBe("en_revision");
    await beto.getByLabel("Diagnóstico", { exact: true }).fill("Cadena estirada: se cambia.");
    await beto.getByRole("button", { name: "Agregar mano de obra" }).click();
    await beto.getByLabel("Descripción del concepto 1").fill("Cambio de cadena");
    await beto.getByRole("textbox", { name: "Precio" }).fill("350");
    await beto.getByRole("button", { name: "Enviar al cliente" }).click();
    await expect.poll(estado).toBe("cotizado");

    const rider = await como("daniela");
    await rider.goto(`/portal/taller/${voucher}`);
    await rider.getByRole("button", { name: "Aprobar · $350.00" }).click();
    await expect.poll(estado).toBe("aprobado");
    expect(pendiente(id, COMERCIAL)).toBe(antes + 35000);

    await beto.reload();
    await beto.getByRole("button", { name: "Empezar trabajo" }).click();
    await expect.poll(estado).toBe("en_proceso");
    await beto.getByRole("button", { name: "Marcar como lista" }).click();
    await expect.poll(estado).toBe("listo");

    // El cargo es de la tienda y el taller, no del equipo.
    expect(sql(`select area_id || ' ' || origen || ' ' || importe_centavos from public.cargos where voucher_id = '${voucher}' and anulado_en is null`)).toBe(`${COMERCIAL} taller 35000`);
    expect(pendiente(id, EQUIPO)).toBe(equipoAntes);

    await ursu.goto(`/admin/taller/${voucher}`);
    await ursu.getByRole("link", { name: "Cobrar $350.00" }).click();
    const cobro = ursu.getByRole("form", { name: "Registrar pago" });
    await cobro.getByLabel("Importe recibido").fill("350");
    await cobro.getByRole("table", { name: "Reparto del pago" }).getByRole("textbox", { name: /Voucher de prueba e2e/ }).fill("350");
    await cobro.getByRole("button", { name: "Registrar y aplicar $350.00" }).click();
    await expect(ursu.getByRole("status").filter({ hasText: /Recibo/ }).first()).toBeVisible();
    expect(pendiente(id, COMERCIAL)).toBe(antes);

    await ursu.goto(`/admin/taller/${voucher}`);
    const entrega = ursu.getByRole("form", { name: "Entrega" });
    await entrega.getByRole("button", { name: "Entregar bici" }).click();
    await expect.poll(estado).toBe("entregado");

    const tata = await como("tata");
    await esperarNoExiste(tata, `/admin/taller/${voucher}`);
    await tata.goto(`/admin/familias/${id}/cuenta`);
    await expect(tata.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(tata.getByRole("main")).not.toContainText("Voucher de prueba e2e");
    await tata.goto("/admin/pagos/cobros?vencidos=0");
    await expect(tata.getByRole("main")).not.toContainText("Voucher de prueba e2e");
  });

  test("un pedido se cobra, se entrega y descuenta el inventario", async ({ como }) => {
    const id = familiaDe("Óscar Medrano");
    const pedido = sql(`select id from public.pedidos where familia_id = '${id}' and estado = 'confirmado' limit 1`);
    const variante = sql(`select variante_id from public.pedido_lineas where pedido_id = '${pedido}'`);
    const existencias = () => Number(sql(`select existencias from public.variantes where id = '${variante}'`));
    const antes = { existencias: existencias(), deuda: pendiente(id, COMERCIAL) };
    const total = Number(sql(`select total_centavos from public.pedidos where id = '${pedido}'`));
    const numero = sql(`select privado.numero_pedido(numero) from public.pedidos where id = '${pedido}'`);

    const ursu = await como("ursu");
    await ursu.goto(`/admin/tienda/pedidos/${pedido}`);
    await expect(ursu.getByRole("heading", { level: 1 })).toHaveText(`Pedido ${numero}`);
    // Sin pagar no se ofrece la entrega.
    await expect(ursu.getByRole("button", { name: "Marcar como entregado" })).toHaveCount(0);

    await ursu.goto(`/admin/pagos/cobrar?familia=${id}`);
    const cobro = ursu.getByRole("form", { name: "Registrar pago" });
    const importe = (total / 100).toFixed(2);
    await cobro.getByLabel("Importe recibido").fill(importe);
    await cobro.getByRole("table", { name: "Reparto del pago" }).getByRole("textbox", { name: new RegExp(numero) }).fill(importe);
    await cobro.getByRole("button", { name: `Registrar y aplicar ${formatMxn(total)}` }).click();
    await expect(ursu.getByRole("status").filter({ hasText: /Recibo/ }).first()).toBeVisible();
    expect(pendiente(id, COMERCIAL)).toBe(antes.deuda - total);

    await ursu.goto(`/admin/tienda/pedidos/${pedido}`);
    await ursu.getByRole("button", { name: "Marcar como entregado" }).click();
    await expect.poll(() => sql(`select estado from public.pedidos where id = '${pedido}'`)).toBe("entregado");
    expect(existencias()).toBe(antes.existencias - 1);
  });

  test("Ursu sube una foto de recepción y Tata no puede abrirla", async ({ como }) => {
    const ursu = await como("ursu");
    const voucher = sql("select id from public.vouchers where titulo = 'Dirección dura'");
    await ursu.goto(`/admin/taller/${voucher}`);
    const fotos = ursu.getByRole("region", { name: "Fotos" });
    await fotos.locator('input[type="file"]:not([capture])').setInputFiles(archivoMuestra("taller-2.jpg"));
    await expect.poll(() => sql(`select count(*) from public.voucher_fotos where voucher_id = '${voucher}'`)).toBe("1");
    const foto = sql(`select id from public.voucher_fotos where voucher_id = '${voucher}'`);
    expect((await ursu.request.get(`/taller/foto/${foto}`)).status()).toBe(200);
    const tata = await como("tata");
    expect((await tata.request.get(`/taller/foto/${foto}`)).status()).toBe(404);
  });
});
