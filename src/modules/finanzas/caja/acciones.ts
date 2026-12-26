"use server";

import { revalidatePath } from "next/cache";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { esUuid, mensajeDeError, type Resultado } from "../../academia/admin/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { hoyEnMexicoIso } from "../planes/vigencia";
import { leerCorreccionMovimiento, leerCuenta, leerMovimiento, leerPagoEnCuenta } from "./validacion";

// Cada acción valida el formulario y llama a una función de la base con la
// sesión de quien la usa. La base verifica el rol, bloquea filas, registra el
// cambio y usa la clave de operación del formulario para no duplicar nada.

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

const rutasCaja = ["/admin/caja-bancos", "/admin/reportes"];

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
  if (fallo) return error(mensajeDeError(fallo));
  for (const ruta of [...rutasCaja, ...rutas]) revalidatePath(ruta, ruta.includes("[") ? "page" : undefined);
  return { ok, vez: Date.now() };
}

export async function crearCuenta(_previo: EstadoFormulario, form: FormData) {
  const area = form.get("p_area");
  if (!esUuid(area)) return error("Recarga la página y vuelve a intentarlo.");
  return ejecutar(leerCuenta(form), "admin_crear_cuenta_financiera", (d) => ({ p_nombre: d.nombre, p_tipo: d.tipo, p_area: area }), "Cuenta creada.", []);
}

export async function archivarCuenta(cuentaId: string, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar({ datos: cuentaId }, "admin_archivar_cuenta_financiera", (id) => ({ p_cuenta: id }), "Cuenta archivada.", []);
}

export async function restaurarCuenta(cuentaId: string, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar({ datos: cuentaId }, "admin_restaurar_cuenta_financiera", (id) => ({ p_cuenta: id }), "Cuenta restaurada.", []);
}

export async function registrarMovimiento(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerMovimiento(form, hoyEnMexicoIso()),
    "admin_registrar_movimiento",
    (d) => ({
      p_cuenta: d.cuentaId,
      p_tipo: d.tipo,
      p_fecha: d.fecha,
      p_concepto: d.concepto,
      p_referencia: d.referencia,
      p_importe_centavos: d.centavos,
      p_clave: d.clave,
    }),
    "Movimiento registrado.",
    [],
  );
}


export async function registrarPagoEnCuenta(fechaPago: string, _previo: EstadoFormulario, form: FormData) {
  const leido = leerPagoEnCuenta(form, hoyEnMexicoIso(), fechaPago);
  return ejecutar(
    leido,
    "admin_registrar_pago_en_cuenta",
    (d) => ({ p_pago: d.pagoId, p_cuenta: d.cuentaId, p_fecha: d.fecha, p_clave: d.clave }),
    "Pago registrado en la cuenta.",
    ["/admin/pagos/[id]"],
  );
}

export async function corregirMovimiento(movimientoId: string, esPago: boolean, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerCorreccionMovimiento(form, hoyEnMexicoIso(), esPago),
    "admin_corregir_movimiento",
    (d) => ({
      p_movimiento: movimientoId,
      p_motivo: d.motivo,
      p_reemplazar: d.reemplazar,
      p_cuenta: d.reemplazar ? d.cuentaId : null,
      p_tipo: d.reemplazar ? d.tipo : null,
      p_fecha: d.reemplazar ? d.fecha : null,
      p_concepto: d.reemplazar ? d.concepto : null,
      p_referencia: d.reemplazar ? d.referencia : null,
      p_importe_centavos: d.reemplazar ? d.centavos : null,
      p_clave: d.clave,
    }),
    "Corrección registrada. El movimiento original se conserva.",
    ["/admin/caja-bancos/movimientos/[id]", "/admin/pagos/[id]"],
  );
}
