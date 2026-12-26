import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analizar, informe, leerCsv, normalizar, type Catalogo, type Existentes } from "./prueba-seco";

const catalogo: Catalogo = {
  categorias: [
    "Sub 10 femenino",
    "Sub 11 masculino",
    "Sub 12 femenino",
    "Sub 12 masculino",
    "Sub 13 masculino",
    "Sub 14 masculino",
    "Sub 15 masculino",
    "Sub 17 masculino",
  ].map((nombre) => ({ id: `c-${nombre}`, nombre, archivado: false })),
  grupos: [
    { id: "g1", nombre: "Sub 10 femenino A", categoriaId: "c-Sub 10 femenino", archivado: false },
    { id: "g2", nombre: "Sub 12 masculino A", categoriaId: "c-Sub 12 masculino", archivado: false },
    { id: "g3", nombre: "Sub 12 masculino B", categoriaId: "c-Sub 12 masculino", archivado: false },
    { id: "g4", nombre: "Sub 14 masculino A", categoriaId: "c-Sub 14 masculino", archivado: false },
    { id: "g5", nombre: "Sub 14 masculino Z", categoriaId: "c-Sub 14 masculino", archivado: true },
  ],
  planes: [
    { id: "p1", nombre: "Mensualidad Sub 10 a Sub 12", archivado: false },
    { id: "p2", nombre: "Mensualidad Sub 13 a Sub 17", archivado: false },
  ],
};

const existentes: Existentes = {
  familias: [
    { id: "f1", nombre: "Familia Andrade" },
    { id: "f2", nombre: "Familia Benítez" },
  ],
  alumnos: [{ id: "a1", nombres: "Mateo", apellidos: "Andrade" }],
  correosConCuenta: ["familia.andrade@ejemplo.test"],
  correosInvitados: ["pendiente@ejemplo.test"],
};

const cabecera = "familia;correo_representante;nombres;apellidos;categoria;grupo;plan";

