// Prueba en seco de la importación inicial de familias y alumnos (T012).
// Lee una lista en CSV, la valida contra el catálogo y los registros que ya
// existen, y dice qué se crearía y qué filas tienen errores o duplicados. No
// escribe nada. La carga de expedientes reales requiere una lista validada por
// el club y una autorización separada del propietario.
//
// Sin dependencias ni alias de rutas: el script scripts/importacion-prueba.mjs
// importa este archivo directamente con Node.

export const COLUMNAS = ["familia", "correo_representante", "nombres", "apellidos", "categoria", "grupo", "plan"] as const;
export type Columna = (typeof COLUMNAS)[number];
const OBLIGATORIAS: Columna[] = ["familia", "nombres", "apellidos", "categoria"];

export type Catalogo = {
  categorias: { id: string; nombre: string; archivado: boolean }[];
  grupos: { id: string; nombre: string; categoriaId: string; archivado: boolean }[];
  planes: { id: string; nombre: string; archivado: boolean }[];
};

export type Existentes = {
  familias: { id: string; nombre: string }[];
  alumnos: { id: string; nombres: string; apellidos: string }[];
  // Correos con cuenta o con una invitación vigente.
  correosConCuenta: string[];
  correosInvitados: string[];
};

export type EstadoFila = "lista" | "advertencia" | "duplicado" | "error";

export type ResultadoFila = {
  fila: number; // número de registro CSV, incluida la cabecera
  datos: Record<Columna, string>;
  estado: EstadoFila;
  errores: string[];
  duplicados: string[];
  advertencias: string[];
};

export type Resumen = {
  filasLeidas: number;
  listas: number;
  conAdvertencias: number;
  duplicadas: number;
  conErrores: number;
  seCrearian: { familias: number; alumnos: number; invitaciones: number; asignacionesGrupo: number; planes: number };
};

export type Analisis = { resumen: Resumen; filas: ResultadoFila[]; erroresArchivo: string[] };

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Comparación tolerante: sin tildes, mayúsculas ni espacios repetidos.
export function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function limpiar(texto: string) {
  return texto.replace(/\s+/g, " ").trim();
}

// CSV con separador «;» (Excel en español) o «,», comillas dobles y BOM.
export function leerCsv(texto: string): string[][] {
  const contenido = texto.replace(/^﻿/, "");
  const primera = contenido.split(/\r?\n/, 1)[0] ?? "";
  const separador = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ";" : ",";
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let comillas = false;
  let cerrado = false;
  for (let i = 0; i < contenido.length; i++) {
    const c = contenido[i];
    if (comillas) {
      if (c === '"' && contenido[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') {
        comillas = false;
        cerrado = true;
      } else {
        campo += c;
      }
    } else if (c === '"') {
      if (campo !== "" || cerrado) throw new Error(`Comillas inesperadas en el registro ${filas.length + 1}.`);
      comillas = true;
    } else if (c === separador) {
      fila.push(campo);
      campo = "";
      cerrado = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && contenido[i + 1] === "\n") i++;
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = "";
      cerrado = false;
    } else {
      if (cerrado) throw new Error(`Texto después de las comillas de cierre en el registro ${filas.length + 1}.`);
      campo += c;
    }
  }
  if (comillas) throw new Error(`Comillas sin cerrar en el registro ${filas.length + 1}.`);
  if (campo !== "" || fila.length > 0 || cerrado) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas;
}

