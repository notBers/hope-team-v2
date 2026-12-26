// Prueba en seco de la importación inicial (T012). Lee un CSV de familias y
// alumnos, consulta el catálogo y los registros del Supabase local y muestra
// qué se crearía y qué filas tienen duplicados o errores. Solo hace lecturas:
// no crea familias, alumnos ni invitaciones.
//
// Uso: npm run importacion:prueba -- <archivo.csv> [--json]
//
// Solo se ejecuta contra el Supabase local (127.0.0.1). Revisar una lista real
// del club, o hacerlo contra el entorno alojado, requiere autorización aparte.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { analizar, informe } from "../src/modules/academia/importacion/prueba-seco.ts";

const args = process.argv.slice(2);
const archivo = args.find((a) => !a.startsWith("--"));
if (!archivo) {
  console.error("Uso: npm run importacion:prueba -- <archivo.csv> [--json]");
  process.exit(2);
}

process.loadEnvFile(".env.local");
const url = process.env.SUPABASE_URL;
const secreta = process.env.SUPABASE_SECRET_KEY;
if (!url || !secreta) {
  console.error("Falta .env.local. Ejecuta antes npm run db:start y npm run db:env.");
  process.exit(2);
}
if (new URL(url).hostname !== "127.0.0.1") {
  console.error(`La prueba en seco solo se ejecuta contra el Supabase local; .env.local apunta a ${new URL(url).hostname}.`);
  process.exit(2);
}

const base = createClient(url, secreta, { auth: { persistSession: false, autoRefreshToken: false } });

async function todas(tabla, columnas) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await base.from(tabla).select(columnas).order("id").range(desde, desde + 999);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    filas.push(...data);
    if (data.length < 1000) return filas;
  }
}

async function correosConCuenta() {
  const correos = [];
  for (let page = 1; ; page++) {
    const { data, error } = await base.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`usuarios: ${error.message}`);
    correos.push(...data.users.map((u) => u.email).filter(Boolean));
    if (data.users.length < 1000) return correos;
  }
}

const ahora = new Date().toISOString();
const [categorias, grupos, planes, familias, alumnos, invitaciones, cuentas] = await Promise.all([
  todas("categorias", "id, nombre, archivado_en"),
  todas("grupos", "id, nombre, categoria_id, archivado_en"),
  todas("planes", "id, nombre, archivado_en"),
  todas("familias", "id, nombre"),
  todas("alumnos", "id, nombres, apellidos"),
  todas("invitaciones", "email, caduca_en, usada_en, cancelada_en"),
  correosConCuenta(),
]);

const analisis = analizar(
  readFileSync(archivo, "utf8"),
  {
    categorias: categorias.map((c) => ({ id: c.id, nombre: c.nombre, archivado: c.archivado_en !== null })),
    grupos: grupos.map((g) => ({ id: g.id, nombre: g.nombre, categoriaId: g.categoria_id, archivado: g.archivado_en !== null })),
    planes: planes.map((p) => ({ id: p.id, nombre: p.nombre, archivado: p.archivado_en !== null })),
  },
  {
    familias,
    alumnos,
    correosConCuenta: cuentas,
    correosInvitados: invitaciones.filter((i) => !i.usada_en && !i.cancelada_en && i.caduca_en > ahora).map((i) => i.email),
  },
);

console.log(args.includes("--json") ? JSON.stringify(analisis, null, 2) : informe(analisis));
process.exit(analisis.erroresArchivo.length ? 1 : 0);
