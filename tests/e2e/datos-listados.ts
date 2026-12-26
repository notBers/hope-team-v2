import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";

// T016: datos ficticios representativos para los listados administrativos.
// Identificadores fijos: la carga es idempotente y escritorio y móvil la comparten
// aunque se ejecuten a la vez. Solo contra el Supabase local.

export const categoriaId = "f1640000-0000-4000-8000-000000000001";
export const categoriaNombre = "Sub 13 femenino";
export const totalAlumnos = 220;
export const totalFamilias = 60;
export const pendientes = 60;
export const aprobados = 30;
const administracionId = "d0000000-0000-4000-8000-000000000001";

const id = (prefijo: string, n: number) => `${prefijo}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
export const alumnoId = (n: number) => id("f1600000", n);
export const familiaId = (n: number) => id("f1610000", n);
const documentoId = (n: number) => id("f1620000", n);
const versionId = (n: number) => id("f1630000", n);

const apellidos = [
  "Cárdenas",
  "Núñez",
  "Álvarez",
  "Peña",
  "Ibáñez",
  "Muñoz",
  "Gómez",
  "Hernández",
  "Jiménez",
  "Zúñiga",
  "Cardenas",
  "Ortiz",
  "Quiñónez",
  "Andrango",
  "Pérez",
  "Sánchez",
  "Vásquez",
  "Chávez",
  "Guamán",
  "Yépez",
];
const nombres = ["María José", "Sofía", "Martín", "Matías", "Valentina", "Joaquín", "Inés", "Ángel", "Camila", "Nicolás", "Emilia"];
const largo = { nombres: "María de los Ángeles Valentina Alejandra", apellidos: "Cárdenas de la Torre Villavicencio Echeverría" };

// Las 20 últimas repiten exactamente el nombre de las 20 primeras: el desempate por id las separa.
export function alumnoSintetico(n: number) {
  if (n % 37 === 5) return largo;
  const base = n >= 200 ? n - 200 : n;
  if (base % 37 === 5) return largo;
  return { nombres: nombres[base % nombres.length], apellidos: `${apellidos[base % apellidos.length]} ${apellidos[(base * 7 + 3) % apellidos.length]}` };
}

export function familiaSintetica(n: number) {
  if (n === 7) return "Familia Cárdenas de la Torre Villavicencio Echeverría y Hermanos";
  return `Familia ${apellidos[n % apellidos.length]} ${apellidos[(n * 3 + 1) % apellidos.length]}`;
}

// Normalización para comparar en la prueba, como la base.
export const sinTildes = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function servicio() {
  process.loadEnvFile(".env.local");
  const url = process.env.SUPABASE_URL!;
  expect(new URL(url).hostname).toBe("127.0.0.1");
  return createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function insertar(tabla: string, filas: object[], conflicto: string) {
  const { error } = await servicio().from(tabla).upsert(filas, { onConflict: conflicto, ignoreDuplicates: true });
  expect(error, tabla).toBeNull();
}

export async function cargarDatosListados() {
  const cliente = servicio();
  await insertar("categorias", [{ id: categoriaId, nombre: categoriaNombre, orden: 41 }], "id");
  await insertar(
    "familias",
    Array.from({ length: totalFamilias }, (_, n) => ({ id: familiaId(n), nombre: familiaSintetica(n), creado_en: "2026-01-01T00:00:00Z" })),
    "id",
  );
  await insertar(
    "alumnos",
    Array.from({ length: totalAlumnos }, (_, n) => ({ id: alumnoId(n), ...alumnoSintetico(n), categoria_id: categoriaId })),
    "id",
  );
  await insertar(
    "familia_alumnos",
    Array.from({ length: 120 }, (_, n) => ({ familia_id: familiaId(n % totalFamilias), alumno_id: alumnoId(n), vigente_desde: "2026-01-01T00:00:00Z" })),
    "familia_id,alumno_id",
  );
  const tipos = (await cliente.from("tipos_documento").select("id").is("archivado_en", null).order("orden")).data!.map((t) => t.id as string);
  const documentos = pendientes + aprobados;
  await insertar(
    "documentos",
    Array.from({ length: documentos }, (_, n) => ({ id: documentoId(n), alumno_id: alumnoId(n), tipo_id: tipos[n % tipos.length] })),
    "id",
  );
  // Envíos por parejas en el mismo minuto: el orden por antigüedad desempata por id.
  await insertar(
    "documento_versiones",
    Array.from({ length: documentos }, (_, n) => {
      const minuto = Math.floor(n / 2);
      const subido = new Date(Date.UTC(2026, 0, 5, 10, minuto)).toISOString();
      const aprobado = n >= pendientes;
      return {
        id: versionId(n),
        documento_id: documentoId(n),
        numero: 1,
        ruta: `t016/${versionId(n)}.pdf`,
        nombre_original: `documento-${n + 1}.pdf`,
        tipo_mime: "application/pdf",
        tamano_bytes: 120000,
        subido_por: administracionId,
        subido_en: subido,
        estado: aprobado ? "aprobada" : "pendiente",
        revisado_por: aprobado ? administracionId : null,
        revisado_en: aprobado ? new Date(Date.UTC(2026, 0, 10, 9, minuto)).toISOString() : null,
      };
    }),
    "id",
  );
}

// Busca en el formulario del listado y espera la nueva URL.
export async function buscarEnListado(page: Page, texto: string) {
  const busqueda = page.getByRole("search");
  await busqueda.getByRole("searchbox").fill(texto);
  await busqueda.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === texto.trim());
  await expect(page.locator(".loading-note")).toHaveCount(0);
  await expect(page.getByRole("search").getByRole("searchbox")).toHaveValue(texto.trim());
}
