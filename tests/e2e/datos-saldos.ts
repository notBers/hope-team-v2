import { createClient } from "@supabase/supabase-js";
import { expect } from "@playwright/test";

// T020: volumen financiero ficticio con más de 1.000 filas por consulta (el
// límite max_rows de la API). Identificadores fijos: la carga es idempotente y
// escritorio y móvil la comparten. Solo contra el Supabase local.
//
// Familia Volumen (un representante, dos alumnos) y Familia Volumen Dos, que
// comparte al segundo alumno y le paga algunos cargos. Una cuenta bancaria
// propia recibe los pagos, algunos gastos y reversiones con reemplazo.

export const password = "prueba-leones-2026";
export const correoVolumen = "familia.volumen@ejemplo.test";
const administracionId = "d0000000-0000-4000-8000-000000000001";

const id = (prefijo: string, n: number) => `${prefijo}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
export const familiaVolumen = id("f2200000", 1);
export const familiaVolumenDos = id("f2200000", 2);
export const cuentaVolumen = id("f2210000", 1);
const alumnoUno = id("f2220000", 1);
const alumnoDos = id("f2220000", 2);
const planId = id("f2230000", 1);
const matricula = (n: number) => id("f2240000", n);
const asignacion = (n: number) => id("f2250000", n);
const cargoId = (alumno: 1 | 2, n: number) => id(alumno === 1 ? "f2260000" : "f2261000", n);
const pagoId = (familia: 1 | 2, n: number) => id(familia === 1 ? "f2270000" : "f2271000", n);
const aplicacionId = (n: number) => id("f2280000", n);
const movimientoId = (n: number) => id("f2290000", n);
const clave = (n: number) => id("f22a0000", n);

export const cargosAlumnoUno = 1100;
export const cargosAlumnoDos = 120;
export const pagosVolumen = 1050;
export const pagosVolumenDos = 30;

const base = Date.UTC(2023, 0, 1);
const dia = (n: number) => new Date(base + n * 86_400_000).toISOString().slice(0, 10);

export function hoyEnQuito() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
}
function sumarDias(fecha: string, dias: number) {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

type Cargo = { id: string; alumno: 1 | 2; desde: string; importe: number; anulado: boolean };
type Pago = { id: string; familia: 1 | 2; fecha: string; importe: number; estado: "validado" | "en_revision" };
type Aplicacion = { id: string; pago: string; cargo: string; importe: number; corrige?: string };
type Movimiento = { id: string; tipo: "ingreso" | "gasto"; fecha: string; importe: number; pago?: string; revierte?: string; reemplaza?: string };

// Datos en memoria: la prueba los inserta y calcula con ellos los totales esperados.
export function volumen() {
  const futuro = sumarDias(hoyEnQuito(), 15);
  const cargos: Cargo[] = [];
  for (let i = 0; i < cargosAlumnoUno; i++)
    cargos.push({ id: cargoId(1, i), alumno: 1, desde: dia(i), importe: 1000 + (i % 7) * 100, anulado: i % 250 === 3 });
  for (let i = 0; i < cargosAlumnoDos; i++) cargos.push({ id: cargoId(2, i), alumno: 2, desde: dia(i), importe: 2500, anulado: false });
  // Un cargo ya emitido de un período que todavía no empieza.
  cargos.push({ id: cargoId(2, 9999), alumno: 2, desde: futuro, importe: 4000, anulado: false });

  const pagos: Pago[] = [];
  for (let j = 0; j < pagosVolumen; j++) pagos.push({ id: pagoId(1, j), familia: 1, fecha: dia(j), importe: 1500, estado: "validado" });
  for (let j = 0; j < 5; j++) pagos.push({ id: pagoId(1, 5000 + j), familia: 1, fecha: dia(j), importe: 9900, estado: "en_revision" });
  for (let j = 0; j < pagosVolumenDos; j++) pagos.push({ id: pagoId(2, j), familia: 2, fecha: dia(j + 200), importe: 2500, estado: "validado" });

  const aplicaciones: Aplicacion[] = [];
  const correcciones: Aplicacion[] = [];
  let n = 0;
  for (let j = 0; j < pagosVolumen; j++) {
    const cargo = cargos[j];
    if (cargo.anulado) continue;
    const original = { id: aplicacionId(n++), pago: pagoId(1, j), cargo: cargo.id, importe: Math.min(1500, cargo.importe) };
    aplicaciones.push(original);
    // Compensadas: se corrige la aplicación y se vuelve a aplicar una parte.
    if (j % 10 === 0) {
      correcciones.push({ id: aplicacionId(n++), pago: original.pago, cargo: original.cargo, importe: -original.importe, corrige: original.id });
      correcciones.push({ id: aplicacionId(n++), pago: original.pago, cargo: original.cargo, importe: 500 });
    }
  }
  // La otra familia paga cargos del alumno compartido (y uno de sus pagos va a un cargo de días después del corte medio).
  for (let j = 0; j < pagosVolumenDos; j++)
    aplicaciones.push({ id: aplicacionId(n++), pago: pagoId(2, j), cargo: cargoId(2, j * 3), importe: 2500 });

  const movimientos: Movimiento[] = [];
  const reversiones: Movimiento[] = [];
  let m = 0;
  for (let j = 0; j < pagosVolumen; j++) {
    const ingreso = { id: movimientoId(m++), tipo: "ingreso" as const, fecha: dia(j), importe: 1500, pago: pagoId(1, j) };
    movimientos.push(ingreso);
    if (j % 100 === 5) {
      reversiones.push({ id: movimientoId(m++), tipo: "ingreso", fecha: dia(j + 1), importe: -1500, pago: ingreso.pago, revierte: ingreso.id });
      reversiones.push({ id: movimientoId(m++), tipo: "ingreso", fecha: dia(j + 1), importe: 1500, pago: ingreso.pago, reemplaza: ingreso.id });
    }
  }
  for (let j = 0; j < 60; j++) movimientos.push({ id: movimientoId(m++), tipo: "gasto", fecha: dia(j * 17), importe: -700 });

  return { cargos, pagos, aplicaciones: [...aplicaciones, ...correcciones], primeras: aplicaciones, correcciones, movimientos, reversiones };
}

// Totales esperados al corte con las reglas del reporte (corte nulo: todo).
export function esperado(corte: string | null) {
  const { cargos, pagos, aplicaciones, movimientos, reversiones } = volumen();
  const enCorte = (fecha: string) => corte === null || fecha <= corte;
  const cargosCorte = new Map(cargos.filter((c) => !c.anulado && enCorte(c.desde)).map((c) => [c.id, c]));
  const pagosCorte = new Map(pagos.filter((p) => p.estado === "validado" && enCorte(p.fecha)).map((p) => [p.id, p]));
  const aplic = aplicaciones.filter((a) => cargosCorte.has(a.cargo) && pagosCorte.has(a.pago));
  const aplicadoCargo = (c: string) => aplic.filter((a) => a.cargo === c).reduce((t, a) => t + a.importe, 0);
  const aplicadoPago = (p: string) => aplic.filter((a) => a.pago === p).reduce((t, a) => t + a.importe, 0);
  const deuda = (alumnos: (1 | 2)[]) =>
    [...cargosCorte.values()].filter((c) => alumnos.includes(c.alumno)).reduce((t, c) => t + c.importe - aplicadoCargo(c.id), 0);
  const familia = (f: 1 | 2) => {
    const propios = [...pagosCorte.values()].filter((p) => p.familia === f);
    const pagado = propios.reduce((t, p) => t + p.importe, 0);
    const aplicado = propios.reduce((t, p) => t + aplicadoPago(p.id), 0);
    return { pagado, aplicado, a_favor: pagado - aplicado, pagos: propios.length };
  };
  const saldoCuenta = [...movimientos, ...reversiones].filter((x) => enCorte(x.fecha)).reduce((t, x) => t + x.importe, 0);
  return {
    pendienteUno: deuda([1, 2]),
    pendienteDos: deuda([2]),
    uno: familia(1),
    dos: familia(2),
    cargosVisibles: [...cargosCorte.values()].length,
    saldoCuenta,
    movimientosCuenta: [...movimientos, ...reversiones].filter((x) => enCorte(x.fecha)).length,
  };
}

function servicio() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function insertar(tabla: string, filas: object[], conflicto = "id") {
  const cliente = servicio();
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await cliente.from(tabla).upsert(filas.slice(i, i + 500), { onConflict: conflicto, ignoreDuplicates: true });
    expect(error, tabla).toBeNull();
  }
}

export async function cargarVolumen() {
  const cliente = servicio();
  const existentes = await cliente.auth.admin.listUsers({ perPage: 1000 });
  let usuario = existentes.data.users.find((u) => u.email === correoVolumen)?.id;
  if (!usuario) {
    const creado = await cliente.auth.admin.createUser({ email: correoVolumen, password, email_confirm: true });
    // Escritorio y móvil pueden crearlo a la vez: si ya existe, se vuelve a buscar.
    usuario = creado.data.user?.id ?? (await cliente.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === correoVolumen)!.id;
  }
  const { data: categoria } = await cliente.from("categorias").select("id").eq("nombre", "Sub 12 masculino").single();
  const { data: sede } = await cliente.from("sedes").select("id").eq("nombre", "Puembo").single();
  const alta = "2023-01-01T00:00:00Z";

  await insertar("familias", [
    { id: familiaVolumen, nombre: "Familia Volumen", creado_en: alta },
    { id: familiaVolumenDos, nombre: "Familia Volumen Dos", creado_en: alta },
  ]);
  await insertar("familia_miembros", [{ familia_id: familiaVolumen, user_id: usuario, vigente_desde: alta }], "familia_id,user_id");
  await insertar("alumnos", [
    { id: alumnoUno, nombres: "Bruno", apellidos: "Volumen", categoria_id: categoria!.id },
    { id: alumnoDos, nombres: "Clara", apellidos: "Volumen", categoria_id: categoria!.id },
  ]);
  await insertar(
    "familia_alumnos",
    [
      { familia_id: familiaVolumen, alumno_id: alumnoUno, vigente_desde: alta },
      { familia_id: familiaVolumen, alumno_id: alumnoDos, vigente_desde: alta },
      { familia_id: familiaVolumenDos, alumno_id: alumnoDos, vigente_desde: alta },
    ],
    "familia_id,alumno_id",
  );
  await insertar("planes", [{ id: planId, nombre: "Plan de volumen T020", tipo: "mensualidad", periodicidad: "mensual" }]);
  await insertar("matriculas", [
    { id: matricula(1), alumno_id: alumnoUno, sede_id: sede!.id, fecha_alta: alta },
    { id: matricula(2), alumno_id: alumnoDos, sede_id: sede!.id, fecha_alta: alta },
  ]);
  await insertar("matricula_planes", [
    { id: asignacion(1), matricula_id: matricula(1), plan_id: planId, vigente_desde: "2023-01-01" },
    { id: asignacion(2), matricula_id: matricula(2), plan_id: planId, vigente_desde: "2023-01-01" },
  ]);
  await insertar("cuentas_financieras", [{ id: cuentaVolumen, nombre: "Banco de volumen T020", tipo: "banco" }]);

  const datos = volumen();
  let k = 0;
  await insertar(
    "cargos",
    datos.cargos.map((c) => ({
      id: c.id,
      matricula_id: matricula(c.alumno),
      alumno_id: c.alumno === 1 ? alumnoUno : alumnoDos,
      asignacion_id: asignacion(c.alumno),
      plan_id: planId,
      plan_nombre: "Plan de volumen T020",
      periodo_desde: c.desde,
      periodo_hasta: c.desde,
      vence_el: c.desde,
      modo: "manual",
      motivo_importe: "Dato ficticio de volumen",
      importe_centavos: c.importe,
      emitido_por: administracionId,
      clave_operacion: clave(k++),
      ...(c.anulado ? { anulado_en: "2026-01-01T00:00:00Z", anulado_por: administracionId, motivo_anulacion: "Dato ficticio" } : {}),
    })),
  );
  let recibo = 0;
  await insertar(
    "pagos",
    datos.pagos.map((p) => ({
      id: p.id,
      familia_id: p.familia === 1 ? familiaVolumen : familiaVolumenDos,
      origen: "administracion",
      medio: "transferencia",
      importe_declarado_centavos: p.importe,
      importe_centavos: p.estado === "validado" ? p.importe : null,
      fecha_pago: p.fecha,
      referencia: `VOL-${p.id.slice(-6)}`,
      estado: p.estado,
      registrado_por: administracionId,
      revisado_por: p.estado === "validado" ? administracionId : null,
      revisado_en: p.estado === "validado" ? "2026-01-01T00:00:00Z" : null,
      recibo_numero: p.estado === "validado" ? 700_000_000 + recibo++ : null,
      clave_operacion: clave(k++),
    })),
  );
  const fila = (a: Aplicacion) => ({
    id: a.id,
    pago_id: a.pago,
    cargo_id: a.cargo,
    importe_centavos: a.importe,
    corrige_id: a.corrige ?? null,
    motivo: a.corrige ? "Corrección ficticia" : null,
    creado_por: administracionId,
    clave_operacion: clave(k++),
  });
  await insertar("aplicaciones_pago", datos.primeras.map(fila));
  await insertar("aplicaciones_pago", datos.correcciones.map(fila));
  const movimiento = (x: Movimiento) => ({
    id: x.id,
    cuenta_id: cuentaVolumen,
    tipo: x.tipo,
    fecha: x.fecha,
    concepto: x.pago ? "Pago ficticio de volumen" : "Gasto ficticio de volumen",
    importe_centavos: x.importe,
    pago_id: x.pago ?? null,
    revierte_id: x.revierte ?? null,
    reemplaza_id: x.reemplaza ?? null,
    motivo: x.revierte || x.reemplaza ? "Corrección ficticia" : null,
    registrado_por: administracionId,
    clave_operacion: clave(k++),
  });
  await insertar("movimientos_financieros", datos.movimientos.map(movimiento));
  await insertar("movimientos_financieros", datos.reversiones.filter((x) => x.revierte).map(movimiento));
  await insertar("movimientos_financieros", datos.reversiones.filter((x) => x.reemplaza).map(movimiento));
}
