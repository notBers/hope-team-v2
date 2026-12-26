import { esUuid, limpiarTexto, type Resultado } from "../../academia/admin/validacion";
import { leerCentavos, leerDia, leerMotivo, maximoMotivo } from "../planes/validacion";

// Validación de los formularios de cargos y pagos. La base repite cada regla;
// esta capa da mensajes claros antes de llamar a Supabase.

export const maximoReferencia = 80;
export const maximoObservacion = 500;
export const medios = ["transferencia", "efectivo"] as const;
export type Medio = (typeof medios)[number];

// Clave de operación generada al mostrar el formulario: un reenvío del mismo
// formulario no duplica la operación.
export function leerClave(form: FormData): Resultado<string> {
  const valor = form.get("clave");
  return esUuid(valor) ? { datos: valor } : { error: "El formulario caducó. Recarga la página y vuelve a intentarlo." };
}

function id(form: FormData, campo: string, mensaje: string): Resultado<string> {
  const valor = form.get(campo);
  return esUuid(valor) ? { datos: valor } : { error: mensaje };
}

function referencia(form: FormData): Resultado<string | null> {
  const valor = limpiarTexto(form.get("referencia"));
  if (valor === "") return { datos: null };
  if (valor.length > maximoReferencia) return { error: `Usa como máximo ${maximoReferencia} caracteres en la referencia.` };
  return { datos: valor };
}

function fechaPago(form: FormData, hoy: string): Resultado<string> {
  const fecha = leerDia(form.get("fecha"), "la fecha del pago");
  if ("error" in fecha) return fecha;
  if (fecha.datos > hoy) return { error: "La fecha del pago no puede ser futura." };
  return fecha;
}

export type DatosEmision = {
  asignacionId: string;
  desde: string;
  hasta: string;
  vence: string;
  centavos: number | null;
  motivo: string | null;
  clave: string;
};

// Sin importe, la base lo calcula. Con importe, el motivo es obligatorio.
export function leerEmision(form: FormData): Resultado<DatosEmision> {
  const asignacion = id(form, "asignacion", "Elige el plan que se cobra.");
  if ("error" in asignacion) return asignacion;
  const desde = leerDia(form.get("desde"), "el inicio del período");
  if ("error" in desde) return desde;
  const hasta = leerDia(form.get("hasta"), "el fin del período");
  if ("error" in hasta) return hasta;
  if (hasta.datos < desde.datos) return { error: "El período termina antes de empezar." };
  const vence = leerDia(form.get("vence"), "el vencimiento");
  if ("error" in vence) return vence;
  if (vence.datos < desde.datos) return { error: "El vencimiento debe ser el primer día del período o posterior." };
  let centavos: number | null = null;
  let motivo: string | null = null;
  if (limpiarTexto(form.get("importe")) !== "") {
    const leido = leerCentavos(form.get("importe"));
    if ("error" in leido) return leido;
    centavos = leido.datos;
    const valorMotivo = limpiarTexto(form.get("motivo"));
    if (valorMotivo === "") return { error: "Escribe el motivo del importe indicado." };
    if (valorMotivo.length > maximoMotivo) return { error: `Usa como máximo ${maximoMotivo} caracteres en el motivo.` };
    motivo = valorMotivo;
  }
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return {
    datos: { asignacionId: asignacion.datos, desde: desde.datos, hasta: hasta.datos, vence: vence.datos, centavos, motivo, clave: clave.datos },
  };
}

export type DatosComprobante = { familiaId: string; centavos: number; fecha: string; referencia: string | null; clave: string };

export function leerComprobante(form: FormData, hoy: string): Resultado<DatosComprobante> {
  const familia = id(form, "familia", "Elige la cuenta que paga.");
  if ("error" in familia) return familia;
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  const fecha = fechaPago(form, hoy);
  if ("error" in fecha) return fecha;
  const ref = referencia(form);
  if ("error" in ref) return ref;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return { datos: { familiaId: familia.datos, centavos: centavos.datos, fecha: fecha.datos, referencia: ref.datos, clave: clave.datos } };
}

export type DatosPagoAdministracion = DatosComprobante & { medio: Medio; motivoCoincidencia: string | null };

export const maximoMotivoCoincidencia = 300;

// Motivo para confirmar que un pago es distinto de otro parecido. Solo se pide
// cuando la base encontró coincidencias; vacío significa «sin confirmar».
export function leerMotivoCoincidencia(form: FormData): Resultado<string | null> {
  const valor = limpiarTexto(form.get("motivo_coincidencia"));
  if (valor === "") return { datos: null };
  if (valor.length > maximoMotivoCoincidencia) return { error: `Usa como máximo ${maximoMotivoCoincidencia} caracteres en el motivo.` };
  return { datos: valor };
}

export function leerPagoAdministracion(form: FormData, hoy: string): Resultado<DatosPagoAdministracion> {
  const medio = form.get("medio");
  if (typeof medio !== "string" || !(medios as readonly string[]).includes(medio)) return { error: "Elige el medio de pago." };
  const datos = leerComprobante(form, hoy);
  if ("error" in datos) return datos;
  const motivo = leerMotivoCoincidencia(form);
  if ("error" in motivo) return motivo;
  return { datos: { ...datos.datos, medio: medio as Medio, motivoCoincidencia: motivo.datos } };
}

