"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esUuid, limpiarTexto, mensajeDeError } from "../../academia/admin/validacion";
import { leerRetorno } from "../../academia/admin/listados";
import { leerArchivo } from "../../documentos/archivo";
import { createPrivilegedSupabaseClient } from "../../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import { leerDia } from "../planes/validacion";
import { hoyEnMexicoIso } from "../planes/vigencia";
import { codigoCoincidencia, leerCoincidencias, type CoincidenciaPago } from "./coincidencias";
import { bucketComprobantes } from "./comprobantes";
import { enviarPropuesta } from "./envio-propuesta";
import { codigoCambio, leerCambios, type CambioDestino } from "./propuestas";
import { leerLineas, leerModo, textoOpcional, type LineaEnviada } from "./reparto";
import { leerArea, leerClave, leerComprobante, leerMotivoCoincidencia, leerObservacion, medios, type Medio } from "./validacion";

// Acciones de la PR B de T027: el envío de la familia y las confirmaciones de
// la administración en una sola llamada a la base. Cada respuesta distingue:
// · ok: hecho; resultado trae lo que la base devolvió.
// · cambios (HTM02): algo cambió y no se confirmó nada. La pantalla muestra
//   antes y ahora y pide confirmar de nuevo.
// · coincidencias (HTM01): hay un pago parecido; se reenvía con un motivo.
// · reintentable: no hubo respuesta clara; reenviar la misma clave es seguro.

export type ResultadoCobro = {
  pago_id?: string;
  recibo_numero?: number;
  recibido_centavos?: number;
  aplicado_centavos?: number;
  credito_centavos?: number;
  asiento_pendiente?: boolean;
  movimiento_id?: string;
  repetido?: boolean;
  aplicaciones?: { cargo_id: string; importe_centavos: number; pendiente_despues_centavos: number }[];
};

export type EstadoCobro = {
  vez?: number;
  ok?: string;
  error?: string;
  campo?: string;
  cambios?: CambioDestino[];
  coincidencias?: CoincidenciaPago[];
  reintentable?: boolean;
  resultado?: ResultadoCobro;
  pagoId?: string;
  siguiente?: string | null;
};

const ahora = () => Date.now();
const fallo = (error: string, campo?: string): EstadoCobro => ({ error, campo, vez: ahora() });

type ErrorBase = { code?: string; message: string; details?: string | null };

function deBase(error: ErrorBase): EstadoCobro {
  if (error.code === codigoCambio) return { error: error.message, cambios: leerCambios(error.details), vez: ahora() };
  if (error.code === codigoCoincidencia) return { error: error.message, coincidencias: leerCoincidencias(error.details), vez: ahora() };
  if (error.code === "P0001" || error.code === "42501") return fallo(mensajeDeError(error));
  // Sin código de la base: la respuesta se perdió o falló algo intermedio.
  return {
    error: "No pudimos confirmar si se guardó. Vuelve a pulsar el botón: no se registrará dos veces.",
    reintentable: true,
    vez: ahora(),
  };
}

function revalidar(rutas: string[]) {
  for (const r of rutas) revalidatePath(r, r.includes("[") ? "page" : undefined);
}

const rutasCobro = ["/admin/pagos", "/admin/pagos/[id]", "/portal/pagos", "/admin/caja-bancos", "/admin/reportes", "/admin/alumnos/[id]", "/admin/familias/[id]", "/admin/familias/[id]/cuenta", "/admin/pagos/cobros"];

// Centavos enteros escritos por la propia pantalla en un campo oculto.
function centavosOcultos(valor: FormDataEntryValue | null, que: string): { datos: number } | { error: string } {
  const n = Number(valor);
  return Number.isSafeInteger(n) && n >= 0 ? { datos: n } : { error: `Revisa ${que}.` };
}

// ─── Cuenta que paga ────────────────────────────────────────────────────────────────

