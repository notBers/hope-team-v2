// Prueba las migraciones de T003 y siguientes sobre datos válidos de T002 en una base temporal
// del Supabase local: aplica la migración de T002, carga casos límite, aplica
// las migraciones siguientes y comprueba el resultado. Después repite la prueba
// con las propuestas de cobro (T027) sobre cobros y pagos ya registrados. Borra
// cada base al final.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

const config = readFileSync("supabase/config.jsonc", "utf8");
const proyecto = config.match(/"project_id":\s*"([^"]+)"/)?.[1];
if (!proyecto) throw new Error("No se encontró project_id en supabase/config.jsonc.");
const contenedor = `supabase_db_${proyecto}`;
const base = "prueba_migracion_t003";

function psql(sql, db = "postgres") {
  return execFileSync("docker", ["exec", "-i", contenedor, "psql", "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-qtA"], {
    input: sql,
    encoding: "utf8",
  });
}

const migraciones = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const [t002, ...siguientes] = migraciones;
if (t002 !== "20261209000000_familias_alumnos.sql") throw new Error(`Se esperaba la migración de T002 primero y se encontró ${t002}.`);

// Lo mínimo de Supabase Auth, Storage y extensiones que usan las migraciones.
function crearBase(db) {
  psql(`drop database if exists ${db}`);
  psql(`create database ${db}`);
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
  `, db);
}

try {
  crearBase(base);
  psql(readFileSync(`supabase/migrations/${t002}`, "utf8"), base);

  // Datos válidos para el esquema de T002, incluidos casos límite de categoría.
  const largo = `Categoría heredada ${"x".repeat(90)}`;
  psql(`
    insert into auth.users values ('11111111-1111-4111-8111-111111111111');
    insert into public.familias (id, nombre) values ('22222222-2222-4222-8222-222222222222', 'Familia Heredada');
    insert into public.familia_miembros (familia_id, user_id) values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111');
    insert into public.alumnos (id, nombres, apellidos, categoria) values
      ('33333333-3333-4333-8333-000000000001', 'Uno', 'Conocida', 'Sub 12 masculino'),
      ('33333333-3333-4333-8333-000000000002', 'Dos', 'Mayúsculas', '  sub 12   MASCULINO '),
      ('33333333-3333-4333-8333-000000000003', 'Tres', 'Espacios', '   '),
      ('33333333-3333-4333-8333-000000000004', 'Cuatro', 'Larga', '${largo}'),
      ('33333333-3333-4333-8333-000000000005', 'Cinco', 'Propia', 'Selección Puembo');
    insert into public.familia_alumnos (familia_id, alumno_id)
      select '22222222-2222-4222-8222-222222222222', id from public.alumnos;
  `, base);

  for (const archivo of siguientes) psql(readFileSync(`supabase/migrations/${archivo}`, "utf8"), base);

  const filas = psql(`select a.nombres || '|' || c.nombre from public.alumnos a join public.categorias c on c.id = a.categoria_id order by a.id`, base)
    .trim()
    .split("\n");
  const esperado = [
    "Uno|Sub 12 masculino",
    "Dos|Sub 12 masculino",
    "Tres|Sin categoría",
    `Cuatro|${largo.slice(0, 80)}`,
    "Cinco|Selección Puembo",
  ];
  if (JSON.stringify(filas) !== JSON.stringify(esperado)) {
    throw new Error(`Categorías migradas inesperadas:\n${filas.join("\n")}\nSe esperaba:\n${esperado.join("\n")}`);
  }

  // La versión desplegada 75729f1 consulta alumnos.categoria con la sesión de la familia.
  const heredada = psql(`
    begin;
    set local role authenticated;
    set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
    select count(*) || '|' || count(categoria) from public.alumnos;
    rollback;
  `, base).trim();
  if (heredada !== "5|5") throw new Error(`La consulta de 75729f1 devolvió ${heredada}; se esperaba 5|5.`);

  console.log(`Migración probada sobre datos de T002: ${filas.length} alumnos con categoría y consulta de 75729f1 operativa.`);
} finally {
  psql(`drop database if exists ${base}`);
}

// ─── T027 sobre cobros anteriores ──────────────────────────────────────────

const base27 = "prueba_migracion_t027";
const t027 = siguientes.indexOf("20270102000000_propuestas_cobro.sql");
if (t027 < 0) throw new Error("No se encontró la migración de T027.");

const admin = "11111111-1111-4111-8111-000000000001";
const usuario = "11111111-1111-4111-8111-000000000002";
const id = (sufijo) => `27272727-0000-4000-8000-0000000000${sufijo}`;
const clave = (n) => `27272727-1111-4000-8000-${String(n).padStart(12, "0")}`;
const sesion = (quien) => `set role authenticated; set request.jwt.claims = '{"sub":"${quien}","role":"authenticated"}';`;
const comoAdmin = (sql) => psql(sesion(admin) + sql, base27).trim();
const comoFamilia = (sql) => psql(sesion(usuario) + sql, base27).trim();
const igual = (real, esperado, que) => {
  if (real !== esperado) throw new Error(`${que}: se obtuvo\n${real}\ny se esperaba\n${esperado}`);
};
const falla = (accion, texto, que) => {
  try {
    accion();
  } catch (error) {
    if (String(error.stderr ?? error.message).includes(texto)) return;
    throw error;
  }
  throw new Error(`${que}: debía rechazarse con «${texto}».`);
};

try {
  crearBase(base27);
  for (const archivo of [t002, ...siguientes.slice(0, t027)]) psql(readFileSync(`supabase/migrations/${archivo}`, "utf8"), base27);

  // Dos familias que comparten a Caro. Todo lo demás lo registran las funciones
  // de la versión anterior.
  psql(`
    insert into auth.users (id, email) values ('${admin}', 'administracion@ejemplo.test'), ('${usuario}', 'familia@ejemplo.test');
    insert into public.administradores (user_id) values ('${admin}');
    insert into public.familias (id, nombre) values ('${id("f1")}', 'Familia Previa'), ('${id("f2")}', 'Familia Compartida');
    insert into public.familia_miembros (familia_id, user_id) values ('${id("f1")}', '${usuario}');
    insert into public.alumnos (id, nombres, apellidos, categoria_id)
      select v.id::uuid, v.n, 'Previa', (select id from public.categorias order by nombre limit 1)
      from (values ('${id("a1")}', 'Ana'), ('${id("a2")}', 'Luis'), ('${id("a3")}', 'Caro')) v (id, n);
    insert into public.familia_alumnos (familia_id, alumno_id, vigente_desde) values
      ('${id("f1")}', '${id("a1")}', '2026-01-01'), ('${id("f1")}', '${id("a2")}', '2026-01-01'),
      ('${id("f1")}', '${id("a3")}', '2026-01-01'), ('${id("f2")}', '${id("a3")}', '2026-01-01');
    insert into public.matriculas (id, alumno_id, sede_id) select ('${id("e")}' || n)::uuid, ('${id("a")}' || n)::uuid,
      (select id from public.sedes order by nombre limit 1) from generate_series(1, 3) n;
    insert into public.planes (id, nombre, tipo, periodicidad) values ('${id("b1")}', 'Mensualidad previa', 'mensualidad', 'mensual');
    insert into public.tarifas (plan_id, importe_centavos, vigente_desde) values ('${id("b1")}', 6000, '2026-01-01');
    insert into public.matricula_planes (id, matricula_id, plan_id, vigente_desde)
      select ('${id("c")}' || n)::uuid, ('${id("e")}' || n)::uuid, '${id("b1")}', '2026-01-01' from generate_series(1, 3) n;
    insert into storage.objects (bucket_id, name, metadata)
      select 'comprobantes-pagos', '${id("f1")}/' || ('${id("d")}' || n)::uuid || '.pdf', '{"mimetype":"application/pdf","size":2048}' from generate_series(1, 5) n;
  `, base27);
  const emitir = (n, mes, k) => comoAdmin(`select public.admin_emitir_cargo('${id(`c${n}`)}', '2026-0${mes}-01', ('2026-0${mes}-01'::date + interval '1 month - 1 day')::date, '2026-0${mes}-05', null, null, '${clave(k)}')`);
  const registrar = (centavos, dia, ref, k) => comoAdmin(`select public.admin_registrar_pago('${id("f1")}', ${centavos}, '2026-02-${dia}', 'transferencia', '${ref}', '${clave(k)}')`);
  const aplicar = (pago, cargo, centavos, k) => comoAdmin(`select public.admin_aplicar_pago('${pago}', '${cargo}', ${centavos}, '${clave(k)}')`);
  const comprobante = (n, centavos, k) => psql(`select pago_id from public.familia_registrar_comprobante('${usuario}', '${id("f1")}', '${id("f1")}/${id(`d${n}`)}.pdf',
    'previo${n}.pdf', ${centavos}, '2026-02-1${n}', 'PREVIO-${n}', '${clave(k)}', '${String(n).repeat(64)}')`, base27).trim();

  const banco = comoAdmin(`select public.admin_crear_cuenta_financiera('Banco previo', 'banco')`);
  const [ana, luis, caro] = [emitir(1, 1, 1), emitir(2, 1, 2), emitir(3, 1, 3)];
  const varios = registrar(13000, "01", "VARIOS", 10); // dos destinos, el compartido y crédito parcialmente consumido
  aplicar(varios, ana, 6000, 11);
  aplicar(varios, caro, 3000, 12);
  comoAdmin(`select public.admin_registrar_pago_en_cuenta('${varios}', '${banco}', '2026-02-01', '${clave(13)}')`);
  const anaFebrero = emitir(1, 2, 14); // consume los 40 restantes
  const anulado = registrar(2000, "03", "ANULADO", 20);
  comoAdmin(`select public.admin_registrar_pago_en_cuenta('${anulado}', '${banco}', '2026-02-03', '${clave(21)}')`);
  aplicar(anulado, luis, 2000, 22);
  comoAdmin(`select public.admin_anular_pago('${anulado}', 'No llegó', '${clave(23)}')`);
  registrar(500, "04", "SIN-BANCO", 24); // validado, con saldo y sin asiento
  const [enRevision, observado, validado, segundo] = [comprobante(1, 4000, 30), comprobante(2, 1000, 31), comprobante(3, 700, 32), comprobante(4, 800, 33)];
  comoAdmin(`select public.admin_observar_pago('${observado}', 'Imagen cortada')`);
  comoAdmin(`select public.admin_validar_pago('${validado}', 700)`);
  const variante = comoAdmin(`select public.admin_guardar_variante(null, public.admin_guardar_producto(null, 'Gorra previa', null), 'Única', 5000, 10)`);
  comoFamilia(`select public.familia_confirmar_pedido('${id("f1")}', '[{"variante":"${variante}","cantidad":1}]', 5000, '${clave(40)}')`);

  // Fotografía de todas las tablas con las columnas que ya existían, y de lo
  // que se lee en caja, reportes y la cuenta de la familia.
  const columnas = JSON.parse(psql(`select json_object_agg(t, c) from (select c.table_name t, json_agg(quote_ident(c.column_name) order by c.ordinal_position) c
    from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
    where c.table_schema = 'public' and x.table_type = 'BASE TABLE' group by 1) z`, base27));
  const hoy = psql(`select (now() at time zone 'America/Mexico_City')::date`, base27).trim();
  const foto = () => ({
    ...Object.fromEntries(Object.entries(columnas).map(([tabla, lista]) => [tabla,
      psql(`select count(*) || ' ' || coalesce(md5(string_agg(f, '|' order by f)), '') from (select row(${lista.join(", ")})::text f from public.${tabla}) x`, base27).trim()])),
    archivos: psql(`select string_agg(name, ',' order by name) from storage.objects`, base27).trim(),
    netos: psql(`select string_agg(id || ':' || privado.aplicado_a_cargo(id), ',' order by id) from public.cargos`, base27).trim(),
    saldo: psql(`select privado.saldo_libre('${id("f1")}')`, base27).trim(),
    ...Object.fromEntries(["2026-02-02", "2026-02-28", hoy].map((corte) => [`reporte ${corte}`,
      comoAdmin(`select public.admin_reporte_financiero('${corte}') - 'generado_en'`)])),
    familia: comoFamilia(`select (select count(*) from public.pagos) || '|' || (select count(*) from public.cargos) || '|' || (select count(*) from public.aplicaciones_pago)`),
  });
  const antes = foto();
  if (antes.pagos.startsWith("0 ") || antes.familia !== "7|5|7") throw new Error(`Los datos previos no son los esperados: ${antes.familia}`);

  // Hasta la PR D conviven la versión anterior y la nueva; la retirada de las
  // rutas antiguas (cierre único) se aplica después, como en un cambio real.
  const cierreUnico = siguientes.indexOf("20270105000000_cierre_unico.sql");
  if (cierreUnico < t027) throw new Error("No se encontró la migración del cierre único.");
  for (const archivo of siguientes.slice(t027, cierreUnico)) psql(readFileSync(`supabase/migrations/${archivo}`, "utf8"), base27);

  const despues = foto();
  for (const parte of Object.keys(antes)) igual(despues[parte], antes[parte], `La migración cambió ${parte}`);

  // La versión anterior de la aplicación sigue operando con pagos sin propuesta.
  igual(psql(`select nuevo from public.familia_registrar_comprobante('${usuario}', '${id("f1")}', '${id("f1")}/${id("d1")}.pdf', 'previo1.pdf', 4000, '2026-02-11', 'PREVIO-1', '${clave(30)}', '${"1".repeat(64)}')`, base27).trim(), "f", "Reintento de un envío anterior");
  comoAdmin(`select public.admin_validar_pago('${segundo}', 800)`);
  aplicar(segundo, luis, 300, 50);
  igual(aplicar(varios, ana, 6000, 11), psql(`select id from public.aplicaciones_pago where clave_operacion = '${clave(11)}'`, base27).trim(), "Reintento de una aplicación anterior");

  // Y la nueva cierra un comprobante que nació sin propuesta.
  igual(comoAdmin(`select (public.admin_vista_cobro(null, '${enRevision}') -> 'propuesta')::text`), "null", "Propuesta de un comprobante anterior");
  const cierre = `select public.admin_cerrar_comprobante('${enRevision}', 4000, 1000, '[{"cargo_id":"${luis}","importe_centavos":3000,"pendiente_centavos":5700}]', '${banco}', '2026-02-12', null, null, null, null, '${clave(51)}')`;
  igual(JSON.parse(comoAdmin(cierre)).repetido, false, "Cierre de un comprobante anterior");
  igual(JSON.parse(comoAdmin(cierre)).repetido, true, "Repetición del cierre");
  falla(() => comoAdmin(`select public.admin_validar_pago('${enRevision}', 3900)`), "ya fue validado por otro importe", "Validar otro importe después del cierre");

  // Retirada de las rutas antiguas (T027 D): sin cambiar datos, la versión
  // anterior ya no valida ni registra; la nueva sigue cobrando.
  const previo = foto();
  for (const archivo of siguientes.slice(cierreUnico)) psql(readFileSync(`supabase/migrations/${archivo}`, "utf8"), base27);
  const retirado = foto();
  for (const parte of Object.keys(previo)) igual(retirado[parte], previo[parte], `La retirada de rutas cambió ${parte}`);
  falla(() => comoAdmin(`select public.admin_validar_pago('${observado}', 1000)`), "permission denied", "Validar con la versión anterior");
  falla(() => registrar(900, "05", "ANTIGUO", 53), "permission denied", "Registrar con la versión anterior");
  const oficina = JSON.parse(comoAdmin(`select public.admin_cobrar('${id("f1")}', 'transferencia', '2026-02-05', null, 900, 900, '[]', '${banco}', '2026-02-05', null, null, null, null, '${clave(54)}')`));
  igual(typeof oficina.recibo_numero, "number", "Cobro de oficina tras la retirada");
  const aplicacion = psql(`select id from public.aplicaciones_pago where clave_operacion = '${clave(12)}'`, base27).trim();
  comoAdmin(`select public.admin_reasignar_pago('${varios}', array['${aplicacion}']::uuid[], '[{"cargo_id":"${anaFebrero}","importe_centavos":2000,"pendiente_centavos":2000}]', 'Va a Ana', null, '${clave(52)}')`);
  igual(psql(`select count(*) from public.pagos where estado = 'validado' and privado.aplicado_de_pago(id) not between 0 and importe_centavos`, base27).trim(), "0", "Pagos fuera de sus límites");
  igual(comoAdmin(`select public.admin_reporte_financiero('${hoy}') -> 'totales' ->> 'pagos_descuadrados'`), "0", "Pagos descuadrados");

  console.log(`Migración de T027 probada sobre ${antes.pagos.split(" ")[0]} pagos y ${antes.cargos.split(" ")[0]} cargos anteriores: ${Object.keys(antes).length} comparaciones iguales y ambas versiones operativas hasta retirar las rutas antiguas.`);
} finally {
  psql(`drop database if exists ${base27}`);
}
