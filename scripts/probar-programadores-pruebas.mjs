// Ensayo local de supabase/entornos/pruebas/programadores.sql (T027 C, D040).
// Aplica el script en el Supabase local, comprueba las tareas de pg_cron, ejecuta la
// emisión y llama por pg_net a la app local como lo haría Supabase Cron con Vercel.
// Al final aplica quitar_programadores.sql. No llama a Meta ni imprime secretos.
//
//   npm run build && npx next start -p 3100 -H 0.0.0.0     (en otra terminal)
//   node scripts/probar-programadores-pruebas.mjs [--url http://172.18.0.1:3100]
//
// La URL debe ser la puerta de enlace de la red de Docker de Supabase (el contenedor
// de la base no ve 127.0.0.1 del anfitrión).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const db = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!/@(127\.0\.0\.1|localhost):54322\//.test(db)) throw new Error("Este ensayo solo se ejecuta contra el Supabase local.");
const i = process.argv.indexOf("--url");
const base = i > 0 ? process.argv[i + 1] : "http://172.18.0.1:3100";
const secreto = process.env.WA_PROGRAMADOR_SECRETO;
if (!secreto) throw new Error("Falta WA_PROGRAMADOR_SECRETO en .env.local (npm run db:env).");

// psql recibe los valores como variables por la entrada estándar: no aparecen en la línea de órdenes.
function sql(texto, variables = {}) {
  const sets = Object.entries(variables).map(([k, v]) => `\\set ${k} '${String(v).replaceAll("'", "''")}'`);
  return execFileSync("psql", [db, "-v", "ON_ERROR_STOP=1", "-Atq"], { input: [...sets, texto].join("\n"), encoding: "utf8" }).trim();
}
const archivo = (ruta) => execFileSync("psql", [db, "-v", "ON_ERROR_STOP=1", "-q", "-f", ruta], { encoding: "utf8" });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function respuesta(id) {
  for (let n = 0; n < 60; n++) {
    const fila = sql(`select coalesce(estado::text,'') || '|' || coalesce(cuerpo::text,'') || '|' || coalesce(error,'') from pruebas_alojadas.respuesta(${Number(id)})`);
    if (fila) {
      const [estado, ...resto] = fila.split("|");
      const error = resto.pop();
      return { estado: Number(estado) || null, cuerpo: resto.join("|") ? JSON.parse(resto.join("|")) : null, error };
    }
    await espera(500);
  }
  throw new Error(`Sin respuesta de pg_net para la petición ${id}.`);
}
let ok = 0;
const paso = (t) => console.log(`ok ${++ok} - ${t}`);

try {
  archivo("supabase/entornos/pruebas/quitar_programadores.sql");
  sql(
    `select vault.create_secret(:'base', 'pruebas_url_base');
     select vault.create_secret(:'secreto', 'pruebas_wa_programador');`,
    { base, secreto },
  );
  archivo("supabase/entornos/pruebas/programadores.sql");
  archivo("supabase/entornos/pruebas/programadores.sql");
  paso("el script se aplica dos veces sin error");

  const tareas = sql("select jobname || ' ' || schedule from cron.job where jobname like 'pruebas-%' order by jobname").split("\n");
  assert.deepEqual(tareas, ["pruebas-emision 10 11 * * *", "pruebas-whatsapp * * * * *"]);
  paso("dos tareas, una por nombre, con su horario");

  const privilegios = sql(
    "select count(*) from information_schema.routine_privileges where routine_schema = 'pruebas_alojadas' and grantee in ('anon','authenticated','service_role','PUBLIC')",
  );
  assert.equal(privilegios, "0");
  paso("anon, authenticated y service_role no pueden ejecutar las funciones");

  // Emisión: con el programador en pausa no crea lotes; activo, termina sin pendientes.
  const pausaPrevia = sql("select pausado from public.programador_emision");
  sql("update public.programador_emision set pausado = true");
  const lotes = () => sql("select count(*) from public.lotes_emision");
  const antes = lotes();
  sql("call pruebas_alojadas.emitir()");
  assert.equal(lotes(), antes);
  paso("en pausa, la emisión no crea lotes");
  sql("update public.programador_emision set pausado = false");
  sql("call pruebas_alojadas.emitir()");
  const tras = JSON.parse(sql("select to_jsonb(public.servicio_ejecutar_programador())"));
  assert.equal(tras.pendientes ?? 0, 0);
  sql(`update public.programador_emision set pausado = ${pausaPrevia === "t"}`);
  paso("activa, la emisión termina sin pendientes y repetirla no deja trabajo");

  // WhatsApp por pg_net, con el mismo secreto que la app.
  const diag = await respuesta(sql("select pruebas_alojadas.llamar('diagnostico')"));
  assert.equal(diag.estado, 200, diag.error);
  assert.ok(diag.cuerpo?.variables, "el diagnóstico devuelve la presencia de variables");
  assert.ok(!JSON.stringify(diag.cuerpo).includes(secreto), "la respuesta no contiene el secreto");
  paso("diagnóstico por pg_net: 200 y sin secretos");

  const prog = await respuesta(sql("select pruebas_alojadas.llamar('programador')"));
  assert.equal(prog.estado, 200, prog.error);
  assert.ok(prog.cuerpo && "plan" in prog.cuerpo && "despacho" in prog.cuerpo);
  paso("programador de WhatsApp por pg_net: 200 con plan y despacho");

  assert.throws(() => sql("select pruebas_alojadas.llamar('webhook')"), /Ruta no permitida/);
  paso("solo admite las rutas del programador");

  sql("select vault.update_secret(id, 'otro-valor-de-al-menos-32-caracteres-xx') from vault.secrets where name = 'pruebas_wa_programador'");
  const mal = await respuesta(sql("select pruebas_alojadas.llamar('diagnostico')"));
  assert.equal(mal.estado, 401);
  paso("con otro secreto la app responde 401");

  sql("select vault.update_secret(id, 'https://ejemplo.com') from vault.secrets where name = 'pruebas_url_base'");
  assert.throws(() => sql("select pruebas_alojadas.llamar('diagnostico')"), /no es un despliegue de Vercel/);
  paso("rechaza una URL base que no es de Vercel");
} finally {
  archivo("supabase/entornos/pruebas/quitar_programadores.sql");
}
assert.equal(sql("select count(*) from cron.job where jobname like 'pruebas-%'"), "0");
assert.equal(sql("select count(*) from vault.secrets where name like 'pruebas_%'"), "0");
paso("el apagado quita tareas, esquema y secretos");
console.log(`${ok} comprobaciones superadas`);
