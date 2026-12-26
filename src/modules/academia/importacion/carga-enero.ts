// Prueba en seco de la carga de enero (T014). Revisa juntas las seis plantillas
// de docs/arranque en el orden en que se cargan: personal, categorías y grupos,
// familias y alumnos, planes, saldos iniciales y cuentas. Detecta duplicados y
// referencias rotas entre archivos y suma conteos y centavos para que Dirección
// y Tesorería firmen que cuadran antes del primer cobro.
//
// No escribe nada. El saldo a favor anterior se informa aparte y nunca se
// propone como ingreso nuevo: su mecanismo de apertura depende de una decisión
// del club (ARRANQUE_ENERO, «Cómo se cargan los saldos iniciales»).
//
// Sin imports: scripts/carga-enero.mjs lo carga directamente con Node y le pasa
// las funciones de prueba-seco.ts (lectura de CSV y revisión de familias).

import type { Analisis, Catalogo, Existentes } from "./prueba-seco";

export type Herramientas = {
  leerCsv: (texto: string) => string[][];
  normalizar: (texto: string) => string;
  analizar: (texto: string, catalogo: Catalogo, existentes: Existentes) => Analisis;
};

export const ARCHIVOS = {
  personal: "1-personal.csv",
  grupos: "2-categorias-grupos.csv",
  familias: "3-familias-alumnos.csv",
  planes: "4-planes.csv",
  saldos: "5-saldos-iniciales.csv",
  cuentas: "6-cuentas.csv",
} as const;
export type ClaveArchivo = keyof typeof ARCHIVOS;

const COLUMNAS: Record<Exclude<ClaveArchivo, "familias">, string[]> = {
  personal: ["nombre", "correo", "rol", "desde", "nota"],
  grupos: ["categoria", "orden", "grupo", "responsable_habitual"],
  planes: ["plan", "tipo", "periodicidad", "importe_usd", "rige_desde", "dias_hasta_vencimiento", "nota"],
  saldos: ["familia", "alumno", "deuda_usd", "saldo_a_favor_usd", "corte", "soporte", "validado_por"],
  cuentas: ["cuenta", "tipo", "saldo_inicial_usd", "fecha", "soporte"],
};

export type Hallazgo = { archivo: string; fila: number | null; tipo: "error" | "duplicado" | "aviso"; mensaje: string };

export type Conciliacion = {
  personal: { administracion: number; responsables: number; sinAcceso: number };
  categorias: number;
  grupos: number;
  familias: number;
  alumnos: number;
  alumnosPorGrupo: Record<string, number>;
  alumnosSinGrupo: number;
  planes: number;
  asignacionesPlan: number;
  deudaInicial: { alumnos: number; centavos: number };
  saldoAFavorInicial: { alumnos: number; centavos: number; porFamilia: Record<string, number> };
  saldosSinFirma: number;
  cuentas: { total: number; centavos: number; porCuenta: Record<string, number> };
  corte: string | null;
};

export type ResultadoCarga = {
  hallazgos: Hallazgo[];
  conciliacion: Conciliacion;
  // Lista para cargar: sin errores ni duplicados en ningún archivo.
  lista: boolean;
  // Operaciones que haría la carga, en orden; el saldo a favor no tiene paso
  // hasta que el club elija el mecanismo.
  pasos: { paso: number; que: string; cantidad: number; centavos?: number }[];
};

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Importe en dólares con hasta dos decimales, a centavos enteros. Sin
// conversiones de coma flotante. Acepta «-» al inicio solo si se pide.
export function aCentavos(texto: string, { negativo = false } = {}): number | null {
  const t = texto.trim().replace(/^USD\s*/i, "").replace(/^\$\s*/, "");
  const m = /^(-)?(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(t);
  if (!m || (m[1] && !negativo)) return null;
  const centavos = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] ? -centavos : centavos;
}

export function esFecha(texto: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  if (!m) return false;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === texto.trim();
}

