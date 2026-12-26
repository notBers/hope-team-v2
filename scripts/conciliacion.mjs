// Conciliación financiera independiente (T014).
//
//   npm run conciliacion -- [--excel <archivo.xlsx>] [--corte AAAA-MM-DD]
//
// Recalcula desde las tablas, sin usar el reporte, cinco bloques por separado:
//   1. Cargos: emitidos, aplicado y pendiente, cargo por cargo.
//   2. Recibos: número único en cada pago validado o anulado, ninguno en los
//      que siguen en revisión.
//   3. Caja y banco: saldo de cada cuenta y cada pago validado registrado una
//      sola vez por su importe, o ninguna.
//   4. Saldo a favor: pagado menos aplicado por familia; ningún pago aplicado
//      por encima de su importe; aplicar crédito no crea movimientos.
//   5. Excel: suma de las filas de cada hoja del libro que entrega la app.
// Después compara cada cifra con admin_reporte_financiero, que es lo que ven
// la pantalla Reportes y el Excel.
//
// Solo lee. Usa el contenedor de la base local (SUPABASE_DB_CONTAINER).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";

const argumentos = process.argv.slice(2);
const opcion = (nombre) => {
  const i = argumentos.indexOf(nombre);
  return i >= 0 ? argumentos[i + 1] : undefined;
};
const corte = opcion("--corte") ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(corte)) throw new Error("La fecha de corte va como AAAA-MM-DD.");
const contenedor = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_hope-team";
const psql = (sql) =>
  execFileSync("docker", ["exec", "-i", contenedor, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA"], {
    input: sql,
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
const json = (sql) => JSON.parse(psql(sql).trim().split("\n").at(-1));

// ─── Cifras desde las tablas ──────────────────────────────────────────────
const crudo = json(`
with
cargos_c as (select * from public.cargos where anulado_en is null and periodo_desde <= '${corte}'),
pagos_v as (select * from public.pagos where estado = 'validado' and fecha_pago <= '${corte}'),
aplic as (select ap.* from public.aplicaciones_pago ap where ap.pago_id in (select id from pagos_v) and ap.cargo_id in (select id from cargos_c)),
por_cargo as (select c.id, c.importe_centavos, coalesce(sum(a.importe_centavos), 0) as aplicado from cargos_c c left join aplic a on a.cargo_id = c.id group by c.id, c.importe_centavos),
por_pago as (
  select p.id, p.familia_id, p.importe_centavos,
    coalesce((select sum(a.importe_centavos) from aplic a where a.pago_id = p.id), 0) as aplicado,
    coalesce((select sum(m.importe_centavos) from public.movimientos_financieros m where m.pago_id = p.id and m.fecha <= '${corte}'), 0) as en_caja
  from pagos_v p
),
anulados as (
  select p.id, p.importe_centavos,
    coalesce((select sum(m.importe_centavos) from public.movimientos_financieros m where m.pago_id = p.id), 0) as en_caja,
    coalesce((select sum(a.importe_centavos) from public.aplicaciones_pago a where a.pago_id = p.id), 0) as aplicado
  from public.pagos p where p.estado = 'anulado' and p.fecha_pago <= '${corte}'
),
por_cuenta as (
  select c.id, coalesce(sum(m.importe_centavos), 0) as saldo
  from public.cuentas_financieras c left join public.movimientos_financieros m on m.cuenta_id = c.id and m.fecha <= '${corte}'
  group by c.id
)
select jsonb_build_object(
  'cargos', jsonb_build_object(
    'cantidad', (select count(*) from por_cargo),
    'importe', (select coalesce(sum(importe_centavos), 0) from por_cargo),
    'aplicado', (select coalesce(sum(aplicado), 0) from por_cargo),
    'pendiente', (select coalesce(sum(importe_centavos - aplicado), 0) from por_cargo),
    'fuera_de_rango', (select count(*) from por_cargo where aplicado < 0 or aplicado > importe_centavos),
    'por_cargo', (select coalesce(jsonb_object_agg(id, aplicado), '{}') from por_cargo),
    'aplicado_a_anulados', (select coalesce(sum(a.importe_centavos), 0) from public.aplicaciones_pago a join public.cargos c on c.id = a.cargo_id where c.anulado_en is not null)
  ),
  'recibos', jsonb_build_object(
    'validados_sin_numero', (select count(*) from public.pagos where estado in ('validado', 'anulado') and recibo_numero is null),
    'en_revision_con_numero', (select count(*) from public.pagos where estado not in ('validado', 'anulado') and recibo_numero is not null),
    'repetidos', (select count(*) from (select recibo_numero from public.pagos where recibo_numero is not null group by 1 having count(*) > 1) x),
    'emitidos', (select count(recibo_numero) from public.pagos),
    'mayor', (select max(recibo_numero) from public.pagos)
  ),
  'caja', jsonb_build_object(
    'saldo', (select coalesce(sum(saldo), 0) from por_cuenta),
    'por_cuenta', (select coalesce(jsonb_object_agg(id, saldo), '{}') from por_cuenta),
    'pagos_en_caja', (select coalesce(sum(en_caja), 0) from por_pago),
    'pagos_en_caja_cantidad', (select count(*) from por_pago where en_caja = importe_centavos),
    'pagos_sin_registrar', (select coalesce(sum(importe_centavos), 0) from por_pago where en_caja = 0),
    'pagos_sin_registrar_cantidad', (select count(*) from por_pago where en_caja = 0),
    'pagos_descuadrados', (select count(*) from por_pago where en_caja not in (0, importe_centavos)),
    'anulados_con_caja', (select count(*) from anulados where en_caja <> 0)
  ),
  'credito', jsonb_build_object(
    'pagos_validados', (select coalesce(sum(importe_centavos), 0) from por_pago),
    'pagos_validados_cantidad', (select count(*) from por_pago),
    'pagos_aplicado', (select coalesce(sum(aplicado), 0) from por_pago),
    'saldo_a_favor', (select coalesce(sum(importe_centavos - aplicado), 0) from por_pago),
    'pagos_sobreaplicados', (select count(*) from por_pago where aplicado > importe_centavos or aplicado < 0),
    'anulados', (select coalesce(sum(importe_centavos), 0) from anulados),
    'anulados_cantidad', (select count(*) from anulados),
    'anulados_con_aplicaciones', (select count(*) from anulados where aplicado <> 0),
    'por_familia', (select coalesce(jsonb_object_agg(familia_id, jsonb_build_array(pagado, aplicado)), '{}')
      from (select familia_id, sum(importe_centavos) as pagado, sum(aplicado) as aplicado from por_pago group by 1) f)
  )
);`);

// ─── Reporte que ven la pantalla y el Excel ───────────────────────────────
const admin = psql("select user_id from public.administradores where revocado_en is null order by user_id limit 1;").trim();
if (!admin) throw new Error("La base no tiene administración activa.");
const reporte = json(`
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${admin}","role":"authenticated"}', true) \\g /dev/null
select public.admin_reporte_financiero('${corte}');
rollback;`);
const t = reporte.totales;

// ─── Comparación ──────────────────────────────────────────────────────────
const resultados = [];
const usd = (c) => `USD ${(c / 100).toFixed(2)}`;
function cotejar(bloque, texto, base, otro, formato = usd) {
  resultados.push({ bloque, texto, ok: base === otro, detalle: base === otro ? formato(base) : `tablas ${formato(base)} · comparado ${formato(otro)}` });
}
function exigir(bloque, texto, ok, detalle = "") {
  resultados.push({ bloque, texto, ok, detalle });
}
const cantidad = (n) => String(n);

const { cargos, recibos, caja, credito } = crudo;
cotejar("Cargos", "Cargos emitidos (período iniciado)", cargos.importe, t.cargos);
cotejar("Cargos", "Número de cargos", cargos.cantidad, reporte.cargos.length, cantidad);
cotejar("Cargos", "Aplicado a cargos", cargos.aplicado, t.cargos_aplicado);
cotejar("Cargos", "Pendiente de cobro", cargos.pendiente, t.cargos_pendiente);
exigir("Cargos", "Ningún cargo con aplicado negativo o mayor que su importe", cargos.fuera_de_rango === 0, `${cargos.fuera_de_rango} fuera de rango`);
exigir("Cargos", "Cargos anulados sin importe aplicado", cargos.aplicado_a_anulados === 0, usd(cargos.aplicado_a_anulados));
const cargoDistinto = reporte.cargos.filter((c) => cargos.por_cargo[c.id] !== c.aplicado).length;
exigir("Cargos", "Aplicado de cada cargo igual en tablas y reporte", cargoDistinto === 0, `${cargoDistinto} distintos de ${reporte.cargos.length}`);

exigir("Recibos", "Cada pago validado o anulado tiene su número", recibos.validados_sin_numero === 0, `${recibos.validados_sin_numero} sin número`);
exigir("Recibos", "Ningún comprobante en revisión u observado tiene número", recibos.en_revision_con_numero === 0, `${recibos.en_revision_con_numero} con número`);
exigir("Recibos", "Ningún número repetido", recibos.repetidos === 0, `${recibos.emitidos} emitidos, el mayor ${recibos.mayor}`);

cotejar("Caja y banco", "Saldo de todas las cuentas", caja.saldo, t.saldo_cuentas);
const cuentaDistinta = reporte.cuentas.filter((c) => caja.por_cuenta[c.id] !== c.saldo).length;
exigir("Caja y banco", "Saldo de cada cuenta igual en tablas y reporte", cuentaDistinta === 0, `${cuentaDistinta} distintas de ${reporte.cuentas.length}`);
cotejar("Caja y banco", "Pagos registrados en caja o banco", caja.pagos_en_caja, t.pagos_en_caja);
cotejar("Caja y banco", "Cantidad registrada una vez", caja.pagos_en_caja_cantidad, t.pagos_en_caja_cantidad, cantidad);
cotejar("Caja y banco", "Pagos validados sin registrar", caja.pagos_sin_registrar, t.pagos_sin_registrar);
cotejar("Caja y banco", "Cantidad sin registrar", caja.pagos_sin_registrar_cantidad, t.pagos_sin_registrar_cantidad, cantidad);
exigir("Caja y banco", "Ningún pago registrado dos veces o por otro importe", caja.pagos_descuadrados === 0 && t.pagos_descuadrados === 0, `${caja.pagos_descuadrados}`);
exigir("Caja y banco", "Los pagos anulados quedan en cero en caja", caja.anulados_con_caja === 0, `${caja.anulados_con_caja} con importe`);

cotejar("Saldo a favor", "Pagos validados", credito.pagos_validados, t.pagos_validados);
cotejar("Saldo a favor", "Cantidad de pagos validados", credito.pagos_validados_cantidad, t.pagos_validados_cantidad, cantidad);
cotejar("Saldo a favor", "Pagos aplicados a cargos", credito.pagos_aplicado, t.pagos_aplicado);
cotejar("Saldo a favor", "Saldo a favor de las familias", credito.saldo_a_favor, t.saldo_a_favor);
cotejar("Saldo a favor", "Aplicado visto desde cargos y desde pagos", cargos.aplicado, credito.pagos_aplicado);
exigir("Saldo a favor", "Ningún pago aplicado por encima de su importe", credito.pagos_sobreaplicados === 0, `${credito.pagos_sobreaplicados}`);
exigir(
  "Saldo a favor",
  "Pagos validados = registrados en caja + sin registrar",
  credito.pagos_validados === caja.pagos_en_caja + caja.pagos_sin_registrar,
  `${usd(credito.pagos_validados)} = ${usd(caja.pagos_en_caja)} + ${usd(caja.pagos_sin_registrar)}`,
);
cotejar("Saldo a favor", "Pagos anulados (no suman)", credito.anulados, t.pagos_anulados);
exigir("Saldo a favor", "Los pagos anulados no quedan aplicados", credito.anulados_con_aplicaciones === 0, `${credito.anulados_con_aplicaciones}`);
const familiaDistinta = reporte.familias.filter((f) => {
  const [pagado, aplicado] = credito.por_familia[f.id] ?? [0, 0];
  return pagado !== f.pagado || aplicado !== f.aplicado || f.a_favor !== pagado - aplicado;
}).length;
exigir("Saldo a favor", "Pagado, aplicado y a favor de cada familia", familiaDistinta === 0, `${familiaDistinta} distintas de ${reporte.familias.length}`);

// ─── Excel ────────────────────────────────────────────────────────────────
const archivoExcel = opcion("--excel");
if (archivoExcel) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(readFileSync(archivoExcel));
  // Filas de datos: debajo de la cabecera y antes de la fila «Total».
  const filas = (nombre) => {
    const hoja = libro.getWorksheet(nombre);
    const salida = [];
    let fin = false;
    hoja.eachRow((fila, i) => {
      if (i === 1 || fin) return;
      const valores = fila.values.slice(1);
      if (valores.some((v) => v === "Total")) {
        fin = true;
        return;
      }
      salida.push(valores);
    });
    return salida;
  };
  const centavos = (v) => Math.round(Number(v ?? 0) * 100);
  const suma = (lista, col) => lista.reduce((s, f) => s + centavos(f[col]), 0);
  const corteExcel = libro.getWorksheet("Resumen").getRow(2).getCell(2).value;
  exigir("Excel", "Fecha de corte del libro", corteExcel instanceof Date && corteExcel.toISOString().slice(0, 10) === corte, String(corte));
  const movimientos = filas("Movimientos");
  cotejar("Excel", "Hoja Movimientos: suma de importes = saldo de cuentas", suma(movimientos, 9), caja.saldo);
  const hojaCargos = filas("Cargos");
  cotejar("Excel", "Hoja Cargos: número de filas", hojaCargos.length, cargos.cantidad, cantidad);
  cotejar("Excel", "Hoja Cargos: importe", suma(hojaCargos, 6), cargos.importe);
  cotejar("Excel", "Hoja Cargos: aplicado", suma(hojaCargos, 7), cargos.aplicado);
  cotejar("Excel", "Hoja Cargos: pendiente", suma(hojaCargos, 8), cargos.pendiente);
  const saldos = filas("Saldos");
  cotejar("Excel", "Hoja Saldos: pagos validados", suma(saldos, 1), credito.pagos_validados);
  cotejar("Excel", "Hoja Saldos: aplicado", suma(saldos, 2), credito.pagos_aplicado);
  cotejar("Excel", "Hoja Saldos: saldo a favor", suma(saldos, 3), credito.saldo_a_favor);
  const sinRegistrar = filas("Pagos sin registrar");
  cotejar("Excel", "Hoja Pagos sin registrar: filas", sinRegistrar.length, caja.pagos_sin_registrar_cantidad, cantidad);
  cotejar("Excel", "Hoja Pagos sin registrar: importe", suma(sinRegistrar, 4), caja.pagos_sin_registrar);
}

// ─── Informe ──────────────────────────────────────────────────────────────
console.log(`Conciliación al ${corte}: tablas de la base frente a Reportes${archivoExcel ? " y al Excel" : ""}.`);
let bloque = "";
for (const r of resultados) {
  if (r.bloque !== bloque) {
    bloque = r.bloque;
    console.log(`\n${bloque}`);
  }
  console.log(`- ${r.ok ? "OK " : "NO "} ${r.texto}${r.detalle ? `: ${r.detalle}` : ""}`);
}
const fallos = resultados.filter((r) => !r.ok).length;
console.log(fallos === 0 ? `\nTodo cuadra (${resultados.length} comprobaciones).` : `\n${fallos} de ${resultados.length} comprobaciones no cuadran.`);
if (!archivoExcel) console.log("Sin --excel no se cotejó el libro.");
process.exit(fallos === 0 ? 0 : 1);