// Envía el comprobante con su propuesta. El archivo se sube con el cliente
// privilegiado solo después de comprobar la sesión y el permiso, como en T006.
export async function enviarPago(_previo: EstadoCobro, form: FormData): Promise<EstadoCobro> {
  const comprobante = leerComprobante(form, hoyEnMexicoIso());
  if ("error" in comprobante) return fallo(comprobante.error, comprobante.campo);
  const d = comprobante.datos;
  const modo = leerModo(form.get("modo"));
  if ("error" in modo) return fallo(modo.error, "modo");
  const lineas = leerLineas(form.get("lineas"), { conVista: false });
  if ("error" in lineas) return fallo(lineas.error);
  const credito = centavosOcultos(form.get("credito"), "el saldo a favor");
  if ("error" in credito) return fallo(credito.error);
  const sustituye = limpiarTexto(form.get("sustituye"));
  if (sustituye !== "" && !esUuid(sustituye)) return fallo("El comprobante que corriges no es válido. Recarga la página.");

  const asignado = lineas.datos.reduce((s, l) => s + l.importe_centavos, 0);
  if (modo.datos === "cargos" && lineas.datos.length === 0) return fallo("Marca al menos un cargo o elige otra opción.", "modo");
  if (modo.datos !== "cargos" && lineas.datos.length > 0) return fallo("Un saldo a favor o una ayuda no llevan cargos marcados.");
  if (modo.datos === "cargos" && asignado + credito.datos !== d.centavos) {
    return fallo("Lo repartido no coincide con lo que transferiste. Ajusta los importes o deja la diferencia a favor.");
  }

  const area = leerArea(form);
  if ("error" in area) return fallo(area.error);

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fallo("Tu sesión terminó. Vuelve a entrar para enviar el comprobante.");
  const { data: permitido } = await supabase.rpc("familia_puede_enviar_pago", { p_familia: d.familiaId });
  if (permitido !== true) return fallo("No puedes enviar pagos de esa cuenta.");
  const archivo = await leerArchivo(form.get("archivo"));
  if ("error" in archivo) return fallo(archivo.error, "archivo");

  const privado = createPrivilegedSupabaseClient();
  const bucket = privado.storage.from(bucketComprobantes);
  const resultado = await enviarPropuesta(
    {
      subir: (ruta, bytes, mime) => bucket.upload(ruta, bytes, { contentType: mime, upsert: false }),
      registrar: async (args) => await privado.rpc("familia_enviar_comprobante", args),
    },
    {
      usuarioId: user.id,
      familiaId: d.familiaId,
      centavos: d.centavos,
      fecha: d.fecha,
      referencia: d.referencia,
      modo: modo.datos,
      creditoCentavos: modo.datos === "anticipo" ? d.centavos : modo.datos === "ayuda" ? 0 : credito.datos,
      lineas: lineas.datos.map((l) => ({ cargoId: l.cargo_id, centavos: l.importe_centavos })),
      sustituye: sustituye || null,
      clave: d.clave,
      areaId: area.datos,
    },
    archivo.datos,
  );
  if (!resultado.ok) {
    return { error: resultado.mensaje, cambios: resultado.cambios, reintentable: resultado.reintentable, vez: ahora() };
  }
  revalidar(["/portal/pagos", "/portal/plan", "/admin/pagos", "/portal/tienda/pedidos/[id]"]);
  return {
    ok: resultado.nuevo
      ? "Comprobante enviado. La administración lo revisará; verás el resultado en Pagos."
      : "Este comprobante ya estaba enviado. No se registró otra vez.",
    pagoId: resultado.pagoId,
    vez: ahora(),
  };
}

// ─── Administración ─────────────────────────────────────────────────────────

type Reparto = {
  recibido: number;
  credito: number;
  lineas: LineaEnviada[];
  cuenta: string | null;
  fechaIngreso: string | null;
  sinAsiento: string | null;
  explicacion: string | null;
  nota: string | null;
  motivoCoincidencia: string | null;
  clave: string;
};

function leerReparto(form: FormData, { conAsiento }: { conAsiento: boolean }): { datos: Reparto } | { error: string; campo?: string } {
  const recibido = centavosOcultos(form.get("recibido"), "el importe recibido");
  if ("error" in recibido || recibido.datos === 0) return { error: "Escribe el importe que llegó.", campo: "recibido_texto" };
  const credito = centavosOcultos(form.get("credito"), "el saldo a favor");
  if ("error" in credito) return credito;
  const lineas = leerLineas(form.get("lineas"), { conVista: true });
  if ("error" in lineas) return lineas;
  const asignado = lineas.datos.reduce((s, l) => s + l.importe_centavos, 0);
  if (asignado + credito.datos !== recibido.datos) {
    return { error: "Lo repartido no coincide con lo recibido. Ajusta los importes o el saldo a favor." };
  }
  const explicacion = textoOpcional(form.get("explicacion"), "la explicación");
  if ("error" in explicacion) return { ...explicacion, campo: "explicacion" };
  const nota = textoOpcional(form.get("nota"), "la nota interna");
  if ("error" in nota) return { ...nota, campo: "nota" };
  const motivo = leerMotivoCoincidencia(form);
  if ("error" in motivo) return motivo;
  const clave = leerClave(form);
  if ("error" in clave) return clave;
  let cuenta: string | null = null;
  let fechaIngreso: string | null = null;
  let sinAsiento: string | null = null;
  if (conAsiento) {
    if (form.get("registrar_despues") === "si") {
      const m = textoOpcional(form.get("motivo_sin_asiento"), "el motivo");
      if ("error" in m) return { ...m, campo: "motivo_sin_asiento" };
      if (!m.datos) return { error: "Explica por qué el ingreso se registra después.", campo: "motivo_sin_asiento" };
      sinAsiento = m.datos;
    } else {
      const c = limpiarTexto(form.get("cuenta"));
      if (!esUuid(c)) return { error: "Elige la cuenta donde entró el dinero.", campo: "cuenta" };
      const f = leerDia(form.get("fecha_ingreso"), "la fecha de ingreso");
      if ("error" in f) return { ...f, campo: "fecha_ingreso" };
      if (f.datos > hoyEnMexicoIso()) return { error: "La fecha de ingreso no puede ser futura.", campo: "fecha_ingreso" };
      cuenta = c;
      fechaIngreso = f.datos;
    }
  }
  return {
    datos: {
      recibido: recibido.datos,
      credito: credito.datos,
      lineas: lineas.datos,
      cuenta,
      fechaIngreso,
      sinAsiento,
      explicacion: explicacion.datos,
      nota: nota.datos,
      motivoCoincidencia: motivo.datos,
      clave: clave.datos,
    },
  };
}