export function analizar(texto: string, catalogo: Catalogo, existentes: Existentes): Analisis {
  let tabla: string[][];
  try {
    tabla = leerCsv(texto);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { resumen: resumir([]), filas: [], erroresArchivo: [error.message] };
  }
  const erroresArchivo: string[] = [];
  const cabecera = (tabla[0] ?? []).map(normalizar);
  const posicion = new Map<Columna, number>();
  for (const columna of COLUMNAS) {
    const i = cabecera.indexOf(columna);
    if (i >= 0) {
      if (cabecera.lastIndexOf(columna) !== i) erroresArchivo.push(`La columna «${columna}» está repetida.`);
      posicion.set(columna, i);
    }
    else if (OBLIGATORIAS.includes(columna)) erroresArchivo.push(`Falta la columna «${columna}».`);
  }
  const desconocidas = cabecera.filter((c) => c !== "" && !(COLUMNAS as readonly string[]).includes(c));
  if (desconocidas.length) erroresArchivo.push(`Columnas no reconocidas: ${desconocidas.join(", ")}.`);
  if (erroresArchivo.length) return { resumen: resumir([]), filas: [], erroresArchivo };

  const porNombre = <T extends { nombre: string }>(lista: T[]) => new Map(lista.map((x) => [normalizar(x.nombre), x]));
  const categorias = porNombre(catalogo.categorias);
  const grupos = porNombre(catalogo.grupos);
  const planes = porNombre(catalogo.planes);
  const familiasBase = new Set(existentes.familias.map((f) => normalizar(f.nombre)));
  const alumnosBase = new Set(existentes.alumnos.map((a) => `${normalizar(a.nombres)}|${normalizar(a.apellidos)}`));
  const conCuenta = new Set(existentes.correosConCuenta.map(normalizar));
  const invitados = new Set(existentes.correosInvitados.map(normalizar));

  const filas: ResultadoFila[] = [];
  const alumnosArchivo = new Map<string, number>();
  const familiaDeCorreo = new Map<string, { familia: string; fila: number }>();

  tabla.slice(1).forEach((celdas, indice) => {
    const numero = indice + 2;
    if (celdas.every((c) => c.trim() === "")) return;
    const datos = Object.fromEntries(COLUMNAS.map((c) => [c, limpiar(celdas[posicion.get(c) ?? -1] ?? "")])) as Record<Columna, string>;
    datos.correo_representante = datos.correo_representante.toLowerCase();
    const r: ResultadoFila = { fila: numero, datos, estado: "lista", errores: [], duplicados: [], advertencias: [] };

    if (celdas.length !== cabecera.length) r.errores.push(`El registro ${numero} tiene ${celdas.length} campos. Se esperaban ${cabecera.length}.`);
    for (const columna of OBLIGATORIAS) if (!datos[columna]) r.errores.push(`Falta «${columna}».`);
    if (datos.familia.length > 120) r.errores.push("El nombre de la familia es demasiado largo.");

    const categoria = datos.categoria ? categorias.get(normalizar(datos.categoria)) : undefined;
    if (datos.categoria && !categoria) r.errores.push(`La categoría «${datos.categoria}» no existe.`);
    else if (categoria?.archivado) r.errores.push(`La categoría «${datos.categoria}» está archivada.`);

    if (datos.grupo) {
      const grupo = grupos.get(normalizar(datos.grupo));
      if (!grupo) r.errores.push(`El grupo «${datos.grupo}» no existe.`);
      else if (grupo.archivado) r.errores.push(`El grupo «${datos.grupo}» está archivado.`);
      else if (categoria && grupo.categoriaId !== categoria.id) r.errores.push(`El grupo «${datos.grupo}» no es de la categoría «${datos.categoria}».`);
    } else {
      r.advertencias.push("Sin grupo: el alumno queda matriculado sin grupo.");
    }

    if (datos.plan) {
      const plan = planes.get(normalizar(datos.plan));
      if (!plan) r.errores.push(`El plan «${datos.plan}» no existe.`);
      else if (plan.archivado) r.errores.push(`El plan «${datos.plan}» está archivado.`);
    } else {
      r.advertencias.push("Sin plan: no se le podrán emitir cargos hasta asignarlo.");
    }

    const correo = datos.correo_representante;
    if (!correo) {
      r.advertencias.push("Sin correo: la familia se crea sin invitación.");
    } else if (!CORREO.test(correo)) {
      r.errores.push(`El correo «${correo}» no es válido.`);
    } else {
      if (conCuenta.has(correo)) r.errores.push("El correo ya tiene una cuenta. La invitación todavía no admite correos con cuenta.");
      else if (invitados.has(correo)) r.duplicados.push("El correo ya tiene una invitación vigente.");
      const previa = familiaDeCorreo.get(correo);
      if (previa && normalizar(previa.familia) !== normalizar(datos.familia)) {
        r.errores.push(`El correo ya aparece en la fila ${previa.fila} para «${previa.familia}».`);
      }
    }

    if (datos.familia && familiasBase.has(normalizar(datos.familia))) {
      r.duplicados.push(`Ya existe una familia llamada «${datos.familia}». Revisar antes de crear otra.`);
    }
    const claveAlumno = `${normalizar(datos.nombres)}|${normalizar(datos.apellidos)}`;
    if (datos.nombres && datos.apellidos) {
      if (alumnosBase.has(claveAlumno)) r.duplicados.push(`Ya existe un alumno «${datos.nombres} ${datos.apellidos}».`);
      const repetida = alumnosArchivo.get(claveAlumno);
      if (repetida) r.duplicados.push(`Repite al alumno de la fila ${repetida}.`);
    }

    r.estado = r.errores.length ? "error" : r.duplicados.length ? "duplicado" : r.advertencias.length ? "advertencia" : "lista";
    if (r.estado === "lista" || r.estado === "advertencia") {
      alumnosArchivo.set(claveAlumno, numero);
      if (correo && !familiaDeCorreo.has(correo)) familiaDeCorreo.set(correo, { familia: datos.familia, fila: numero });
    }
    filas.push(r);
  });

  return { resumen: resumir(filas), filas, erroresArchivo };
}

