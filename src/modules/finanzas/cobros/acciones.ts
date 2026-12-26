"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { mensajeDeError, type Resultado } from "../../academia/admin/validacion";
import { codigoCoincidencia, leerCoincidencias } from "./coincidencias";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { leerMotivo } from "../planes/validacion";
import { hoyEnMexicoIso } from "../planes/vigencia";
import { mensajeSaldo, type OperacionSaldoBreve } from "./saldos";
import {
  leerAnulacion,
  leerAplicacion,
  leerCargoManual,
  leerClave,
  leerCorreccion,
  leerDevolucion,
  leerEmision,
  leerNotaCredito,
  leerObservacion,
} from "./validacion";

// Cada acción valida el formulario y llama a una función de la base con la
// sesión de quien la usa. La base verifica el rol, bloquea filas, registra el
// cambio y usa la clave de operación del formulario para no duplicar nada.

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

async function ejecutar<T>(
  leido: Resultado<T>,
  nombre: string,
  argumentos: (datos: T) => Record<string, unknown>,
  ok: string,
  rutas: string[],
): Promise<EstadoFormulario> {
  if ("error" in leido) return error(leido.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc(nombre, argumentos(leido.datos));
  // La base detuvo la operación porque hay pagos parecidos: el formulario los
  // muestra y pide el motivo para confirmar que es un pago distinto.
  if (fallo?.code === codigoCoincidencia) {
    return { error: fallo.message, coincidencias: leerCoincidencias(fallo.details), vez: Date.now() };
  }
  if (fallo) return error(mensajeDeError(fallo));
  for (const ruta of rutas) revalidatePath(ruta, ruta.includes("[") ? "page" : undefined);
  return { ok, vez: Date.now() };
}

const rutasPago = (pagoId: string) => ["/admin/pagos", `/admin/pagos/${pagoId}`, "/portal/pagos"];

// Emite el cargo y, en la misma transacción, la base aplica el saldo a favor
// de la familia. El mensaje cuenta lo que se aplicó y lo que queda pendiente.
export async function emitirCargo(alumnoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerEmision(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const supabase = await createSupabaseServerClient();
  const { data: cargoId, error: fallo } = await supabase.rpc("admin_emitir_cargo", {
    p_asignacion: d.asignacionId,
    p_desde: d.desde,
    p_hasta: d.hasta,
    p_vence: d.vence,
    p_importe_centavos: d.centavos,
    p_motivo: d.motivo,
    p_clave: d.clave,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(`/admin/alumnos/${alumnoId}`);
  revalidatePath("/portal/pagos");
  revalidatePath("/admin/pagos");
  const { data: operacion } = await supabase
    .from("operaciones_saldo")
    .select("estado, aplicado_centavos, pendiente_centavos, motivo")
    .eq("cargo_id", cargoId as string)
    .order("creado_en", { ascending: false })
    .limit(1)
    .maybeSingle();
  return { ok: mensajeSaldo("Cargo emitido.", operacion), vez: Date.now() };
}

// Reintenta aplicar el saldo a favor a un cargo pendiente.
export async function aplicarSaldo(cargoId: string, alumnoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const clave = leerClave(form);
  if ("error" in clave) return error(clave.error);
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("admin_aplicar_saldo", { p_cargo: cargoId, p_clave: clave.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(`/admin/alumnos/${alumnoId}`);
  revalidatePath("/portal/pagos");
  revalidatePath("/admin/pagos");
  return { ok: mensajeSaldo("Saldo revisado.", data as OperacionSaldoBreve), vez: Date.now() };
}

export async function anularCargo(cargoId: string, alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerMotivo(form),
    "admin_anular_cargo",
    (motivo) => ({ p_cargo: cargoId, p_motivo: motivo }),
    "Cargo anulado.",
    [`/admin/alumnos/${alumnoId}`, "/portal/pagos"],
  );
}

export async function observarPago(pagoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerObservacion(form),
    "admin_observar_pago",
    (observacion) => ({ p_pago: pagoId, p_observacion: observacion }),
    "Corrección pedida a la cuenta.",
    rutasPago(pagoId),
  );
}

export async function aplicarPago(pagoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerAplicacion(form),
    "admin_aplicar_pago",
    (d) => ({ p_pago: pagoId, p_cargo: d.cargoId, p_importe_centavos: d.centavos, p_clave: d.clave }),
    "Pago aplicado.",
    [...rutasPago(pagoId), "/admin/alumnos/[id]"],
  );
}

export async function corregirAplicacion(aplicacionId: string, pagoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerCorreccion(form),
    "admin_corregir_aplicacion",
    (d) => ({ p_aplicacion: aplicacionId, p_motivo: d.motivo, p_clave: d.clave }),
    "Aplicación corregida. El importe vuelve a estar disponible.",
    [...rutasPago(pagoId), "/admin/alumnos/[id]"],
  );
}

// Anula un pago validado por error. La base compensa sus aplicaciones,
// revierte su ingreso en caja o banco y conserva el recibo con su motivo.
export async function anularPago(pagoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerAnulacion(form),
    "admin_anular_pago",
    (d) => ({ p_pago: pagoId, p_motivo: d.motivo, p_clave: d.clave }),
    "Pago anulado. Los cargos que cubría vuelven a estar pendientes.",
    [...rutasPago(pagoId), "/admin/alumnos/[id]", "/admin/caja-bancos", "/admin/reportes"],
  );
}

const rutasDinero = ["/admin/pagos", "/admin/pagos/cobros", "/admin/pagos/[id]", "/admin/familias/[id]/cuenta", "/portal/pagos", "/portal/plan", "/admin/caja-bancos", "/admin/reportes"];

export async function crearCargoManual(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerCargoManual(form),
    "admin_cargo_manual",
    (d) => ({
      p_familia: d.familiaId,
      p_area: d.areaId,
      p_concepto: d.concepto,
      p_importe_centavos: d.centavos,
      p_vence: d.vence,
      p_motivo: d.motivo,
      p_clave: d.clave,
    }),
    "Cargo creado.",
    rutasDinero,
  );
}

// Al terminar se abre la nota: el cargo cubierto ya no está en la lista.
export async function crearNotaCredito(cargoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerNotaCredito(form);
  if ("error" in leido) return error(leido.error);
  const d = leido.datos;
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("admin_nota_credito", {
    p_cargo: cargoId,
    p_importe_centavos: d.centavos,
    p_motivo: d.motivo,
    p_clave: d.clave,
  });
  if (fallo) return error(mensajeDeError(fallo));
  for (const ruta of rutasDinero) revalidatePath(ruta, ruta.includes("[") ? "page" : undefined);
  redirect(`/admin/pagos/${data as string}?hecho=nota`);
}

export async function devolverDinero(pagoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerDevolucion(form, hoyEnMexicoIso()),
    "admin_devolver_saldo",
    (d) => ({ p_pago: pagoId, p_importe_centavos: d.centavos, p_cuenta: d.cuentaId, p_fecha: d.fecha, p_motivo: d.motivo, p_clave: d.clave }),
    "Devolución registrada.",
    rutasDinero,
  );
}

export async function anularDevolucion(devolucionId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerCorreccion(form),
    "admin_anular_devolucion",
    (d) => ({ p_devolucion: devolucionId, p_motivo: d.motivo, p_clave: d.clave }),
    "Devolución anulada.",
    rutasDinero,
  );
}
