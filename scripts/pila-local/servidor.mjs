// API local compatible con Supabase sobre PostgreSQL 17 real, sin Docker.
// REST y sesiones: @supabase/lite. Aquí se añaden la API administrativa de Auth y Storage
// (solo con la clave del servidor: la aplicación nunca usa Storage con la sesión del usuario).
// Uso exclusivo de desarrollo y CI; producción usa Supabase alojado.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const base = process.env.PILA_DIR;
const require = createRequire(`${base}/package.json`);
const imp = (m) => import(pathToFileURL(require.resolve(m)).href);
const { App } = await import(`${base}/node_modules/@supabase/lite/dist/index.js`);
const { createPostgresConnection } = await import(`${base}/node_modules/@supabase/lite/dist/db/postgres/PostgresConnection.js`);
const { serve } = await imp("@hono/node-server");
const postgres = (await imp("postgres")).default;

const url = process.env.DB_URL;
const { CLAVE_PUBLICA, CLAVE_SECRETA, JWT_SECRETO, PUERTO = "54321" } = process.env;
const almacen = process.env.PILA_ALMACEN ?? `${base}/almacen`;
await mkdir(almacen, { recursive: true });

const connection = createPostgresConnection({ url });
const app = new App({
  connection,
  api: { max_rows: 1000, schemas: ["public"] },
  auth: { enabled: true, jwt_secret: JWT_SECRETO, publishable_key: CLAVE_PUBLICA, secret_key: CLAVE_SECRETA, enable_signup: false, jwt_expiry: 3600 },
});
await app.ensureSystemSchema();

const sql = postgres(url, { max: 3, onnotice() {} });
// Definiciones de Supabase alojado (leen también request.jwt.claims).
await sql.unsafe(`
  grant usage on schema auth to anon, authenticated, service_role;
  alter table auth.users add column if not exists instance_id uuid, add column if not exists is_super_admin boolean;
  create or replace function auth.uid() returns uuid language sql stable as $f$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $f$;
  create or replace function auth.role() returns text language sql stable as $f$
    select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')) $f$;
  create or replace function auth.email() returns text language sql stable as $f$
    select coalesce(nullif(current_setting('request.jwt.claim.email', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email')) $f$;`);
const usuario = (u) => ({
  id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: u.email_confirmed_at,
  app_metadata: u.raw_app_meta_data ?? {}, user_metadata: u.raw_user_meta_data ?? {}, identities: [],
  created_at: u.created_at, updated_at: u.updated_at, last_sign_in_at: u.last_sign_in_at, banned_until: u.banned_until,
});
const json = (o, status = 200) => Response.json(o, { status });