export function textoUsd(centavos: number): string {
  const signo = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  return `${signo}USD ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

type Tabla = { filas: { numero: number; datos: Record<string, string> }[] };

function leerTabla(h: Herramientas, nombre: string, texto: string | undefined, columnas: string[], hallazgos: Hallazgo[]): Tabla {
  if (texto === undefined) {
    hallazgos.push({ archivo: nombre, fila: null, tipo: "error", mensaje: "Falta el archivo." });
    return { filas: [] };
  }
  let tabla: string[][];
  try {
    tabla = h.leerCsv(texto);
  } catch (error) {
    hallazgos.push({ archivo: nombre, fila: null, tipo: "error", mensaje: error instanceof Error ? error.message : String(error) });
    return { filas: [] };
  }
  const cabecera = (tabla[0] ?? []).map(h.normalizar);
  const faltan = columnas.filter((c) => !cabecera.includes(c));
  if (faltan.length) {
    hallazgos.push({ archivo: nombre, fila: null, tipo: "error", mensaje: `Faltan columnas: ${faltan.join(", ")}.` });
    return { filas: [] };
  }
  const filas: Tabla["filas"] = [];
  tabla.slice(1).forEach((celdas, i) => {
    if (celdas.every((c) => c.trim() === "")) return;
    const numero = i + 2;
    if (celdas.length !== cabecera.length) {
      hallazgos.push({ archivo: nombre, fila: numero, tipo: "error", mensaje: `Tiene ${celdas.length} campos; se esperaban ${cabecera.length}.` });
    }
    filas.push({ numero, datos: Object.fromEntries(columnas.map((c) => [c, (celdas[cabecera.indexOf(c)] ?? "").replace(/\s+/g, " ").trim()])) });
  });
  return { filas };
}

export function validarCarga(archivos: Partial<Record<ClaveArchivo, string>>, h: Herramientas): ResultadoCarga {
  const hallazgos: Hallazgo[] = [];
  const n = h.normalizar;
  const anotar = (archivo: string, fila: number | null, tipo: Hallazgo["tipo"], mensaje: string) => hallazgos.push({ archivo, fila, tipo, mensaje });

  // 1. Personal.
  const personal = leerTabla(h, ARCHIVOS.personal, archivos.personal, COLUMNAS.personal, hallazgos);
  const personas = new Map<string, { rol: string; fila: number }>();
  const correosPersonal = new Map<string, number>();
  const conteoPersonal = { administracion: 0, responsables: 0, sinAcceso: 0 };
  for (const { numero, datos } of personal.filas) {
    const a = ARCHIVOS.personal;
    if (!datos.nombre) anotar(a, numero, "error", "Falta el nombre.");
    if (!["administracion", "responsable"].includes(datos.rol)) anotar(a, numero, "error", `El rol «${datos.rol}» no existe: usa administracion o responsable.`);
    if (datos.desde && !esFecha(datos.desde)) anotar(a, numero, "error", `La fecha «${datos.desde}» no es AAAA-MM-DD.`);
    const correo = datos.correo.toLowerCase();
    if (!correo) {
      if (datos.rol === "administracion") anotar(a, numero, "error", "La administración necesita un correo para entrar.");
      else conteoPersonal.sinAcceso++;
    } else if (!CORREO.test(correo)) {
      anotar(a, numero, "error", `El correo «${datos.correo}» no es válido.`);
    } else if (correosPersonal.has(correo)) {
      anotar(a, numero, "duplicado", `El correo ya aparece en la fila ${correosPersonal.get(correo)}.`);
    } else {
      correosPersonal.set(correo, numero);
    }
    const clave = n(datos.nombre);
    if (personas.has(clave)) anotar(a, numero, "duplicado", `La persona ya aparece en la fila ${personas.get(clave)!.fila}.`);
    else if (datos.nombre) personas.set(clave, { rol: datos.rol, fila: numero });
    if (datos.rol === "administracion") conteoPersonal.administracion++;
    if (datos.rol === "responsable") conteoPersonal.responsables++;
  }

  // 2. Categorías y grupos.
  const tablaGrupos = leerTabla(h, ARCHIVOS.grupos, archivos.grupos, COLUMNAS.grupos, hallazgos);
  const categorias = new Map<string, { nombre: string; orden: string }>();
  const grupos = new Map<string, { nombre: string; categoria: string; fila: number }>();
  for (const { numero, datos } of tablaGrupos.filas) {
    const a = ARCHIVOS.grupos;
    if (!datos.categoria) anotar(a, numero, "error", "Falta la categoría.");
    if (!/^\d{1,3}$/.test(datos.orden)) anotar(a, numero, "error", `El orden «${datos.orden}» debe ser un número entero.`);
    const cat = categorias.get(n(datos.categoria));
    if (cat && cat.orden !== datos.orden) anotar(a, numero, "error", `La categoría «${datos.categoria}» tiene otro orden en una fila anterior (${cat.orden}).`);
    if (!cat && datos.categoria) categorias.set(n(datos.categoria), { nombre: datos.categoria, orden: datos.orden });
    if (datos.grupo) {
      const previo = grupos.get(n(datos.grupo));
      if (previo) anotar(a, numero, "duplicado", `El grupo «${datos.grupo}» ya aparece en la fila ${previo.fila}.`);
      else grupos.set(n(datos.grupo), { nombre: datos.grupo, categoria: n(datos.categoria), fila: numero });
    }
    if (datos.responsable_habitual) {
      const p = personas.get(n(datos.responsable_habitual));
      if (!p) anotar(a, numero, "error", `«${datos.responsable_habitual}» no está en ${ARCHIVOS.personal}.`);
      else if (p.rol !== "responsable") anotar(a, numero, "aviso", `«${datos.responsable_habitual}» no tiene el rol responsable.`);
    }
  }
  const ordenes = new Map<string, string>();
  for (const c of categorias.values()) {
    if (ordenes.has(c.orden)) anotar(ARCHIVOS.grupos, null, "aviso", `«${c.nombre}» y «${ordenes.get(c.orden)}» comparten el orden ${c.orden}.`);
    else ordenes.set(c.orden, c.nombre);
  }

  // 4. Planes (se revisan antes que las familias, que los referencian).
  const tablaPlanes = leerTabla(h, ARCHIVOS.planes, archivos.planes, COLUMNAS.planes, hallazgos);
  const planes = new Map<string, { nombre: string; fila: number }>();
  for (const { numero, datos } of tablaPlanes.filas) {
    const a = ARCHIVOS.planes;
    if (!datos.plan) anotar(a, numero, "error", "Falta el nombre del plan.");
    if (!["mensualidad", "servicio"].includes(datos.tipo)) anotar(a, numero, "error", `El tipo «${datos.tipo}» no existe: usa mensualidad o servicio.`);
    if (!["mensual", "semanal", "unica"].includes(datos.periodicidad)) anotar(a, numero, "error", `La periodicidad «${datos.periodicidad}» no existe: usa mensual, semanal o unica.`);
    if (datos.importe_usd) {
      const c = aCentavos(datos.importe_usd);
      if (c === null || c === 0) anotar(a, numero, "error", `El importe «${datos.importe_usd}» no es válido.`);
    } else if (datos.periodicidad !== "unica") {
      anotar(a, numero, "error", "Falta el importe: solo un pago único puede llevar el importe en cada cargo.");
    }
    if (!esFecha(datos.rige_desde)) anotar(a, numero, "error", `La fecha «${datos.rige_desde}» no es AAAA-MM-DD.`);
    if (!/^\d{1,3}$/.test(datos.dias_hasta_vencimiento)) anotar(a, numero, "error", "Los días hasta el vencimiento deben ser un número entero.");
    const previo = planes.get(n(datos.plan));
    if (previo) anotar(a, numero, "duplicado", `El plan ya aparece en la fila ${previo.fila}.`);
    else if (datos.plan) planes.set(n(datos.plan), { nombre: datos.plan, fila: numero });
  }

  // 3. Familias y alumnos, con el catálogo que resulta de los archivos 2 y 4.
  const catalogo: Catalogo = {
    categorias: [...categorias.entries()].map(([id, c]) => ({ id, nombre: c.nombre, archivado: false })),
    grupos: [...grupos.values()].map((g) => ({ id: n(g.nombre), nombre: g.nombre, categoriaId: g.categoria, archivado: false })),
    planes: [...planes.values()].map((p) => ({ id: n(p.nombre), nombre: p.nombre, archivado: false })),
  };
  const sinRegistros: Existentes = { familias: [], alumnos: [], correosConCuenta: [...correosPersonal.keys()], correosInvitados: [] };
  const alumnos = new Map<string, { familia: string; grupo: string; plan: string }>();
  const familias = new Set<string>();
  const alumnosPorGrupo: Record<string, number> = {};
  let alumnosSinGrupo = 0;
  let asignacionesPlan = 0;
  if (archivos.familias === undefined) {
    anotar(ARCHIVOS.familias, null, "error", "Falta el archivo.");
  } else {
    const analisis = h.analizar(archivos.familias, catalogo, sinRegistros);
    for (const e of analisis.erroresArchivo) anotar(ARCHIVOS.familias, null, "error", e);
    for (const f of analisis.filas) {
      for (const e of f.errores) anotar(ARCHIVOS.familias, f.fila, "error", e);
      for (const d of f.duplicados) anotar(ARCHIVOS.familias, f.fila, "duplicado", d);
      for (const w of f.advertencias) anotar(ARCHIVOS.familias, f.fila, "aviso", w);
      if (f.estado === "error" || f.estado === "duplicado") continue;
      const d = f.datos;
      familias.add(n(d.familia));
      alumnos.set(`${n(d.familia)}|${n(`${d.nombres} ${d.apellidos}`)}`, { familia: d.familia, grupo: d.grupo, plan: d.plan });
      if (d.grupo) alumnosPorGrupo[grupos.get(n(d.grupo))?.nombre ?? d.grupo] = (alumnosPorGrupo[grupos.get(n(d.grupo))?.nombre ?? d.grupo] ?? 0) + 1;
      else alumnosSinGrupo++;
      if (d.plan) asignacionesPlan++;
    }
    if (analisis.filas.length === 0 && analisis.erroresArchivo.length === 0) anotar(ARCHIVOS.familias, null, "aviso", "No tiene alumnos.");
  }

  // 5. Saldos iniciales: deuda por alumno y saldo a favor por familia.
  const tablaSaldos = leerTabla(h, ARCHIVOS.saldos, archivos.saldos, COLUMNAS.saldos, hallazgos);
  const deuda = { alumnos: 0, centavos: 0 };
  const credito = { alumnos: 0, centavos: 0, porFamilia: {} as Record<string, number> };
  const cortes = new Set<string>();
  const saldoDeAlumno = new Map<string, number>();
  let sinFirma = 0;
  for (const { numero, datos } of tablaSaldos.filas) {
    const a = ARCHIVOS.saldos;
    const clave = `${n(datos.familia)}|${n(datos.alumno)}`;
    if (!alumnos.has(clave)) anotar(a, numero, "error", `«${datos.alumno}» de «${datos.familia}» no está en ${ARCHIVOS.familias}.`);
    const previo = saldoDeAlumno.get(clave);
    if (previo) anotar(a, numero, "duplicado", `El alumno ya tiene saldo en la fila ${previo}.`);
    else saldoDeAlumno.set(clave, numero);
    const d = aCentavos(datos.deuda_usd || "0");
    const c = aCentavos(datos.saldo_a_favor_usd || "0");
    if (d === null) anotar(a, numero, "error", `La deuda «${datos.deuda_usd}» no es un importe válido.`);
    if (c === null) anotar(a, numero, "error", `El saldo a favor «${datos.saldo_a_favor_usd}» no es un importe válido.`);
    if (d && c) anotar(a, numero, "error", "Tiene deuda y saldo a favor a la vez: anota solo la diferencia.");
    if (!esFecha(datos.corte)) anotar(a, numero, "error", `La fecha de corte «${datos.corte}» no es AAAA-MM-DD.`);
    else cortes.add(datos.corte);
    if (!datos.soporte) anotar(a, numero, "error", "Falta el soporte (libro, extracto o recibo).");
    if (!datos.validado_por) {
      sinFirma++;
      anotar(a, numero, "aviso", "Sin validar: Tesorería y Dirección deben firmarlo antes de cargarlo.");
    }
    if (previo) continue;
    if (d) {
      deuda.alumnos++;
      deuda.centavos += d;
    }
    if (c) {
      credito.alumnos++;
      credito.centavos += c;
      const familia = alumnos.get(clave)?.familia ?? datos.familia;
      credito.porFamilia[familia] = (credito.porFamilia[familia] ?? 0) + c;
    }
  }
  if (cortes.size > 1) anotar(ARCHIVOS.saldos, null, "error", `Hay más de una fecha de corte: ${[...cortes].join(", ")}.`);
  if (deuda.alumnos > 0 && !planes.has(n("Saldo anterior a enero"))) {
    anotar(ARCHIVOS.planes, null, "error", "Falta el plan «Saldo anterior a enero» para cargar las deudas iniciales.");
  }
  if (credito.alumnos > 0) {
    anotar(
      ARCHIVOS.saldos,
      null,
      "aviso",
      `${credito.alumnos} saldos a favor (${textoUsd(credito.centavos)}) quedan fuera de la carga hasta que Dirección elija el mecanismo de apertura. No se registran como ingreso.`,
    );
  }

  // 6. Cuentas.
  const tablaCuentas = leerTabla(h, ARCHIVOS.cuentas, archivos.cuentas, COLUMNAS.cuentas, hallazgos);
  const cuentas = { total: 0, centavos: 0, porCuenta: {} as Record<string, number> };
  const nombresCuenta = new Map<string, number>();
  for (const { numero, datos } of tablaCuentas.filas) {
    const a = ARCHIVOS.cuentas;
    if (!datos.cuenta) anotar(a, numero, "error", "Falta el nombre de la cuenta.");
    if (!["caja", "banco"].includes(datos.tipo)) anotar(a, numero, "error", `El tipo «${datos.tipo}» no existe: usa caja o banco.`);
    const c = aCentavos(datos.saldo_inicial_usd, { negativo: true });
    if (c === null) anotar(a, numero, "error", `El saldo «${datos.saldo_inicial_usd}» no es un importe válido.`);
    else if (c < 0) anotar(a, numero, "aviso", "Saldo negativo: se registraría como gasto inicial; confirmarlo con el extracto.");
    if (!esFecha(datos.fecha)) anotar(a, numero, "error", `La fecha «${datos.fecha}» no es AAAA-MM-DD.`);
    else if (cortes.size === 1 && !cortes.has(datos.fecha)) anotar(a, numero, "aviso", `La fecha no coincide con el corte de los saldos (${[...cortes][0]}).`);
    if (!datos.soporte) anotar(a, numero, "error", "Falta el soporte (arqueo o extracto).");
    const previa = nombresCuenta.get(n(datos.cuenta));
    if (previa) {
      anotar(a, numero, "duplicado", `La cuenta ya aparece en la fila ${previa}.`);
      continue;
    }
    if (datos.cuenta) nombresCuenta.set(n(datos.cuenta), numero);
    cuentas.total++;
    if (c !== null) {
      cuentas.centavos += c;
      cuentas.porCuenta[datos.cuenta] = c;
    }
  }

  const conciliacion: Conciliacion = {
    personal: conteoPersonal,
    categorias: categorias.size,
    grupos: grupos.size,
    familias: familias.size,
    alumnos: alumnos.size,
    alumnosPorGrupo,
    alumnosSinGrupo,
    planes: planes.size,
    asignacionesPlan,
    deudaInicial: deuda,
    saldoAFavorInicial: credito,
    saldosSinFirma: sinFirma,
    cuentas,
    corte: cortes.size === 1 ? [...cortes][0] : null,
  };
  const lista = !hallazgos.some((x) => x.tipo === "error" || x.tipo === "duplicado");
  const pasos = [
    { paso: 1, que: "Personal con acceso", cantidad: conteoPersonal.administracion + conteoPersonal.responsables - conteoPersonal.sinAcceso },
    { paso: 3, que: "Categorías", cantidad: categorias.size },
    { paso: 3, que: "Grupos", cantidad: grupos.size },
    { paso: 5, que: "Familias", cantidad: familias.size },
    { paso: 5, que: "Alumnos con vínculo familiar", cantidad: alumnos.size },
    { paso: 6, que: "Planes", cantidad: planes.size },
    { paso: 7, que: "Asignaciones de plan", cantidad: asignacionesPlan },
    { paso: 8, que: "Cargos «Saldo anterior a enero»", cantidad: deuda.alumnos, centavos: deuda.centavos },
    { paso: 9, que: "Cuentas con saldo inicial", cantidad: cuentas.total, centavos: cuentas.centavos },
  ];
  return { hallazgos, conciliacion, lista, pasos };
}

export function informeCarga(r: ResultadoCarga): string {
  const c = r.conciliacion;
  const l: string[] = ["Prueba en seco de la carga de enero. No se escribió nada en la base.", ""];
  const errores = r.hallazgos.filter((x) => x.tipo === "error").length;
  const duplicados = r.hallazgos.filter((x) => x.tipo === "duplicado").length;
  const avisos = r.hallazgos.filter((x) => x.tipo === "aviso").length;
  l.push(`Resultado: ${r.lista ? "lista para cargar" : "NO está lista"} · ${errores} errores · ${duplicados} duplicados · ${avisos} avisos`, "");
  l.push("Orden de carga y cantidades:");
  for (const p of r.pasos) l.push(`- Paso ${p.paso}. ${p.que}: ${p.cantidad}${p.centavos !== undefined ? ` · ${textoUsd(p.centavos)}` : ""}`);
  l.push("", "Conciliación para la firma:");
  l.push(`- Personal: ${c.personal.administracion} administración, ${c.personal.responsables} responsables (${c.personal.sinAcceso} sin acceso al portal)`);
  l.push(`- Alumnos por grupo: ${Object.entries(c.alumnosPorGrupo).map(([g, k]) => `${g} ${k}`).join(" · ") || "ninguno"}${c.alumnosSinGrupo ? ` · sin grupo ${c.alumnosSinGrupo}` : ""}`);
  l.push(`- Deuda inicial: ${c.deudaInicial.alumnos} alumnos · ${textoUsd(c.deudaInicial.centavos)} → debe igualar «Pendiente de cobro» del reporte al ${c.corte ?? "(corte)"}`);
  l.push(`- Saldo a favor inicial: ${c.saldoAFavorInicial.alumnos} alumnos · ${textoUsd(c.saldoAFavorInicial.centavos)} → pendiente de decisión; no entra como ingreso`);
  for (const [f, k] of Object.entries(c.saldoAFavorInicial.porFamilia)) l.push(`    ${f}: ${textoUsd(k)}`);
  l.push(`- Cuentas: ${c.cuentas.total} · ${textoUsd(c.cuentas.centavos)} en total`);
  for (const [cuenta, k] of Object.entries(c.cuentas.porCuenta)) l.push(`    ${cuenta}: ${textoUsd(k)}`);
  if (c.saldosSinFirma) l.push(`- Saldos sin validar: ${c.saldosSinFirma}`);
  if (r.hallazgos.length) {
    l.push("", "Hallazgos:");
    for (const x of r.hallazgos) l.push(`- [${x.tipo}] ${x.archivo}${x.fila ? `, fila ${x.fila}` : ""}: ${x.mensaje}`);
  }
  return l.join("\n");
}