describe("leerCsv", () => {
  it("lee «;» o «,», comillas, BOM y saltos de Windows", () => {
    expect(leerCsv('﻿a;b\r\n"x;1";"di ""hola"""\r\n')).toEqual([
      ["a", "b"],
      ["x;1", 'di "hola"'],
    ]);
    expect(leerCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("normalizar", () => {
  it("compara sin tildes, mayúsculas ni espacios de más", () => {
    expect(normalizar("  Familia   BENÍTEZ ")).toBe(normalizar("familia benitez"));
  });
});

describe("analizar", () => {
  it("rechaza el archivo si faltan columnas obligatorias o sobran otras", () => {
    const r = analizar("familia;nombres;cedula\nX;Y;1", catalogo, existentes);
    expect(r.erroresArchivo).toEqual(["Falta la columna «apellidos».", "Falta la columna «categoria».", "Columnas no reconocidas: cedula."]);
    expect(r.filas).toEqual([]);
  });

  it("una fila completa queda lista; la plantilla vacía no crea nada", () => {
    const lista = analizar(`${cabecera}\nFamilia Nueva;nueva@ejemplo.test;Ana;Nueva;Sub 10 femenino;Sub 10 femenino A;Mensualidad Sub 10 a Sub 12`, catalogo, existentes);
    expect(lista.filas[0].estado).toBe("lista");
    expect(lista.resumen.seCrearian).toEqual({ familias: 1, alumnos: 1, invitaciones: 1, asignacionesGrupo: 1, planes: 1 });
    const vacia = analizar(readFileSync("tests/datos/importacion/plantilla-familias.csv", "utf8"), catalogo, existentes);
    expect(vacia.erroresArchivo).toEqual([]);
    expect(vacia.resumen.filasLeidas).toBe(0);
  });

  it("marca grupos de otra categoría, archivados, correos inválidos o con cuenta y catálogos inexistentes", () => {
    const r = analizar(
      [
        cabecera,
        "Familia A;a@ejemplo.test;Uno;A;Sub 13 masculino;Sub 12 masculino A;",
        "Familia B;b@ejemplo.test;Dos;B;Sub 14 masculino;Sub 14 masculino Z;",
        "Familia C;c@ejemplo;Tres;C;Sub 10 femenino;;Plan inexistente",
        "Familia D;familia.andrade@ejemplo.test;Cuatro;D;Sub 99;;",
        "Familia E;pendiente@ejemplo.test;Cinco;E;Sub 10 femenino;;",
      ].join("\n"),
      catalogo,
      existentes,
    );
    expect(r.filas.map((f) => [f.fila, f.estado])).toEqual([
      [2, "error"],
      [3, "error"],
      [4, "error"],
      [5, "error"],
      [6, "duplicado"],
    ]);
    expect(r.filas[0].errores).toContain("El grupo «Sub 12 masculino A» no es de la categoría «Sub 13 masculino».");
    expect(r.filas[1].errores).toContain("El grupo «Sub 14 masculino Z» está archivado.");
    expect(r.filas[2].errores).toEqual(["El plan «Plan inexistente» no existe.", "El correo «c@ejemplo» no es válido."]);
    expect(r.filas[3].errores).toEqual([
      "La categoría «Sub 99» no existe.",
      "El correo ya tiene una cuenta. La invitación todavía no admite correos con cuenta.",
    ]);
    expect(r.filas[4].duplicados).toEqual(["El correo ya tiene una invitación vigente."]);
    expect(r.resumen.seCrearian.alumnos).toBe(0);
  });

  it("cuenta el ejemplo ficticio: familias, alumnos e invitaciones, y señala cada fila con problemas", () => {
    const r = analizar(readFileSync("tests/datos/importacion/ejemplo-ficticio.csv", "utf8"), catalogo, existentes);
    expect(r.erroresArchivo).toEqual([]);
    expect(r.filas.map((f) => [f.fila, f.estado])).toEqual([
      [2, "lista"],
      [3, "lista"],
      [4, "lista"],
      [5, "advertencia"],
      [6, "error"],
      [7, "duplicado"],
      [8, "error"],
      [9, "duplicado"],
      [10, "error"],
      [11, "error"],
      [12, "error"],
      [13, "advertencia"],
    ]);
    expect(r.resumen).toEqual({
      filasLeidas: 12,
      listas: 3,
      conAdvertencias: 2,
      duplicadas: 2,
      conErrores: 5,
      seCrearian: { familias: 4, alumnos: 5, invitaciones: 3, asignacionesGrupo: 3, planes: 4 },
    });
    const fila = (n: number) => r.filas.find((f) => f.fila === n)!;
    expect(fila(7).duplicados).toEqual(["Ya existe una familia llamada «Familia Benítez». Revisar antes de crear otra."]);
    expect(fila(8).duplicados).toContain("Ya existe un alumno «Mateo Andrade».");
    expect(fila(9).duplicados).toEqual(["Repite al alumno de la fila 2."]);
    expect(fila(11).errores).toContain("El correo ya aparece en la fila 4 para «Familia Ortega».");
    expect(fila(12).errores).toEqual(["Falta «familia».", "Falta «apellidos»."]);
    expect(fila(13).datos.familia).toBe("Familia Paz; Ruiz");
    expect(informe(r)).toContain("- 4 familias");
    expect(informe(r)).toContain("- Fila 9 · Duplicado · emilia SALINAS · Familia Salinas");
  });
});

it.each([
  'Familia A;;Ana;Uno;Sub 10 femenino;;"sin cerrar',
  'Familia A;;Ana;Uno;Sub 10 femenino;;"cerrada"texto',
  'Familia A;;Ana;Uno;Sub 10 femenino;;;columna extra',
])("rechaza una fila CSV mal formada: %s", (fila) => {
  const r = analizar(`${cabecera}\n${fila}`, catalogo, existentes);
  expect(r.resumen.seCrearian.alumnos).toBe(0);
  expect([...r.erroresArchivo, ...r.filas.flatMap((f) => f.errores)].join(" ")).toContain("2");
});

it("una fila inválida no consume el alumno ni el correo de una fila válida posterior", () => {
  const r = analizar([
    cabecera,
    "Familia A;libre@ejemplo.test;Ana;Uno;Categoría inexistente;;",
    "Familia B;libre@ejemplo.test;Ana;Uno;Sub 10 femenino;;",
  ].join("\n"), catalogo, existentes);
  expect(r.filas.map((f) => f.estado)).toEqual(["error", "advertencia"]);
  expect(r.resumen.seCrearian.alumnos).toBe(1);
});

it("rechaza columnas repetidas", () => {
  const r = analizar(`${cabecera};familia\nFamilia A;;Ana;Uno;Sub 10 femenino;;;Familia B`, catalogo, existentes);
  expect(r.erroresArchivo).toContain("La columna «familia» está repetida.");
});