async function administracion(req, ruta) {
  if (req.headers.get("apikey") !== CLAVE_SECRETA) return json({ code: 403, error_code: "not_admin", msg: "User not allowed" }, 403);
  const id = ruta.split("/")[1];
  if (req.method === "GET" && !id) {
    const q = new URL(req.url).searchParams;
    const pagina = Number(q.get("page") || 1), por = Number(q.get("per_page") || 50);
    const [{ n }] = await sql`select count(*)::int n from auth.users`;
    const filas = await sql`select * from auth.users order by created_at desc, id limit ${por} offset ${(pagina - 1) * por}`;
    return new Response(JSON.stringify({ users: filas.map(usuario), aud: "authenticated" }), { headers: { "content-type": "application/json", "x-total-count": String(n) } });
  }
  if (req.method === "POST" && !id) {
    const c = await req.json();
    const correo = String(c.email ?? "").trim().toLowerCase();
    if (!correo) return json({ code: 400, error_code: "validation_failed", msg: "email required" }, 400);
    if (c.password != null && c.password.length < 6) return json({ code: 422, error_code: "weak_password", msg: "Password should be at least 6 characters.", weak_password: { reasons: ["length"] } }, 422);
    try {
      const u = await sql.begin(async (t) => {
        const [u] = await t`insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
          values ('00000000-0000-0000-0000-000000000000', ${c.id ?? crypto.randomUUID()}, 'authenticated', 'authenticated', ${correo},
          ${c.password ? sql`extensions.crypt(${c.password}, extensions.gen_salt('bf', 6))` : null}, ${c.email_confirm ? sql`now()` : null},
          ${sql.json({ provider: "email", providers: ["email"], ...(c.app_metadata ?? {}) })}, ${sql.json(c.user_metadata ?? {})}, now(), now(), '', '', '', '') returning *`;
        await t`insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
          values (gen_random_uuid(), ${u.id}, ${u.id}, ${sql.json({ sub: u.id, email: correo, email_verified: true })}, 'email', now(), now())`;
        return u;
      });
      return json(usuario(u));
    } catch (e) {
      if (e.code === "23505") return json({ code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" }, 422);
      throw e;
    }
  }
  if (!id) return json({ msg: "not found" }, 404);
  if (req.method === "DELETE") { await sql`delete from auth.users where id = ${id}`; return json({}); }
  if (req.method === "PUT") {
    const c = await req.json();
    if (c.password) await sql`update auth.users set encrypted_password = extensions.crypt(${c.password}, extensions.gen_salt('bf', 6)), updated_at = now() where id = ${id}`;
    if (c.ban_duration) await sql`update auth.users set banned_until = ${c.ban_duration === "none" ? null : sql`now() + interval '100 years'`} where id = ${id}`;
    if (c.email) await sql`update auth.users set email = ${c.email.toLowerCase()} where id = ${id}`;
  }
  const [u] = await sql`select * from auth.users where id = ${id}`;
  return u ? json(usuario(u)) : json({ code: 404, error_code: "user_not_found", msg: "User not found" }, 404);
}

const enDisco = (cubo, nombre) => join(almacen, createHash("sha256").update(`${cubo}/${nombre}`).digest("hex"));
const fallo = (status, error, message) => json({ statusCode: String(status), error, message }, status === 404 ? 400 : status);
async function objetos(req, ruta) {
  if (req.headers.get("apikey") !== CLAVE_SECRETA) return fallo(403, "Unauthorized", "new row violates row-level security policy");
  const [cubo, ...resto] = ruta.replace(/^(authenticated|public)\//, "").split("/").map(decodeURIComponent);
  const nombre = resto.join("/");
  const [b] = await sql`select * from storage.buckets where id = ${cubo}`;
  if (!b) return fallo(404, "Bucket not found", "Bucket not found");
  if (req.method === "POST" || req.method === "PUT") {
    let cuerpo, tipo = req.headers.get("content-type") ?? "application/octet-stream";
    if (tipo.startsWith("multipart/")) {
      const f = [...(await req.formData()).values()].find((v) => typeof v !== "string");
      cuerpo = Buffer.from(await f.arrayBuffer()); tipo = f.type;
    } else cuerpo = Buffer.from(await req.arrayBuffer());
    tipo = tipo.split(";")[0];
    if (b.file_size_limit && cuerpo.length > Number(b.file_size_limit)) return fallo(413, "Payload too large", "The object exceeded the maximum allowed size");
    if (b.allowed_mime_types && !b.allowed_mime_types.includes(tipo)) return fallo(415, "invalid_mime_type", `mime type ${tipo} is not supported`);
    const meta = sql.json({ size: cuerpo.length, mimetype: tipo, cacheControl: "no-cache" });
    try {
      if (req.headers.get("x-upsert") === "true" || req.method === "PUT")
        await sql`insert into storage.objects (bucket_id, name, metadata) values (${cubo}, ${nombre}, ${meta}) on conflict (bucket_id, name) do update set metadata = excluded.metadata, updated_at = now()`;
      else await sql`insert into storage.objects (bucket_id, name, metadata) values (${cubo}, ${nombre}, ${meta})`;
    } catch (e) { if (e.code === "23505") return fallo(409, "Duplicate", "The resource already exists"); throw e; }
    await writeFile(enDisco(cubo, nombre), cuerpo);
    return json({ Key: `${cubo}/${nombre}`, Id: crypto.randomUUID() });
  }
  if (req.method === "DELETE") {
    const nombres = nombre ? [nombre] : (await req.json()).prefixes;
    const filas = await sql`delete from storage.objects where bucket_id = ${cubo} and name in ${sql(nombres)} returning *`;
    for (const f of filas) await rm(enDisco(cubo, f.name), { force: true });
    return json(filas);
  }
  const [o] = await sql`select * from storage.objects where bucket_id = ${cubo} and name = ${nombre}`;
  const datos = o && (await readFile(enDisco(cubo, nombre)).catch(() => null));
  if (!datos) return fallo(404, "not_found", "Object not found");
  return new Response(datos, { headers: { "content-type": o.metadata.mimetype, "content-length": String(datos.length) } });
}

serve({
  port: Number(PUERTO), hostname: "127.0.0.1",
  async fetch(req, env) {
    const ruta = new URL(req.url).pathname;
    try {
      if (ruta === "/salud") return json({ ok: true });
      if (ruta.startsWith("/auth/v1/admin/users")) return await administracion(req, ruta.slice("/auth/v1/admin/".length));
      if (ruta.startsWith("/storage/v1/object/")) return await objetos(req, ruta.slice("/storage/v1/object/".length));
      return await app.fetch(req, { peerAddress: null });
    } catch (e) {
      console.error(req.method, ruta, e);
      return json({ msg: String(e?.message ?? e) }, 500);
    }
  },
});
console.log(`Pila local en http://127.0.0.1:${PUERTO}`);