function resumir(filas: ResultadoFila[]): Resumen {
  const creables = filas.filter((f) => f.estado === "lista" || f.estado === "advertencia");
  const familias = new Set(creables.map((f) => normalizar(f.datos.familia)));
  const invitaciones = new Set(creables.filter((f) => f.datos.correo_representante).map((f) => f.datos.correo_representante));
  return {
    filasLeidas: filas.length,
    listas: filas.filter((f) => f.estado === "lista").length,
    conAdvertencias: filas.filter((f) => f.estado === "advertencia").length,
    duplicadas: filas.filter((f) => f.estado === "duplicado").length,
    conErrores: filas.filter((f) => f.estado === "error").length,
    seCrearian: {
      familias: familias.size,
      alumnos: creables.length,
      invitaciones: invitaciones.size,
      asignacionesGrupo: creables.filter((f) => f.datos.grupo).length,
      planes: creables.filter((f) => f.datos.plan).length,
    },
  };
}

const ETIQUETA: Record<EstadoFila, string> = { lista: "Lista", advertencia: "Con aviso", duplicado: "Duplicado", error: "Error" };

// Informe legible para la terminal o para guardarlo como texto.
export function informe(analisis: Analisis) {
  const lineas: string[] = ["Prueba en seco de importación. No se escribió nada en la base.", ""];
  if (analisis.erroresArchivo.length) {
    lineas.push("El archivo no se puede analizar:", ...analisis.erroresArchivo.map((e) => `- ${e}`));
    return lineas.join("\n");
  }
  const { resumen: r } = analisis;
  lineas.push(
    `Filas leídas: ${r.filasLeidas}`,
    `Listas: ${r.listas} · con aviso: ${r.conAdvertencias} · duplicadas: ${r.duplicadas} · con errores: ${r.conErrores}`,
    "",
    "Se crearían, con las filas listas y con aviso:",
    `- ${r.seCrearian.familias} familias`,
    `- ${r.seCrearian.alumnos} alumnos con matrícula en Puembo`,
    `- ${r.seCrearian.asignacionesGrupo} asignaciones de grupo`,
    `- ${r.seCrearian.planes} asignaciones de plan`,
    `- ${r.seCrearian.invitaciones} invitaciones para preparar (no se envía ningún correo)`,
  );
  const revisar = analisis.filas.filter((f) => f.estado !== "lista");
  if (revisar.length) {
    lineas.push("", "Filas para revisar:");
    for (const f of revisar) {
      const quien = [f.datos.nombres, f.datos.apellidos].filter(Boolean).join(" ") || "(sin nombre)";
      lineas.push(`- Fila ${f.fila} · ${ETIQUETA[f.estado]} · ${quien} · ${f.datos.familia || "(sin familia)"}`);
      for (const m of [...f.errores, ...f.duplicados, ...f.advertencias]) lineas.push(`    ${m}`);
    }
  }
  return lineas.join("\n");
}
