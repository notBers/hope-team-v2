import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ARCHIVOS, aCentavos, informeCarga, validarCarga, type ClaveArchivo } from "./carga-enero";
import { analizar, leerCsv, normalizar } from "./prueba-seco";

const h = { analizar, leerCsv, normalizar };
const muestra = join(process.cwd(), "tests/datos/arranque");
const leer = () =>
  Object.fromEntries(Object.entries(ARCHIVOS).map(([k, f]) => [k, readFileSync(join(muestra, f), "utf8")])) as Record<ClaveArchivo, string>;

describe("carga de enero en seco", () => {
  it("la muestra ficticia está lista y cuadra en conteos y centavos", () => {
    const r = validarCarga(leer(), h);
    expect(r.lista).toBe(true);
    expect(r.conciliacion).toMatchObject({
      categorias: 2,
      grupos: 3,
      familias: 7,
      alumnos: 10,
      alumnosPorGrupo: { "Sub 10 femenino A": 4, "Sub 12 masculino A": 3, "Sub 12 masculino B": 3 },
      planes: 3,
      asignacionesPlan: 10,
      deudaInicial: { alumnos: 3, centavos: 21550 },
      saldoAFavorInicial: { alumnos: 1, centavos: 2500, porFamilia: { "Familia Ortega": 2500 } },
      cuentas: { total: 2, centavos: 249055 },
      corte: "2026-12-31",
    });
    // El saldo a favor no aparece como paso de carga ni como ingreso.
    expect(r.pasos.map((p) => p.que).join(" ")).not.toMatch(/favor/i);
    expect(r.hallazgos.some((x) => x.tipo === "aviso" && /No se registran como ingreso/.test(x.mensaje))).toBe(true);
    expect(informeCarga(r)).toContain("USD 215.50");
  });

  it("detecta duplicados y referencias rotas entre archivos", () => {
    const a = leer();
    a.personal += "Ana Ejemplo Torres;ANA.torres@ejemplo.test;administracion;2027-01-02;Repetida\n";
    a.grupos += "Sub 10 femenino;2;Sub 10 femenino A;Persona Inexistente\n";
    a.familias += "Familia Salinas;salinas@ejemplo.test;Emilia;Salinas;Sub 10 femenino;Sub 10 femenino A;Mensualidad Sub 10 a Sub 12\n";
    a.familias += "Familia Nueva;ana.torres@ejemplo.test;Rosa;Nueva;Sub 10 femenino;Grupo Fantasma;\n";
    a.planes += "Mensualidad Sub 10 a Sub 12;mensualidad;mensual;65;2027-01-01;10;\n";
    a.saldos += "Familia Salinas;Emilia Salinas;10.00;0.00;2026-12-31;Repetido;X\n";
    a.saldos += "Familia Perdida;Nadie Perdido;5,5;1;2026-12-30;;\n";
    a.cuentas += "caja de OFICINA;caja;1.00;2026-12-31;Otra\n";
    const r = validarCarga(a, h);
    expect(r.lista).toBe(false);
    const msj = (archivo: string) => r.hallazgos.filter((x) => x.archivo === archivo).map((x) => `${x.tipo}: ${x.mensaje}`);
    expect(msj(ARCHIVOS.personal)).toEqual(expect.arrayContaining([expect.stringMatching(/^duplicado: El correo ya aparece/), expect.stringMatching(/^duplicado: La persona/)]));
    expect(msj(ARCHIVOS.grupos)).toEqual(
      expect.arrayContaining([expect.stringMatching(/otro orden/), expect.stringMatching(/^duplicado: El grupo/), expect.stringMatching(/Persona Inexistente/)]),
    );
    expect(msj(ARCHIVOS.familias)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^duplicado: Repite al alumno/), expect.stringMatching(/Grupo Fantasma/), expect.stringMatching(/ya tiene una cuenta/)]),
    );
    expect(msj(ARCHIVOS.planes)).toEqual(expect.arrayContaining([expect.stringMatching(/^duplicado: El plan/)]));
    expect(msj(ARCHIVOS.saldos)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^duplicado: El alumno ya tiene saldo/),
        expect.stringMatching(/no está en 3-familias/),
        expect.stringMatching(/deuda y saldo a favor a la vez/),
        expect.stringMatching(/Falta el soporte/),
        expect.stringMatching(/más de una fecha de corte/),
      ]),
    );
    expect(msj(ARCHIVOS.cuentas)).toEqual(expect.arrayContaining([expect.stringMatching(/^duplicado: La cuenta/)]));
    // Las filas duplicadas no suman: los totales siguen siendo los de la muestra.
    expect(r.conciliacion.deudaInicial.centavos).toBe(21550 + 550);
    expect(r.conciliacion.cuentas.centavos).toBe(249055);
  });

  it("exige el plan de saldo anterior, importes y archivos completos", () => {
    const a = leer();
    a.planes = a.planes.replace(/Saldo anterior a enero.*\n/, "");
    const r = validarCarga({ ...a, cuentas: undefined }, h);
    expect(r.hallazgos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ archivo: ARCHIVOS.planes, mensaje: expect.stringMatching(/Falta el plan «Saldo anterior a enero»/) }),
        expect.objectContaining({ archivo: ARCHIVOS.cuentas, mensaje: "Falta el archivo." }),
      ]),
    );
  });

  it("convierte importes a centavos sin coma flotante", () => {
    expect(aCentavos("2340.55")).toBe(234055);
    expect(aCentavos("USD 0,1")).toBe(10);
    expect(aCentavos("$35")).toBe(3500);
    expect(aCentavos("-12.30")).toBeNull();
    expect(aCentavos("-12.30", { negativo: true })).toBe(-1230);
    expect(aCentavos("1.234,56")).toBeNull();
    expect(aCentavos("")).toBeNull();
  });
});
