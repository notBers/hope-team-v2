// Prueba en seco de la carga de enero (T014).
//
//   npm run carga:enero -- <carpeta> [--ensayar] [--json]
//
// Sin --ensayar solo lee las seis plantillas de la carpeta (docs/arranque) y
// muestra errores, duplicados, el orden de carga y la conciliación de conteos
// y centavos. No necesita base.
//
// Con --ensayar, además, crea en el contenedor del Supabase local una base
// temporal con todas las migraciones y sin datos (como un entorno nuevo), hace
// la carga con las funciones de administración dentro de una transacción,
// mide en el reporte el «pendiente de cobro», el saldo a favor y cada cuenta,
// lo compara con los archivos y deshace todo (ROLLBACK y DROP DATABASE). No
// toca la base local de trabajo, el entorno alojado ni usuarios reales.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { analizar, leerCsv, normalizar } from "../src/modules/academia/importacion/prueba-seco.ts";
import { ARCHIVOS, aCentavos, informeCarga, textoUsd, validarCarga } from "../src/modules/academia/importacion/carga-enero.ts";

const args = process.argv.slice(2);
const carpeta = args.find((a) => !a.startsWith("--"));
if (!carpeta) {
  console.error("Uso: npm run carga:enero -- <carpeta con las plantillas> [--ensayar] [--json]");
  process.exit(2);
}

const archivos = {};
for (const [clave, nombre] of Object.entries(ARCHIVOS)) {
  const ruta = join(carpeta, nombre);
  if (existsSync(ruta)) archivos[clave] = readFileSync(ruta, "utf8");
}
const resultado = validarCarga(archivos, { analizar, leerCsv, normalizar });

if (args.includes("--json")) console.log(JSON.stringify(resultado, null, 2));
else console.log(informeCarga(resultado));

if (!args.includes("--ensayar")) process.exit(resultado.lista ? 0 : 1);
if (!resultado.lista) {
  console.error("\nNo se ensaya la carga: corrige antes los errores y duplicados.");
  process.exit(1);
}

// ─── Ensayo en una transacción deshecha ────────────────────────────────────

const contenedor = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_hope-team";
const admin = "0e0e0e0e-0000-4000-8000-000000000001"; // administración de la base temporal
const baseEnsayo = `ensayo_carga_enero_${process.pid}`;
const psql = (sql, db) =>
  execFileSync("docker", ["exec", "-i", contenedor, "psql", "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-qtA"], {
    input: sql,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });

// Entorno nuevo: lo mínimo de Auth y Storage que usan las migraciones (igual
// que scripts/probar-migracion.mjs), todas las migraciones y una cuenta de
// administración.
function crearBaseEnsayo() {
  psql(`
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean default false,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
      name text, owner_id text, metadata jsonb, created_at timestamptz default now());
    alter table storage.objects enable row level security;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `, baseEnsayo);
  for (const archivo of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    psql(readFileSync(`supabase/migrations/${archivo}`, "utf8"), baseEnsayo);
  }
  psql(`insert into auth.users values ('${admin}', 'ensayo@ejemplo.test');
    insert into public.administradores (user_id) values ('${admin}');`, baseEnsayo);
}
const tabla = (nombre) =>
  leerCsv(archivos[nombre]).slice(1).filter((f) => f.some((c) => c.trim() !== "")).map((celdas) => {
    const cabecera = leerCsv(archivos[nombre])[0].map(normalizar);
    return Object.fromEntries(cabecera.map((c, i) => [c, (celdas[i] ?? "").replace(/\s+/g, " ").trim()]));
  });
const lit = (v) => (v === null || v === undefined || v === "" ? "null" : `'${String(v).replaceAll("'", "''")}'`);

const personal = tabla("personal");
const grupos = tabla("grupos");
const familias = tabla("familias");
const planes = tabla("planes");
const saldos = tabla("saldos");
const cuentas = tabla("cuentas");
// Los reportes no aceptan cortes futuros: si el ensayo corre antes del corte
// de los archivos, cargos, movimientos y reporte usan la fecha de hoy.
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const corte = resultado.conciliacion.corte > hoy ? hoy : resultado.conciliacion.corte;
if (corte !== resultado.conciliacion.corte) console.log(`\nEl corte ${resultado.conciliacion.corte} aún no llega: el ensayo usa ${corte} para cargos, cuentas y reporte.`);
const n = normalizar;