// El siguiente comprobante por revisar, para trabajar en serie.
async function siguientePorRevisar(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, actual: string): Promise<string | null> {
  // Solo de la misma área que el comprobante que se acaba de cerrar.
  const { data: pago } = await supabase.from("pagos").select("area_id").eq("id", actual).maybeSingle();
  if (!pago) return null;
  const { data } = await supabase.rpc("admin_historial_pagos", { p_estado: "en_revision", p_limite: 2, p_desplazamiento: 0, p_area: pago.area_id });
  const filas = ((data as { filas?: { id: string }[] } | null)?.filas ?? []).filter((f) => f.id !== actual);
  return filas[0]?.id ?? null;
}

// Valida, aplica y registra el ingreso de un comprobante en una transacción.
export async function cerrarComprobante(pagoId: string, volver: string | null, _previo: EstadoCobro, form: FormData): Promise<EstadoCobro> {
  const leido = leerReparto(form, { conAsiento: true });
  if ("error" in leido) return fallo(leido.error, leido.campo);
  const r = leido.datos;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_cerrar_comprobante", {
    p_pago: pagoId,
    p_recibido_centavos: r.recibido,
    p_credito_centavos: r.credito,
    p_lineas: r.lineas,
    p_cuenta: r.cuenta,
    p_fecha_ingreso: r.fechaIngreso,
    p_motivo_sin_asiento: r.sinAsiento,
    p_explicacion: r.explicacion,
    p_nota: r.nota,
    p_motivo_coincidencia: r.motivoCoincidencia,
    p_clave: r.clave,
  });
  if (error) return deBase(error);
  revalidar(rutasCobro);
  // El formulario deja de existir cuando el pago se valida: el resultado se
  // muestra en la página del pago, con el siguiente comprobante por revisar.
  const siguiente = await siguientePorRevisar(supabase, pagoId);
  redirect(`/admin/pagos/${pagoId}?hecho=comprobante${siguiente ? `&siguiente=${siguiente}` : ""}${conVolver(volver)}`);
}

// Registra un pago recibido en oficina ya repartido.
export async function cobrarEnOficina(familiaId: string, _previo: EstadoCobro, form: FormData): Promise<EstadoCobro> {
  const medio = form.get("medio");
  if (typeof medio !== "string" || !(medios as readonly string[]).includes(medio)) return fallo("Elige cómo se pagó.", "medio");
  const fecha = leerDia(form.get("fecha"), "la fecha del pago");
  if ("error" in fecha) return fallo(fecha.error, "fecha");
  if (fecha.datos > hoyEnMexicoIso()) return fallo("La fecha del pago no puede ser futura.", "fecha");
  const referencia = textoOpcional(form.get("referencia"), "la referencia");
  if ("error" in referencia) return fallo(referencia.error, "referencia");
  const leido = leerReparto(form, { conAsiento: true });
  if ("error" in leido) return fallo(leido.error, leido.campo);
  const r = leido.datos;
  const area = leerArea(form);
  if ("error" in area) return fallo(area.error);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_cobrar", {
    p_area: area.datos,
    p_familia: familiaId,
    p_medio: medio as Medio,
    p_fecha: fecha.datos,
    p_referencia: referencia.datos,
    p_recibido_centavos: r.recibido,
    p_credito_centavos: r.credito,
    p_lineas: r.lineas,
    p_cuenta: r.cuenta,
    p_fecha_ingreso: r.fechaIngreso,
    p_motivo_sin_asiento: r.sinAsiento,
    p_explicacion: r.explicacion,
    p_nota: r.nota,
    p_motivo_coincidencia: r.motivoCoincidencia,
    p_clave: r.clave,
  });
  if (error) return deBase(error);
  revalidar(rutasCobro);
  redirect(`/admin/pagos/${(data as ResultadoCobro).pago_id}?hecho=oficina`);
}

