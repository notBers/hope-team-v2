import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";
import { leerClave } from "../cobros/validacion";
import { leerCentavos, leerDia, leerMotivo } from "../planes/validacion";

// Validación de los formularios de caja y banco. La base repite cada regla;
// esta capa da mensajes claros antes de llamar a Supabase.

export const tiposCuenta = ["caja", "banco"] as const;
export const tiposMovimiento = ["ingreso", "gasto"] as const;
export type TipoCuenta = (typeof tiposCuenta)[number];
export type TipoMovimiento = (typeof tiposMovimiento)[number];

export const maximoNombreCuenta = 80;
export const maximoConcepto = 120;
export const maximoReferenciaMovimiento = 80;
export const fechaMinima = "2020-01-01";

function opcion<T extends string>(valores: readonly T[], valor: FormDataEntryValue | null, mensaje: string): Resultado<T> {
  return typeof valor === "string" && (valores as readonly string[]).includes(valor) ? { datos: valor as T } : { error: mensaje };
}

function id(form: FormData, campo: string, mensaje: string): Resultado<string> {
  const valor = form.get(campo);
  return esUuid(valor) ? { datos: valor } : { error: mensaje };
}

function fecha(form: FormData, hoy: string, campo = "fecha"): Resultado<string> {
  const leida = leerDia(form.get(campo), "la fecha del movimiento");
  if ("error" in leida) return leida;
  if (leida.datos > hoy) return { error: "La fecha del movimiento no puede ser futura." };
  if (leida.datos < fechaMinima) return { error: "La fecha del movimiento es demasiado antigua." };
  return leida;
}

function concepto(form: FormData): Resultado<string> {
  const valor = limpiarTexto(form.get("concepto"));
  if (valor === "") return { error: "Escribe el concepto." };
  if (valor.length > maximoConcepto) return { error: `Usa como máximo ${maximoConcepto} caracteres en el concepto.` };
  return { datos: valor };
}

function referencia(form: FormData): Resultado<string | null> {
  const valor = limpiarTexto(form.get("referencia"));
  if (valor === "") return { datos: null };
  if (valor.length > maximoReferenciaMovimiento) return { error: `Usa como máximo ${maximoReferenciaMovimiento} caracteres en la referencia.` };
  return { datos: valor };
}

export type DatosCuenta = { nombre: string; tipo: TipoCuenta };

export function leerCuenta(form: FormData): Resultado<DatosCuenta> {
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "") return { error: "Escribe el nombre de la cuenta." };
  if (nombre.length > maximoNombreCuenta) return { error: `Usa como máximo ${maximoNombreCuenta} caracteres en el nombre de la cuenta.` };
  const tipo = opcion(tiposCuenta, form.get("tipo"), "Elige si es una caja o una cuenta bancaria.");
  if ("error" in tipo) return tipo;
  return { datos: { nombre, tipo: tipo.datos } };
}

export type DatosMovimiento = {
  cuentaId: string;
  tipo: TipoMovimiento;
  fecha: string;
  concepto: string;
  referencia: string | null;
  centavos: number;
};

function datosMovimiento(form: FormData, hoy: string): Resultado<DatosMovimiento> {
  const cuenta = id(form, "cuenta", "Elige la cuenta.");
  if ("error" in cuenta) return cuenta;
  const tipo = opcion(tiposMovimiento, form.get("tipo"), "Elige si es un ingreso o un gasto.");
  if ("error" in tipo) return tipo;
  const dia = fecha(form, hoy);
  if ("error" in dia) return dia;
  const texto = concepto(form);
  if ("error" in texto) return texto;
  const ref = referencia(form);
  if ("error" in ref) return ref;
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  return {
    datos: { cuentaId: cuenta.datos, tipo: tipo.datos, fecha: dia.datos, concepto: texto.datos, referencia: ref.datos, centavos: centavos.datos },
  };
}

export function leerMovimiento(form: FormData, hoy: string): Resultado<DatosMovimiento & { clave: string }> {
  const datos = datosMovimiento(form, hoy);
  if ("error" in datos) return datos;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return { datos: { ...datos.datos, clave: clave.datos } };
}

export type DatosPagoEnCuenta = { pagoId: string; cuentaId: string; fecha: string; clave: string };

export function leerPagoEnCuenta(form: FormData, hoy: string, fechaPago?: string): Resultado<DatosPagoEnCuenta> {
  const pago = id(form, "pago", "Elige el pago.");
  if ("error" in pago) return pago;
  const cuenta = id(form, "cuenta", "Elige la cuenta donde está el dinero.");
  if ("error" in cuenta) return cuenta;
  const dia = fecha(form, hoy);
  if ("error" in dia) return dia;
  if (fechaPago && dia.datos < fechaPago) return { error: "El dinero no puede entrar antes de la fecha del pago." };
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return { datos: { pagoId: pago.datos, cuentaId: cuenta.datos, fecha: dia.datos, clave: clave.datos } };
}

export type DatosCorreccion =
  | { reemplazar: false; motivo: string; clave: string }
  | {
      reemplazar: true;
      motivo: string;
      clave: string;
      cuentaId: string;
      fecha: string;
      // Un pago conserva tipo, concepto e importe: solo cambian cuenta y fecha.
      tipo: TipoMovimiento | null;
      concepto: string | null;
      referencia: string | null;
      centavos: number | null;
    };

export function leerCorreccionMovimiento(form: FormData, hoy: string, esPago: boolean): Resultado<DatosCorreccion> {
  const motivo = leerMotivo(form);
  if ("error" in motivo) return motivo;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  const accion = opcion(["revertir", "reemplazar"] as const, form.get("accion"), "Elige si solo se revierte o si se registra el dato correcto.");
  if ("error" in accion) return accion;
  if (accion.datos === "revertir") return { datos: { reemplazar: false, motivo: motivo.datos, clave: clave.datos } };
  if (esPago) {
    const cuenta = id(form, "cuenta", "Elige la cuenta.");
    if ("error" in cuenta) return cuenta;
    const dia = fecha(form, hoy);
    if ("error" in dia) return dia;
    return {
      datos: {
        reemplazar: true,
        motivo: motivo.datos,
        clave: clave.datos,
        cuentaId: cuenta.datos,
        fecha: dia.datos,
        tipo: null,
        concepto: null,
        referencia: null,
        centavos: null,
      },
    };
  }
  const datos = datosMovimiento(form, hoy);
  if ("error" in datos) return datos;
  return { datos: { reemplazar: true, motivo: motivo.datos, clave: clave.datos, ...datos.datos } };
}

// Fecha de corte del reporte: hoy si no se indica; nunca futura.
export function leerCorte(valor: string | string[] | undefined, hoy: string): Resultado<string> {
  if (valor === undefined || valor === "") return { datos: hoy };
  if (typeof valor !== "string") return { error: "Indica una sola fecha de corte." };
  const dia = leerDia(valor, "la fecha de corte");
  if ("error" in dia) return dia;
  if (dia.datos > hoy) return { error: "La fecha de corte no puede ser futura." };
  return dia;
}
