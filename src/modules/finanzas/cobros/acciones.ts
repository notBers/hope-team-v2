"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { mensajeDeError, type Resultado } from "../../academia/admin/validacion";
import { leerArchivo, rutaArchivo } from "../../documentos/archivo";
import { codigoCoincidencia, leerCoincidencias } from "./coincidencias";
import { bucketComprobantes } from "./comprobantes";
import { createPrivilegedSupabaseClient } from "../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { leerMotivo } from "../planes/validacion";
import { hoyEnQuito } from "../planes/vigencia";
import { mensajeSaldo, type OperacionSaldoBreve } from "./saldos";
import {
  leerAnulacion,
  leerAplicacion,
  leerClave,
  leerComprobante,
  leerCorreccion,
  leerEmision,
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

const rutasPago = (pagoId: string) => ["/admin/pagos", `/admin/pagos/${pagoId}`, "/familia/pagos"];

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
  revalidatePath("/familia/pagos");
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
  revalidatePath("/familia/pagos");
  revalidatePath("/admin/pagos");
  return { ok: mensajeSaldo("Saldo revisado.", data as OperacionSaldoBreve), vez: Date.now() };
}

export async function anularCargo(cargoId: string, alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerMotivo(form),
    "admin_anular_cargo",
    (motivo) => ({ p_cargo: cargoId, p_motivo: motivo }),
    "Cargo anulado.",
    [`/admin/alumnos/${alumnoId}`, "/familia/pagos"],
  );
}

export async function observarPago(pagoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerObservacion(form),
    "admin_observar_pago",
    (observacion) => ({ p_pago: pagoId, p_observacion: observacion }),
    "Corrección pedida a la familia.",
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

// La familia envía su comprobante. La sesión autoriza el envío; solo el
// servidor que validó el archivo escribe en el bucket y registra el pago.
export async function enviarComprobante(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerComprobante(form, hoyEnQuito());
  if ("error" in leido) return error(leido.error);
  const datos = leido.datos;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return error("Inicia sesión para enviar comprobantes.");
  const { data: permitido } = await supabase.rpc("familia_puede_enviar_pago", { p_familia: datos.familiaId });
  if (permitido !== true) return error("No puedes enviar pagos para esa familia.");

  const archivo = await leerArchivo(form.get("archivo"));
  if ("error" in archivo) return error(archivo.error);
  const { bytes, formato, nombre } = archivo.datos;
  const privado = createPrivilegedSupabaseClient();
  const ruta = rutaArchivo(datos.familiaId, randomUUID(), formato);
  const bucket = privado.storage.from(bucketComprobantes);
  const subida = await bucket.upload(ruta, bytes, { contentType: formato.mime, upsert: false });
  if (subida.error) return error("No se pudo subir el comprobante. Inténtalo de nuevo.");

  const registro = await privado.rpc("familia_registrar_comprobante", {
    p_usuario: user.id,
    p_familia: datos.familiaId,
    p_ruta: ruta,
    p_nombre: nombre,
    p_importe_centavos: datos.centavos,
    p_fecha: datos.fecha,
    p_referencia: datos.referencia,
    p_clave: datos.clave,
    p_huella: createHash("sha256").update(bytes).digest("hex"),
  });
  if (registro.error) {
    // Solo limpiar cuando Postgres confirmó un rechazo. Ante un fallo de red el
    // registro podría haber quedado confirmado.
    if (["P0001", "42501", "23514"].includes(registro.error.code)) await bucket.remove([ruta]);
    return error(mensajeDeError(registro.error));
  }
  const [resultado] = (registro.data ?? []) as { pago_id: string; nuevo: boolean }[];
  // Un reenvío con la misma clave ya estaba registrado: este archivo sobra.
  if (resultado && !resultado.nuevo) await bucket.remove([ruta]);

  revalidatePath("/familia/pagos");
  revalidatePath("/admin/pagos");
  return { ok: "Comprobante recibido. La administración lo revisará antes de aplicarlo.", vez: Date.now() };
}
