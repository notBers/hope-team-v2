import { describe, expect, it } from "vitest";
import { edad } from "../datos-personales";
import {
  leerAltaAlumno,
  leerCambioEstado,
  leerCategoria,
  leerDatosAlumno,
  leerDatosPersonales,
  leerPausa,
  leerUbicacion,
  mensajeDeError,
} from "./validacion";
import { estaVigente, formatearFecha } from "./vigencia";

const categoria = "c0000000-0000-4000-8000-0000000000c1";
const familia = "c0000000-0000-4000-8000-0000000000f1";
const hoy = "2026-12-26";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(campos)) form.set(clave, valor);
  return form;
}
const base = { nombres: "Ana", apellidos: "Paz", categoria };

describe("datos del alumno", () => {
  it("limpia espacios y conserva tildes", () => {
    expect(leerDatosAlumno(formulario({ nombres: "  María   José ", apellidos: "Núñez", categoria }))).toEqual({
      datos: { nombres: "María José", apellidos: "Núñez", categoriaId: categoria },
    });
  });

  it("explica el primer dato que falta", () => {
    expect(leerDatosAlumno(formulario({ ...base, nombres: " " }))).toEqual({ campo: "nombres", error: "Escribe los nombres." });
    expect(leerDatosAlumno(formulario({ ...base, categoria: "x" }))).toEqual({ campo: "categoria", error: "Elige una categoría." });
    expect(leerDatosAlumno(formulario({ ...base, nombres: "a".repeat(81) }))).toHaveProperty("error");
  });
});

describe("alta", () => {
  it("permite dejar la cuenta y los datos para después", () => {
    expect(leerAltaAlumno(formulario(base), hoy)).toMatchObject({ datos: { cuenta: { modo: "ninguna" }, datos: { alergias: "" } } });
  });

  it("crea una cuenta individual con el nombre del alumno o una de familia", () => {
    expect(leerAltaAlumno(formulario({ ...base, cuenta: "individual", cuenta_id: familia }), hoy)).toHaveProperty("datos.cuenta", {
      modo: "nueva",
      familiaId: familia,
      nombre: "Ana Paz",
    });
    expect(leerAltaAlumno(formulario({ ...base, cuenta: "familia", cuenta_id: familia, cuenta_nombre: "" }), hoy)).toHaveProperty("campo", "cuenta_nombre");
    expect(leerAltaAlumno(formulario({ ...base, cuenta: "existente", familia: "1 or 1=1" }), hoy)).toHaveProperty("campo", "familia");
  });
});

describe("datos personales y médicos", () => {
  it("valida fecha de nacimiento y teléfonos", () => {
    expect(leerDatosPersonales(formulario({ fecha_nacimiento: "2015-03-02", emergencia_telefono: "+52 55 1234 5678" }), "personales", hoy)).toHaveProperty("datos");
    for (const fecha_nacimiento of ["2025-01-01", "1900-01-01", "ayer"]) {
      expect(leerDatosPersonales(formulario({ fecha_nacimiento }), "personales", hoy)).toHaveProperty("campo", "fecha_nacimiento");
    }
    expect(leerDatosPersonales(formulario({ telefono: "llámame" }), "personales", hoy)).toHaveProperty("campo", "telefono");
  });

  it("devuelve solo las claves del grupo para no borrar las otras", () => {
    const r = leerDatosPersonales(formulario({ alergias: " Nuez ", telefono: "5512345678" }), "medicos", hoy);
    expect("datos" in r && Object.keys(r.datos)).toEqual(["tipo_sangre", "alergias", "condiciones", "medicamentos", "seguro", "poliza", "hospital"]);
    expect("datos" in r && r.datos.alergias).toBe("Nuez");
  });

  it("calcula la edad cumplida", () => {
    expect(edad("2015-12-27", hoy)).toBe(10);
    expect(edad("2015-12-26", hoy)).toBe(11);
    expect(edad("", hoy)).toBeNull();
  });
});

describe("estado, pausas y catálogos", () => {
  it("un cambio de estado pide motivo", () => {
    expect(leerCambioEstado(formulario({ estado: "suspendido", motivo: "" }))).toHaveProperty("campo", "motivo");
    expect(leerCambioEstado(formulario({ estado: "expulsado", motivo: "x" }))).toHaveProperty("campo", "estado");
  });

  it("una pausa no termina antes de empezar", () => {
    expect(leerPausa(formulario({ desde: "2027-01-10", hasta: "2027-01-01", motivo: "Lesión" }))).toHaveProperty("campo", "hasta");
    expect(leerPausa(formulario({ desde: "2027-01-01", hasta: "2027-01-31", motivo: "Lesión" }))).toHaveProperty("datos");
  });

  it("lee categorías y ubicaciones", () => {
    expect(leerCategoria(formulario({ nombre: "Selección D", orden: "4", descripcion: "" }))).toEqual({ datos: { id: null, nombre: "Selección D", orden: 4, descripcion: null } });
    for (const orden of ["-1", "1.5", "abc", "1000"]) expect(leerCategoria(formulario({ nombre: "A", orden }))).toHaveProperty("error");
    expect(leerUbicacion(formulario({ id: familia, nombre: "Ajusco", enlace: "javascript:alert(1)" }))).toHaveProperty("campo", "enlace");
  });
});

describe("mensajes de error", () => {
  it("muestra las reglas de negocio y oculta detalles técnicos", () => {
    expect(mensajeDeError({ code: "P0001", message: "El alumno ya está en ese estado." })).toBe("El alumno ya está en ese estado.");
    expect(mensajeDeError({ code: "42501", message: "permission denied for table alumnos" })).not.toContain("alumnos");
    expect(mensajeDeError({ code: "23505", message: "duplicate key value violates unique constraint" })).not.toContain("constraint");
  });
});

describe("vigencia y fechas", () => {
  const ahora = new Date("2026-12-09T12:00:00Z");
  it("aplica inicio y fin", () => {
    expect(estaVigente("2026-12-01T00:00:00Z", null, ahora)).toBe(true);
    expect(estaVigente("2026-12-10T00:00:00Z", null, ahora)).toBe(false);
    expect(estaVigente("2026-12-01T00:00:00Z", "2026-12-09T12:00:00Z", ahora)).toBe(false);
  });

  it("muestra la hora de México", () => {
    expect(formatearFecha("2026-12-09T03:30:00Z")).toMatch(/8 dic.* 2026.*21:30/);
  });
});