// Aplica saldo a favor ya validado. Sin ingreso ni recibo nuevos.
export async function aplicarCredito(familiaId: string, _previo: EstadoCobro, form: FormData): Promise<EstadoCobro> {
  const disponible = centavosOcultos(form.get("disponible"), "el saldo a favor");
  if ("error" in disponible) return fallo(disponible.error);
  const lineas = leerLineas(form.get("lineas"), { conVista: true });
  if ("error" in lineas) return fallo(lineas.error);
  if (lineas.datos.length === 0) return fallo("Marca al menos un cargo.");
  const nota = textoOpcional(form.get("nota"), "la nota interna");
  if ("error" in nota) return fallo(nota.error, "nota");
  const clave = leerClave(form);
  if ("error" in clave) return fallo(clave.error);
  const area = leerArea(form);
  if ("error" in area) return fallo(area.error);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_aplicar_credito", {
    p_area: area.datos,
    p_familia: familiaId,
    p_disponible_centavos: disponible.datos,
    p_lineas: lineas.datos,
    p_nota: nota.datos,
    p_clave: clave.datos,
  });
  if (error) return deBase(error);
  revalidar(rutasCobro);
  // Si se aplicó todo el saldo, la sección desaparece: el resultado va en la dirección.
  const aplicado = (data as ResultadoCobro).aplicado_centavos ?? lineas.datos.reduce((s, l) => s + l.importe_centavos, 0);
  redirect(`/admin/pagos/cobrar?familia=${familiaId}&hecho=credito&importe=${aplicado}`);
}

// El regreso a la lista de origen (Cobros, una cuenta) sobrevive al cierre.
// Solo se conserva si es un listado conocido; leerRetorno lo vuelve a validar al leerlo.
function conVolver(volver: string | null): string {
  return volver && leerRetorno(volver) ? `&${new URLSearchParams({ volver }).toString()}` : "";
}

// El comprobante es del mismo dinero que ya registró la administración.
export async function vincularComprobante(comprobanteId: string, volver: string | null, _previo: EstadoCobro, form: FormData): Promise<EstadoCobro> {
  const pago = limpiarTexto(form.get("pago"));
  if (!esUuid(pago)) return fallo("Elige el pago registrado en oficina.", "pago");
  const explicacion = textoOpcional(form.get("explicacion"), "la explicación");
  if ("error" in explicacion) return fallo(explicacion.error, "explicacion");
  const nota = textoOpcional(form.get("nota"), "la nota interna");
  if ("error" in nota) return fallo(nota.error, "nota");
  const clave = leerClave(form);
  if ("error" in clave) return fallo(clave.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_vincular_comprobante", {
    p_comprobante: comprobanteId,
    p_pago: pago,
    p_explicacion: explicacion.datos,
    p_nota: nota.datos,
    p_clave: clave.datos,
  });
  if (error) return deBase(error);
  revalidar(rutasCobro);
  const siguiente = await siguientePorRevisar(supabase, comprobanteId);
  redirect(`/admin/pagos/${comprobanteId}?hecho=vinculado${siguiente ? `&siguiente=${siguiente}` : ""}${conVolver(volver)}`);
}

// Devuelve a revisión un comprobante vinculado, por ejemplo tras anular su pago.
export async function reabrirComprobante(comprobanteId: string, _previo: EstadoCobro, form: FormData): Promise<EstadoCobro> {
  const motivo = textoOpcional(form.get("motivo"), "el motivo");
  if ("error" in motivo) return fallo(motivo.error, "motivo");
  if (!motivo.datos) return fallo("Explica por qué vuelve a revisión.", "motivo");
  const clave = leerClave(form);
  if ("error" in clave) return fallo(clave.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_reabrir_comprobante", { p_comprobante: comprobanteId, p_motivo: motivo.datos, p_clave: clave.datos });
  if (error) return deBase(error);
  revalidar(rutasCobro);
  redirect(`/admin/pagos/${comprobanteId}?hecho=reabierto`);
}

// Pedir corrección con el mismo estado que el resto de la revisión.
export async function observarComprobante(pagoId: string, _previo: EstadoCobro, form: FormData): Promise<EstadoCobro> {
  const observacion = leerObservacion(form);
  if ("error" in observacion) return fallo(observacion.error, "observacion");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_observar_pago", { p_pago: pagoId, p_observacion: observacion.datos });
  if (error) return deBase(error);
  revalidar(rutasCobro);
  return { ok: "Corrección pedida a la cuenta.", pagoId, siguiente: await siguientePorRevisar(supabase, pagoId), vez: ahora() };
}