const sql = [];
sql.push(`
begin;
create temp table ensayo (clave text primary key, id uuid);
create temp table medida (que text primary key, valor bigint);
grant all on ensayo, medida to authenticated;
insert into medida select 'pendiente_antes', coalesce(sum(pendiente), 0) from public.saldo_cargos(${lit(corte)}::date);
insert into medida select 'a_favor_antes', coalesce(sum(a_favor), 0) from public.saldos_familias(${lit(corte)}::date);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${admin}","role":"authenticated"}', true);
do $carga$
declare
  v uuid;
begin`);
for (const p of personal.filter((p) => p.rol === "responsable")) {
  sql.push(`  insert into pg_temp.ensayo values (${lit("resp|" + n(p.nombre))}, public.admin_crear_entrenador(${lit(randomUUID())}, ${lit(p.nombre)}));`);
}
const categoriasVistas = new Set();
for (const g of grupos) {
  if (!categoriasVistas.has(n(g.categoria))) {
    categoriasVistas.add(n(g.categoria));
    // Las migraciones ya crean las categorías habituales: se reutilizan por
    // nombre y se les pone el orden del archivo.
    sql.push(`  v := (select id from public.categorias where lower(nombre) = lower(${lit(g.categoria)}));`);
    sql.push(`  if v is not null then insert into pg_temp.ensayo values ('reutilizada|' || v, v); end if;`);
    sql.push(`  insert into pg_temp.ensayo values (${lit("cat|" + n(g.categoria))}, public.admin_guardar_categoria(v, ${lit(g.categoria)}, ${Number(g.orden)}));`);
  }
  sql.push(
    `  insert into pg_temp.ensayo values (${lit("grp|" + n(g.grupo))}, public.admin_guardar_grupo(null, (select id from pg_temp.ensayo where clave = ${lit("cat|" + n(g.categoria))}), ${lit(g.grupo)}));`,
  );
}
for (const p of planes) {
  sql.push(`  v := (select id from public.planes where lower(nombre) = lower(${lit(p.plan)}));`);
  sql.push(`  if v is not null then insert into pg_temp.ensayo values ('reutilizada|' || v, v); end if;`);
  sql.push(`  insert into pg_temp.ensayo values (${lit("plan|" + n(p.plan))}, public.admin_guardar_plan(v, ${lit(p.plan)}, ${lit(p.tipo)}, ${lit(p.periodicidad)}));`);
  if (p.importe_usd) {
    sql.push(`  perform public.admin_crear_tarifa((select id from pg_temp.ensayo where clave = ${lit("plan|" + n(p.plan))}), ${aCentavos(p.importe_usd)}, ${lit(p.rige_desde)}::date);`);
  }
}
const familiasVistas = new Set();
for (const f of familias) {
  if (!familiasVistas.has(n(f.familia))) {
    familiasVistas.add(n(f.familia));
    sql.push(`  insert into pg_temp.ensayo values (${lit("fam|" + n(f.familia))}, public.admin_crear_familia(${lit(randomUUID())}, ${lit(f.familia)}));`);
  }
  const claveAlumno = `alu|${n(f.familia)}|${n(`${f.nombres} ${f.apellidos}`)}`;
  sql.push(
    `  insert into pg_temp.ensayo values (${lit(claveAlumno)}, public.admin_crear_alumno(${lit(f.nombres)}, ${lit(f.apellidos)}, ` +
      `(select id from pg_temp.ensayo where clave = ${lit("cat|" + n(f.categoria))}), (select id from pg_temp.ensayo where clave = ${lit("fam|" + n(f.familia))}), ` +
      `${f.grupo ? `(select id from pg_temp.ensayo where clave = ${lit("grp|" + n(f.grupo))})` : "null"}));`,
  );
  if (f.plan) {
    const plan = planes.find((p) => n(p.plan) === n(f.plan));
    sql.push(
      `  perform public.admin_asignar_plan((select id from pg_temp.ensayo where clave = ${lit(claveAlumno)}), (select id from pg_temp.ensayo where clave = ${lit("plan|" + n(f.plan))}), ${lit(plan.rige_desde)}::date, null);`,
    );
  }
}
// Deuda inicial: un cargo de pago único por alumno con el importe exacto.
const planSaldo = planes.find((p) => n(p.plan) === n("Saldo anterior a enero"));
for (const s of saldos) {
  const deuda = aCentavos(s.deuda_usd || "0");
  if (!deuda) continue;
  const claveAlumno = `alu|${n(s.familia)}|${n(s.alumno)}`;
  sql.push(`  v := public.admin_asignar_plan((select id from pg_temp.ensayo where clave = ${lit(claveAlumno)}), (select id from pg_temp.ensayo where clave = ${lit("plan|" + n(planSaldo.plan))}), ${lit(corte)}::date, ${lit(corte)}::date);`);
  sql.push(
    `  perform public.admin_emitir_cargo(v, ${lit(corte)}::date, ${lit(corte)}::date, (${lit(corte)}::date + ${Number(planSaldo.dias_hasta_vencimiento) || 0}), ${deuda}, ${lit(`Saldo al ${corte}. ${s.soporte}`.slice(0, 200))}, ${lit(randomUUID())});`,
  );
}
// Cuentas: el saldo al corte es dinero que ya está en la cuenta (no es un
// pago de familias). El saldo a favor de familias NO se carga aquí.
for (const c of cuentas) {
  const saldo = aCentavos(c.saldo_inicial_usd, { negativo: true });
  sql.push(`  insert into pg_temp.ensayo values (${lit("cta|" + n(c.cuenta))}, public.admin_crear_cuenta_financiera(${lit(c.cuenta)}, ${lit(c.tipo)}));`);
  if (saldo) {
    sql.push(
      `  perform public.admin_registrar_movimiento((select id from pg_temp.ensayo where clave = ${lit("cta|" + n(c.cuenta))}), ${lit(saldo > 0 ? "ingreso" : "gasto")}, ${lit(corte)}::date, ${lit(`Saldo inicial al ${c.fecha}`)}, ${lit(c.soporte.slice(0, 80))}, ${saldo}, ${lit(randomUUID())});`,
    );
  }
}
sql.push(`end
$carga$;
reset role;
insert into medida select 'pendiente_despues', coalesce(sum(pendiente), 0) from public.saldo_cargos(${lit(corte)}::date);
insert into medida select 'a_favor_despues', coalesce(sum(a_favor), 0) from public.saldos_familias(${lit(corte)}::date);
select 'medida|' || que || '|' || valor from medida order by que;
select 'cuenta|' || c.nombre || '|' || s.saldo from public.saldos_cuentas(${lit(corte)}::date) s join public.cuentas_financieras c on c.id = s.cuenta_id
  join ensayo e on e.id = c.id order by c.nombre;
select 'grupo|' || g.nombre || '|' || count(ag.id) from ensayo e join public.grupos g on g.id = e.id
  left join public.asignaciones_grupo ag on ag.grupo_id = g.id and ag.vigente_hasta is null group by g.nombre order by g.nombre;
select 'conteo|reutilizadas|' || count(*) from ensayo where clave like 'reutilizada|%';
select 'conteo|categorias_catalogo|' || count(*) from public.categorias where archivado_en is null;
select 'conteo|familias|' || count(*) from ensayo where clave like 'fam|%';
select 'conteo|alumnos|' || count(*) from ensayo where clave like 'alu|%';
select 'conteo|vinculos|' || count(*) from public.familia_alumnos fa join ensayo e on e.id = fa.alumno_id where fa.revocado_en is null;
select 'conteo|asignaciones|' || count(*) from public.matricula_planes mp join public.matriculas m on m.id = mp.matricula_id join ensayo e on e.id = m.alumno_id where mp.anulado_en is null;
select 'conteo|pagos_nuevos|' || count(*) from public.pagos p join ensayo e on e.id = p.familia_id;
rollback;
`);