export function leerValidacion(form: FormData): Resultado<{ centavos: number; motivoCoincidencia: string | null }> {
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  const motivo = leerMotivoCoincidencia(form);
  if ("error" in motivo) return motivo;
  return { datos: { centavos: centavos.datos, motivoCoincidencia: motivo.datos } };
}

export function leerObservacion(form: FormData): Resultado<string> {
  const valor = limpiarTexto(form.get("observacion"));
  if (valor === "") return { error: "Escribe qué debe corregir la cuenta." };
  if (valor.length > maximoObservacion) return { error: `Usa como máximo ${maximoObservacion} caracteres en la observación.` };
  return { datos: valor };
}

export type DatosAplicacion = { cargoId: string; centavos: number; clave: string };

export function leerAplicacion(form: FormData): Resultado<DatosAplicacion> {
  const cargo = id(form, "cargo", "Elige el cargo al que se aplica.");
  if ("error" in cargo) return cargo;
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return { datos: { cargoId: cargo.datos, centavos: centavos.datos, clave: clave.datos } };
}

export function leerCorreccion(form: FormData): Resultado<{ motivo: string; clave: string }> {
  const motivo = leerMotivo(form);
  if ("error" in motivo) return motivo;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return { datos: { motivo: motivo.datos, clave: clave.datos } };
}

// Importe en centavos como texto editable: 4000 → «40.00».
export function centavosATexto(centavos: number): string {
  return `${Math.floor(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}

// Anular un pago validado por error: motivo, clave y la confirmación explícita
// de que no es una devolución de dinero recibido.
export function leerAnulacion(form: FormData): Resultado<{ motivo: string; clave: string }> {
  if (form.get("confirmo") !== "si") {
    return { error: "Confirma que el pago se validó por error. Si el dinero sí se recibió y hay que devolverlo, no lo anules." };
  }
  return leerCorreccion(form);
}

// Id de área que viaja en el formulario para crear; la base comprueba que se pueda usar.
export function leerArea(form: FormData): Resultado<string> {
  const valor = form.get("p_area");
  return esUuid(valor) ? { datos: valor } : { error: "Recarga la página y vuelve a intentarlo." };
}

function texto(form: FormData, campo: string, que: string, maximo: number): Resultado<string> {
  const valor = limpiarTexto(form.get(campo));
  if (valor === "") return { error: `Escribe ${que}.` };
  if (valor.length > maximo) return { error: `Usa como máximo ${maximo} caracteres en ${que}.` };
  return { datos: valor };
}

export type DatosCargoManual = { familiaId: string; areaId: string; concepto: string; centavos: number; vence: string; motivo: string; clave: string };

export function leerCargoManual(form: FormData): Resultado<DatosCargoManual> {
  const familia = id(form, "familia", "Elige la cuenta.");
  if ("error" in familia) return familia;
  const area = leerArea(form);
  if ("error" in area) return area;
  const concepto = texto(form, "concepto", "el concepto", 120);
  if ("error" in concepto) return concepto;
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  const vence = leerDia(form.get("vence"), "el vencimiento");
  if ("error" in vence) return vence;
  const motivo = texto(form, "motivo", "el motivo", maximoMotivo);
  if ("error" in motivo) return motivo;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return {
    datos: { familiaId: familia.datos, areaId: area.datos, concepto: concepto.datos, centavos: centavos.datos, vence: vence.datos, motivo: motivo.datos, clave: clave.datos },
  };
}

// La base limita este motivo a 80 caracteres: es la referencia de la nota.
export const maximoMotivoNota = 80;

export function leerNotaCredito(form: FormData): Resultado<{ centavos: number; motivo: string; clave: string }> {
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  const motivo = texto(form, "motivo", "el motivo", maximoMotivoNota);
  if ("error" in motivo) return motivo;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return { datos: { centavos: centavos.datos, motivo: motivo.datos, clave: clave.datos } };
}

export type DatosDevolucion = { centavos: number; cuentaId: string; fecha: string; motivo: string; clave: string };

export function leerDevolucion(form: FormData, hoy: string): Resultado<DatosDevolucion> {
  const centavos = leerCentavos(form.get("importe"));
  if ("error" in centavos) return centavos;
  const cuenta = id(form, "cuenta", "Elige de qué cuenta sale el dinero.");
  if ("error" in cuenta) return cuenta;
  const fecha = leerDia(form.get("fecha"), "la fecha de la devolución");
  if ("error" in fecha) return fecha;
  if (fecha.datos > hoy) return { error: "La fecha de la devolución no puede ser futura." };
  const motivo = texto(form, "motivo", "el motivo", maximoMotivo);
  if ("error" in motivo) return motivo;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  return { datos: { centavos: centavos.datos, cuentaId: cuenta.datos, fecha: fecha.datos, motivo: motivo.datos, clave: clave.datos } };
}
