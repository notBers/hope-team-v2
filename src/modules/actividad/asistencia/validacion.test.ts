import { describe, expect, it } from "vitest";
import { leerAsistencia, leerCronograma } from "./validacion";

const operacion = "11111111-1111-4111-8111-111111111111";
const ana = "22222222-2222-4222-8222-222222222222";
const bruno = "33333333-3333-4333-8333-333333333333";
const carla = "44444444-4444-4444-8444-444444444444";

type Fila = { id: string; estado?: string; nota?: string; version?: number; antes?: string; notaAntes?: string };

function formulario(filas: Fila[], extra: Record<string, string> = {}) {
  const form = new FormData();
  form.set("operacion", operacion);
  for (const f of filas) {
    form.append("alumno", f.id);
    form.set(`version:${f.id}`, String(f.version ?? 0));
    if (f.estado !== undefined) form.set(`estado:${f.id}`, f.estado);
    form.set(`nota:${f.id}`, f.nota ?? "");
    form.set(`antes:${f.id}`, f.antes ?? "");
    form.set(`nota_antes:${f.id}`, f.notaAntes ?? "");
  }
  for (const [clave, valor] of Object.entries(extra)) form.set(clave, valor);
  return form;
}

describe("leerAsistencia", () => {
  it("guarda solo las filas marcadas y deja las demás pendientes", () => {
    const r = leerAsistencia(formulario([{ id: ana, estado: "presente" }, { id: bruno, estado: "tarde", nota: "  15   minutos " }, { id: carla }]));
    expect(r).toEqual({
      datos: {
        operacion,
        motivo: null,
        correcciones: 0,
        marcas: [
          { alumno_id: ana, estado: "presente", nota: null, version: 0 },
          { alumno_id: bruno, estado: "tarde", nota: "15 minutos", version: 0 },
        ],
      },
    });
  });

  it("no reenvía las marcas guardadas que no cambiaron", () => {
    const r = leerAsistencia(
      formulario([
        { id: ana, estado: "presente", version: 1, antes: "presente" },
        { id: carla, estado: "justificada", nota: "Cita médica" },
      ]),
    );
    expect("datos" in r && r.datos.marcas.map((m) => m.alumno_id)).toEqual([carla]);
  });

  it("una marca guardada que cambia es una corrección y exige motivo", () => {
    const filas = [{ id: bruno, estado: "presente", version: 1, antes: "tarde" }];
    expect(leerAsistencia(formulario(filas))).toEqual({ error: "Escribe el motivo de la corrección." });
    const r = leerAsistencia(formulario(filas, { motivo: " Se marcó por error " }));
    expect(r).toMatchObject({ datos: { motivo: "Se marcó por error", correcciones: 1, marcas: [{ alumno_id: bruno, estado: "presente", version: 1 }] } });
  });

  it("cambiar solo la nota también es una corrección", () => {
    const r = leerAsistencia(formulario([{ id: ana, estado: "tarde", version: 2, antes: "tarde", nota: "Otra nota", notaAntes: "Nota" }]));
    expect(r).toEqual({ error: "Escribe el motivo de la corrección." });
  });

  it("rechaza envíos vacíos, estados desconocidos, filas repetidas y claves inválidas", () => {
    expect(leerAsistencia(formulario([{ id: ana }]))).toEqual({ error: "No hay marcas nuevas ni cambios que guardar." });
    expect(leerAsistencia(formulario([{ id: ana, estado: "en la luna" }]))).toEqual({
      error: "Elige presente, tarde, ausente o ausencia justificada.",
    });
    expect(leerAsistencia(formulario([{ id: ana, estado: "presente" }, { id: ana, estado: "tarde" }]))).toEqual({
      error: "Recarga la página y vuelve a intentarlo.",
    });
    expect(leerAsistencia(formulario([{ id: ana, estado: "presente" }], { operacion: "x" }))).toEqual({
      error: "Recarga la página y vuelve a intentarlo.",
    });
    expect(leerAsistencia(formulario([{ id: ana, estado: "presente", nota: "x".repeat(201) }]))).toEqual({
      error: "Usa como máximo 200 caracteres en cada nota.",
    });
  });
});

describe("leerCronograma", () => {
  it("conserva los saltos de línea y exige texto", () => {
    const form = new FormData();
    form.set("version", "0");
    form.set("contenido", "  Calentamiento\nRondos  ");
    expect(leerCronograma(form)).toEqual({ datos: { version: 0, contenido: "Calentamiento\nRondos" } });
    form.set("contenido", "   ");
    expect(leerCronograma(form)).toEqual({ error: "Escribe el plan de la sesión." });
    form.set("version", "-1");
    expect(leerCronograma(form)).toEqual({ error: "Recarga la página y vuelve a intentarlo." });
  });
});
