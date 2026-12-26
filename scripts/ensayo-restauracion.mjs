// Ensayo de copia y restauración de base y Storage (T014).
//
//   npm run ensayo:restauracion -- <carpeta fuera del repositorio>
//
// Solo contra el Supabase local, que hace de proyecto desechable:
//  1. «preparar» (Playwright) crea una familia con un comprobante validado y
//     guarda lo que ven administración y familia: reporte, Excel, saldos y el
//     archivo privado.
//  2. Huella de la base: filas por tabla, usuarios de Auth, objetos de Storage,
//     sumas de cargos, saldos y cuentas, y el reporte financiero completo.
//  3. Copia con los mismos comandos que DESPLIEGUE §6: volcado de datos con la
//     CLI de Supabase y descarga de todos los objetos de Storage.
//  4. Pérdida simulada: `supabase db reset --no-seed` deja un proyecto nuevo
//     con las migraciones y sin datos.
//  5. Restauración: vacía las tablas que trae el volcado, carga los datos sin
//     disparadores y sube de nuevo cada archivo a su ruta.
//  6. Repite la huella y «verificar» (Playwright) con las mismas contraseñas.
//
// La carpeta guarda la copia, las huellas y el informe. No la subas al
// repositorio: contiene datos de la base local.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const destino = process.argv[2];
if (!destino) {
  console.error("Uso: npm run ensayo:restauracion -- <carpeta fuera del repositorio>");
  process.exit(2);
}
// Validar antes de arrancar la app, escribir archivos o consultar Docker.
process.loadEnvFile(".env.local");
const url = new URL(process.env.SUPABASE_URL ?? "");
if (url.hostname !== "127.0.0.1" || url.protocol !== "http:" || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error("Solo contra el Supabase local con sus claves de prueba.");
}
const supabase = createClient(url.origin, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const ruta = resolve(destino);
const carpeta = join(realpathSync(dirname(ruta)), basename(ruta));
const repo = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const desdeRepo = relative(repo, carpeta);
if (!desdeRepo || (!isAbsolute(desdeRepo) && desdeRepo.split(/[\\/]/)[0] !== "..")) {
  throw new Error("Guarda la copia en una carpeta nueva fuera del repositorio.");
}
process.umask(0o077);
mkdirSync(carpeta);
mkdirSync(join(carpeta, "storage"));
const contenedor = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_hope-team";
const registro = [];
const paso = (texto) => {
  const linea = `[${new Date().toISOString().slice(11, 19)}] ${texto}`;
  registro.push(linea);
  console.log(linea);
};
const psql = (sql, opciones = {}) =>
  execFileSync("docker", ["exec", "-i", contenedor, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA", ...(opciones.args ?? [])], {
    input: sql,
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
const ejecutar = (cmd, args, env = {}) => execFileSync(cmd, args, { stdio: "inherit", env: { ...process.env, ...env } });

// Huella de la base: lo que debe ser idéntico después de restaurar.
function huella(opciones = { reporte: true }) {
  const salida = psql(`
    select 'filas|' || format('%I.%I', schemaname, relname) || '|' ||
      (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text
    from pg_stat_user_tables where schemaname in ('public', 'privado', 'auth', 'storage') order by 1;
    select 'storage|' || bucket_id || '|' || count(*) || '|' || coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects group by bucket_id order by 1;
    select 'suma|cargos|' || coalesce(sum(importe_centavos), 0) || '|' || count(*) from public.cargos;
    select 'suma|aplicaciones|' || coalesce(sum(importe_centavos), 0) || '|' || count(*) from public.aplicaciones_pago;
    select 'suma|pagos|' || coalesce(sum(importe_centavos), 0) || '|' || count(*) from public.pagos;
    select 'suma|movimientos|' || coalesce(sum(importe_centavos), 0) || '|' || count(*) from public.movimientos_financieros;
    select 'suma|saldo_cargos|' || md5(coalesce(json_agg(s)::text, '')) from public.saldo_cargos((now() at time zone 'America/Mexico_City')::date) s;
    select 'suma|saldos_familias|' || md5(coalesce(json_agg(s order by familia_id)::text, '')) from public.saldos_familias((now() at time zone 'America/Mexico_City')::date) s;
    select 'suma|saldos_cuentas|' || md5(coalesce(json_agg(s order by cuenta_id)::text, '')) from public.saldos_cuentas((now() at time zone 'America/Mexico_City')::date) s;
    select 'auth|usuarios|' || count(*) || '|' || md5(string_agg(id::text || email || encrypted_password, ',' order by id)) from auth.users;
    select 'recibos|ultimo|' || coalesce(max(recibo_numero), 0) from public.pagos;
  `);
  const h = {};
  for (const linea of salida.split("\n").filter(Boolean)) {
    const [tipo, clave, ...valor] = linea.split("|");
    h[`${tipo}:${clave}`] = valor.join("|");
  }
  // El reporte completo, como lo pide la administración. En la base recién
  // reiniciada no hay administración y no se puede pedir.
  if (!opciones.reporte) return h;
  const reporte = psql(`
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
    select md5(regexp_replace(public.admin_reporte_financiero((now() at time zone 'America/Mexico_City')::date)::text, '"generado_en": "[^"]*"', ''));
    rollback;`);
  h["reporte:admin_reporte_financiero"] = reporte.trim().split("\n").at(-1);
  return h;
}

function objetos() {
  const filas = psql(`select bucket_id || '|' || name || '|' || coalesce(metadata->>'mimetype', 'application/octet-stream') from storage.objects order by 1`);
  return filas.split("\n").filter(Boolean).map((l) => {
    const [bucket, nombre, tipo] = l.split("|");
    return { bucket, nombre, tipo };
  });
}

const sha = (b) => createHash("sha256").update(b).digest("hex");
const playwright = (fase) =>
  ejecutar("npx", ["playwright", "test", "--config", "playwright.restauracion.config.ts", "--reporter=line", "--trace", "off"], {
    RESTAURACION_FASE: fase,
    RESTAURACION_DIR: carpeta,
  });

if (psql("select count(*) from public.administradores").trim() === "0") {
  console.error("La base local no tiene datos de prueba. Ejecuta antes npm run db:reset (y npm run build si cambió el código).");
  process.exit(2);
}

// 1. Preparar.
paso("1. Preparación con la aplicación: familia, comprobante validado y lecturas de referencia");
playwright("preparar");

// 2. Huella antes.
paso("2. Huella de la base antes de la copia");
const antes = huella();
writeFileSync(join(carpeta, "huella-antes.json"), JSON.stringify(antes, null, 2));

// 3. Copia: datos con la CLI y archivos de Storage.
paso("3. Copia de datos con `supabase db dump --local --data-only --use-copy`");
ejecutar("npx", ["supabase", "db", "dump", "--local", "--data-only", "--use-copy", "-f", join(carpeta, "datos.sql")]);
const lista = objetos();
const sumas = {};
for (const o of lista) {
  const { data, error } = await supabase.storage.from(o.bucket).download(o.nombre);
  if (error) throw new Error(`No se pudo copiar ${o.bucket}/${o.nombre}: ${error.message}`);
  const contenido = Buffer.from(await data.arrayBuffer());
  const destino = join(carpeta, "storage", o.bucket, o.nombre);
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, contenido);
  sumas[`${o.bucket}/${o.nombre}`] = sha(contenido);
}
writeFileSync(join(carpeta, "storage.json"), JSON.stringify({ objetos: lista, sumas }, null, 2));
paso(`   ${lista.length} objetos de Storage copiados`);

const volcado = readFileSync(join(carpeta, "datos.sql"), "utf8").replace(/^COPY [^\n]+ FROM stdin;\n\\\.\n/gm, "");
writeFileSync(join(carpeta, "datos-con-filas.sql"), volcado);
const tablas = [...new Set([...volcado.matchAll(/^COPY ("[^"]+"\."[^"]+")/gm)].map((m) => m[1]))];
if (!tablas.length) throw new Error("El volcado no contiene tablas para restaurar.");

// 4. Pérdida simulada.
paso("4. Proyecto nuevo: `supabase db reset --no-seed` (migraciones sin datos)");
ejecutar("npx", ["supabase", "db", "reset", "--no-seed"]);
const vacia = huella({ reporte: false });
paso(`   Tras el reinicio: ${vacia["auth:usuarios"]?.split("|")[0] ?? 0} usuarios, ${Object.keys(vacia).filter((k) => k.startsWith("storage:")).length} buckets con objetos`);

// 5. Restauración.
paso("5. Restauración: se vacían las tablas del volcado y se cargan los datos sin disparadores");
// Las tablas internas sin filas (algunas de Storage no son del usuario
// postgres) se quitan del volcado: solo se vacían y cargan las que traen datos.
psql(`set client_min_messages = warning; set session_replication_role = replica; truncate ${tablas.join(", ")} cascade;
${volcado}`, {
  args: ["--single-transaction", "--file=-"],
});
paso(`   ${tablas.length} tablas restauradas`);
// `db reset` reinicia los contenedores: se espera a que Storage responda.
for (let intento = 0; ; intento++) {
  const { error } = await supabase.storage.listBuckets().catch((e) => ({ error: e }));
  if (!error) break;
  if (intento >= 60) throw new Error(`Storage no responde tras el reinicio: ${error.message}`);
  await new Promise((r) => setTimeout(r, 2000));
}
let subidos = 0;
for (const o of lista) {
  const contenido = readFileSync(join(carpeta, "storage", o.bucket, o.nombre));
  const { error } = await supabase.storage.from(o.bucket).upload(o.nombre, contenido, { upsert: true, contentType: o.tipo });
  if (error) throw new Error(`No se pudo restaurar ${o.bucket}/${o.nombre}: ${error.message}`);
  const { data } = await supabase.storage.from(o.bucket).download(o.nombre);
  if (sha(Buffer.from(await data.arrayBuffer())) !== sumas[`${o.bucket}/${o.nombre}`]) throw new Error(`Contenido distinto en ${o.bucket}/${o.nombre}`);
  subidos++;
}
paso(`   ${subidos} archivos devueltos a Storage con el mismo contenido (SHA-256)`);

// 6. Verificación.
paso("6. Huella después de restaurar");
const despues = huella();
writeFileSync(join(carpeta, "huella-despues.json"), JSON.stringify(despues, null, 2));
const diferencias = Object.keys({ ...antes, ...despues }).filter((k) => antes[k] !== despues[k]);
for (const k of diferencias) paso(`   DIFERENCIA ${k}: antes ${antes[k]} · después ${despues[k]}`);
paso(`   ${Object.keys(antes).length} comprobaciones de base, ${diferencias.length} diferencias`);
paso("7. Verificación con la aplicación: acceso, archivo privado, saldos, reporte y Excel");
playwright("verificar");
writeFileSync(join(carpeta, "informe.txt"), registro.join("\n") + "\n");
if (diferencias.length) process.exit(1);
paso("Restauración comprobada: la base, los archivos y lo que ve cada perfil coinciden con la copia.");
writeFileSync(join(carpeta, "informe.txt"), registro.join("\n") + "\n");
