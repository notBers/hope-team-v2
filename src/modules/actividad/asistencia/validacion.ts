import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";

// Lectura del formulario de asistencia en el servidor. La base repite las
// mismas reglas y además comprueba permisos, versiones y reintentos.

export const estados = ["presente", "tarde", "ausente", "justificada"] as const;
export type Estado = (typeof estados)[number];

export const etiquetasEstado: Record<Estado, string> = {
  presente: "Presente",
  tarde: "Tarde",
  ausente: "Ausente",
  justificada: "Ausencia justificada",
};

export const maximoNota = 200;
export const maximoMotivo = 200;
export const maximoPlan = 2000;

export type Marca = { alumno_id: string; estado: Estado; nota: string | null; version: number };
export type Guardado = { operacion: string; marcas: Marca[]; motivo: string | null; correcciones: number };

function esEstado(valor: unknown): valor is Estado {
  return typeof valor === "string" && (estados as readonly string[]).includes(valor);
}

function entero(valor: FormDataEntryValue | null) {
  const texto = String(valor ?? "");
  return /^\d{1,9}$/.test(texto) ? Number(texto) : null;
}

// Cada fila del formulario envía `alumno`, y por alumno `estado:<id>`,
// `nota:<id>`, `version:<id>` y lo que tenía guardado (`antes:<id>` y
// `nota_antes:<id>`). Solo se envían a la base las filas marcadas que cambiaron:
// las que siguen sin marca quedan pendientes y se completan después.
export function leerAsistencia(form: FormData): Resultado<Guardado> {
  const operacion = form.get("operacion");
  if (!esUuid(operacion)) return { error: "Recarga la página y vuelve a intentarlo." };
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo.length > maximoMotivo) return { error: `Usa como máximo ${maximoMotivo} caracteres en el motivo.` };

  const vistos = new Set<string>();
  const marcas: Marca[] = [];
  let correcciones = 0;
  for (const valor of form.getAll("alumno")) {
    if (!esUuid(valor) || vistos.has(valor)) return { error: "Recarga la página y vuelve a intentarlo." };
    vistos.add(valor);
    const estado = form.get(`estado:${valor}`);
    const version = entero(form.get(`version:${valor}`));
    if (version === null) return { error: "Recarga la página y vuelve a intentarlo." };
    if (estado === null || estado === "") continue;
    if (!esEstado(estado)) return { error: "Elige presente, tarde, ausente o ausencia justificada." };
    const nota = limpiarTexto(form.get(`nota:${valor}`));
    if (nota.length > maximoNota) return { error: `Usa como máximo ${maximoNota} caracteres en cada nota.` };
    const antes = String(form.get(`antes:${valor}`) ?? "");
    const notaAntes = limpiarTexto(form.get(`nota_antes:${valor}`));
    if (version > 0 && antes === estado && notaAntes === nota) continue;
    if (version > 0) correcciones += 1;
    marcas.push({ alumno_id: valor, estado, nota: nota || null, version });
  }

  if (marcas.length === 0) return { error: "No hay marcas nuevas ni cambios que guardar." };
  if (correcciones > 0 && motivo === "") return { error: "Escribe el motivo de la corrección." };
  return { datos: { operacion, marcas, motivo: motivo || null, correcciones } };
}

export function leerCronograma(form: FormData): Resultado<{ version: number; contenido: string }> {
  const version = entero(form.get("version"));
  if (version === null) return { error: "Recarga la página y vuelve a intentarlo." };
  const contenido = String(form.get("contenido") ?? "").trim();
  if (contenido === "") return { error: "Escribe el plan de la sesión." };
  if (contenido.length > maximoPlan) return { error: `Usa como máximo ${maximoPlan} caracteres en el plan.` };
  return { datos: { version, contenido } };
}