let salida;
let creada = false;
try {
  psql(`create database ${baseEnsayo}`, "postgres");
  creada = true;
  crearBaseEnsayo();
  salida = psql(sql.join("\n"), baseEnsayo);
} catch (error) {
  console.error("\nEl ensayo falló y la transacción se deshizo:\n" + String(error.stderr ?? error.message));
  process.exitCode = 1;
} finally {
  if (creada) psql(`drop database ${baseEnsayo}`, "postgres");
}
if (salida === undefined) process.exit(1);

const datos = { medida: {}, cuenta: {}, grupo: {}, conteo: {} };
for (const linea of salida.split("\n")) {
  const [tipo, clave, valor] = linea.split("|");
  if (datos[tipo]) datos[tipo][clave] = Number(valor);
}
const c = resultado.conciliacion;
const comprobaciones = [
  ["Pendiente de cobro agregado", datos.medida.pendiente_despues - datos.medida.pendiente_antes, c.deudaInicial.centavos, true],
  ["Saldo a favor agregado (debe ser 0: no se carga)", datos.medida.a_favor_despues - datos.medida.a_favor_antes, 0, true],
  ["Pagos creados (debe ser 0: ni deuda ni cuentas crean pagos)", datos.conteo.pagos_nuevos, 0],
  ["Familias", datos.conteo.familias, c.familias],
  ["Alumnos", datos.conteo.alumnos, c.alumnos],
  ["Vínculos familia-alumno", datos.conteo.vinculos, c.alumnos],
  ["Asignaciones de plan (mensualidades + saldo anterior)", datos.conteo.asignaciones, c.asignacionesPlan + c.deudaInicial.alumnos],
  ...Object.entries(c.cuentas.porCuenta).map(([cuenta, centavos]) => [`Saldo de ${cuenta}`, datos.cuenta[cuenta], centavos, true]),
  ...Object.entries(c.alumnosPorGrupo).map(([grupo, k]) => [`Alumnos en ${grupo}`, datos.grupo[grupo], k]),
];
console.log("\nEnsayo en una base nueva con todas las migraciones (transacción deshecha y base borrada):");
console.log(`- Categorías o planes que ya traían las migraciones y se reutilizan: ${datos.conteo.reutilizadas}. Quedan ${datos.conteo.categorias_catalogo} categorías activas en el catálogo: archiva las que el club no use.`);
let bien = true;
for (const [que, real, esperado, usd] of comprobaciones) {
  const ok = real === esperado;
  bien &&= ok;
  const f = (x) => (usd ? textoUsd(x ?? 0) : String(x));
  console.log(`- ${ok ? "OK " : "NO "} ${que}: ${f(real)}${ok ? "" : ` (se esperaba ${f(esperado)})`}`);
}
console.log(bien ? "\nLa base acepta la carga y cuadra con los archivos. No quedó nada guardado." : "\nLa carga no cuadra: revisar antes de la carga real.");
process.exit(bien ? 0 : 1);
