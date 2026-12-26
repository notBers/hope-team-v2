import type { SupabaseClient } from "@supabase/supabase-js";
import type { CoincidenciaPago, MotivoCoincidencia } from "./coincidencias";
import type { ModoPropuesta } from "./propuestas";
import type { Destino } from "./reparto";
import { neto, type BeneficioCopia, type EstadoPago, type MedioPago, type OrigenAplicacion, type OrigenCargo } from "./saldos";
import type { Medio } from "./validacion";

// Lecturas con la sesión de quien consulta: RLS devuelve a la familia solo los
// cargos de sus alumnos vigentes y los pagos de su cuenta, y a la
// administración todo.

export type Cargo = {
  id: string;
  // Solo los de academia son de un alumno; el resto pertenece a la cuenta.
  origen: OrigenCargo;
  area_id: string;
  voucher_id: string | null;
  alumno_id: string | null;
  familia_id: string | null;
  pedido_id: string | null;
  asignacion_id: string | null;
  plan_nombre: string;
  periodo_desde: string;
  periodo_hasta: string;
  vence_el: string;
  tarifa_centavos: number | null;
  beneficios: BeneficioCopia[];
  modo: "calculado" | "manual";
  motivo_importe: string | null;
  importe_centavos: number;
  emitido_en: string;
  anulado_en: string | null;
  motivo_anulacion: string | null;
  aplicado: number;
};

export type Pago = {
  id: string;
  familia_id: string;
  familia: string;
  area_id: string;
  origen: "familia" | "administracion";
  medio: MedioPago;
  importe_declarado_centavos: number;
  importe_centavos: number | null;
  fecha_pago: string;
  referencia: string | null;
  estado: EstadoPago;
  observacion: string | null;
  nombre_original: string | null;
  registrado_en: string;
  revisado_en: string | null;
  recibo_numero: number | null;
  anulado_en: string | null;
  motivo_anulacion: string | null;
  aplicado: number;
  // Devoluciones de dinero vigentes de este pago.
  devuelto: number;
};

export type Aplicacion = {
  id: string;
  cargo_id: string;
  importe_centavos: number;
  corrige_id: string | null;
  motivo: string | null;
  origen: OrigenAplicacion;
  creado_en: string;
  cargo: { origen: OrigenCargo; plan_nombre: string; periodo_desde: string; periodo_hasta: string; alumno: { nombres: string; apellidos: string } | null } | null;
};

export type PlanFamilia = {
  alumno_id: string;
  plan: string;
  periodicidad: "mensual" | "semanal" | "unica" | "sin_confirmar";
  vigente_desde: string;
  vigente_hasta: string | null;
  tarifa_centavos: number | null;
  area_id: string;
  tipo: "mensualidad" | "servicio";
  en_pausa_hasta: string | null;
};

const columnasCargo =
  "id, area_id, voucher_id, origen, alumno_id, familia_id, pedido_id, asignacion_id, plan_nombre, periodo_desde, periodo_hasta, vence_el, tarifa_centavos, beneficios, modo, motivo_importe, importe_centavos, emitido_en, anulado_en, motivo_anulacion, aplicaciones_pago(importe_centavos)";
const columnasPago =
  "id, area_id, familia_id, origen, medio, importe_declarado_centavos, importe_centavos, fecha_pago, referencia, estado, observacion, nombre_original, registrado_en, revisado_en, recibo_numero, anulado_en, motivo_anulacion, familia:familias!pagos_familia_id_fkey(nombre), aplicaciones_pago(importe_centavos), devoluciones(importe_centavos, anulada_en)";

type CargoFila = Omit<Cargo, "aplicado"> & { aplicaciones_pago: { importe_centavos: number }[] };
type PagoFila = Omit<Pago, "aplicado" | "familia" | "devuelto"> & {
  familia: { nombre: string } | null;
  aplicaciones_pago: { importe_centavos: number }[];
  devoluciones: { importe_centavos: number; anulada_en: string | null }[];
};

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

function aCargo({ aplicaciones_pago, ...cargo }: CargoFila): Cargo {
  return { ...cargo, aplicado: neto(aplicaciones_pago) };
}

function aPago({ aplicaciones_pago, familia, devoluciones, ...pago }: PagoFila): Pago {
  return { ...pago, familia: familia?.nombre ?? "", aplicado: neto(aplicaciones_pago), devuelto: neto(devoluciones.filter((d) => d.anulada_en === null)) };
}

export async function listarCargos(
  supabase: SupabaseClient,
  filtro: { alumnoId?: string; alumnoIds?: string[]; tiendaDeFamilia?: string } = {},
): Promise<Cargo[]> {
  let consulta = supabase.from("cargos").select(columnasCargo);
  if (filtro.alumnoId) consulta = consulta.eq("alumno_id", filtro.alumnoId);
  if (filtro.alumnoIds) consulta = consulta.in("alumno_id", filtro.alumnoIds);
  if (filtro.tiendaDeFamilia) consulta = consulta.eq("origen", "tienda").eq("familia_id", filtro.tiendaDeFamilia);
  const { data, error } = await consulta
    .order("periodo_desde", { ascending: false })
    .order("emitido_en", { ascending: false })
    .overrideTypes<CargoFila[], { merge: false }>();
  if (error) fallo("los cargos", error);
  return data.map(aCargo);
}

export async function listarPagos(supabase: SupabaseClient, filtro: { estado?: EstadoPago; familiaId?: string } = {}): Promise<Pago[]> {
  let consulta = supabase.from("pagos").select(columnasPago);
  if (filtro.estado) consulta = consulta.eq("estado", filtro.estado);
  if (filtro.familiaId) consulta = consulta.eq("familia_id", filtro.familiaId);
  const { data, error } = await consulta
    .order("registrado_en", { ascending: filtro.estado === "en_revision" })
    .overrideTypes<PagoFila[], { merge: false }>();
  if (error) fallo("los pagos", error);
  return data.map(aPago);
}

export async function obtenerPago(supabase: SupabaseClient, id: string): Promise<(Pago & { aplicaciones: Aplicacion[] }) | null> {
  const { data, error } = await supabase
    .from("pagos")
    .select(
      `${columnasPago}, movimientos:aplicaciones_pago(id, cargo_id, importe_centavos, corrige_id, motivo, origen, creado_en, cargo:cargos(origen, plan_nombre, periodo_desde, periodo_hasta, alumno:alumnos!cargos_alumno_id_fkey(nombres, apellidos)))`,
    )
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<PagoFila & { movimientos: Aplicacion[] }, { merge: false }>();
  if (error) fallo("el pago", error);
  if (!data) return null;
  const { movimientos, ...fila } = data;
  return { ...aPago(fila), aplicaciones: [...movimientos].sort((a, b) => a.creado_en.localeCompare(b.creado_en)) };
}

export async function listarPlanesFamilia(supabase: SupabaseClient): Promise<PlanFamilia[]> {
  const { data, error } = await supabase.rpc("familia_planes");
  if (error) fallo("los planes", error);
  return (data ?? []) as PlanFamilia[];
}

export async function listarFamiliasPropias(supabase: SupabaseClient): Promise<{ id: string; nombre: string }[]> {
  const { data, error } = await supabase.from("familias").select("id, nombre").is("archivado_en", null).order("nombre");
  if (error) fallo("las cuentas", error);
  return data;
}

// Alumnos con vínculo vigente con una familia, para aplicar sus pagos.
export async function alumnosDeFamilia(supabase: SupabaseClient, familiaId: string): Promise<{ id: string; nombre: string }[]> {
  const { data, error } = await supabase
    .from("familia_alumnos")
    .select("alumno:alumnos(id, nombres, apellidos), vigente_desde, revocado_en")
    .eq("familia_id", familiaId)
    .overrideTypes<{ alumno: { id: string; nombres: string; apellidos: string } | null; vigente_desde: string; revocado_en: string | null }[], { merge: false }>();
  if (error) fallo("los alumnos de la cuenta", error);
  const ahora = Date.now();
  return data
    .filter((v) => v.alumno && Date.parse(v.vigente_desde) <= ahora && (v.revocado_en === null || Date.parse(v.revocado_en) > ahora))
    .map((v) => ({ id: v.alumno!.id, nombre: `${v.alumno!.nombres} ${v.alumno!.apellidos}` }));
}

// ─── Conciliación (T020) ──────────────────────────────────────────────────

export type ConfirmacionPago = { motivo: string; coincide_con: string[]; confirmado_en: string };

// Motivo interno con el que la administración confirmó que el pago es distinto
// de otros parecidos. Solo la administración lo lee (RLS).
export async function obtenerConfirmacion(supabase: SupabaseClient, pagoId: string): Promise<ConfirmacionPago | null> {
  const { data, error } = await supabase
    .from("pagos_confirmaciones")
    .select("motivo, coincide_con, confirmado_en")
    .eq("pago_id", pagoId)
    .maybeSingle()
    .overrideTypes<ConfirmacionPago, { merge: false }>();
  if (error) fallo("la confirmación del pago", error);
  return data;
}

export type PosibleDuplicado = {
  pago_id: string;
  coincide_con: string;
  motivo: MotivoCoincidencia;
  confirmado: boolean;
  familia_id: string;
  familia: string;
  medio: "transferencia" | "efectivo";
  importe_centavos: number;
  fecha_pago: string;
  referencia: string | null;
  estado: "en_revision" | "validado";
  recibo_numero: number | null;
  otro_fecha_pago: string;
  otro_referencia: string | null;
  otro_estado: "en_revision" | "validado";
  otro_recibo_numero: number | null;
};

// Informe de solo lectura: cada par de pagos vigentes que coinciden, con su
// estado de confirmación. No modifica nada.
export async function listarPosiblesDuplicados(supabase: SupabaseClient, areaId?: string): Promise<PosibleDuplicado[]> {
  const pares: PosibleDuplicado[] = [];
  for (;;) {
    const { data, error } = await supabase.rpc("admin_posibles_duplicados", { p_area: areaId ?? null })
      .order("familia").order("familia_id").order("pago_id").order("coincide_con")
      .range(pares.length, pares.length + 499);
    if (error) fallo("los posibles pagos repetidos", error);
    pares.push(...data as PosibleDuplicado[]);
    if (data.length < 500) return pares;
  }
}

// ─── Anulación y saldo a favor (T021) ─────────────────────────────────────

export type EfectosAnulacion = {
  aplicaciones: {
    id: string;
    cargo_id: string;
    importe_centavos: number;
    origen: OrigenAplicacion;
    alumno: string;
    plan: string;
    periodo_desde: string;
    periodo_hasta: string;
    cargo_pendiente_despues: number;
  }[];
  reabierto_centavos: number;
  caja: { movimiento_id: string; cuenta_id: string; cuenta: string; archivada: boolean; fecha: string; importe_centavos: number } | null;
  caja_estado: "vigente" | "revertido" | "sin_registrar";
  saldo_a_favor_centavos: number;
};

// Lo que cambiaría al anular el pago, calculado en la base sin modificar nada.
export async function vistaAnulacion(supabase: SupabaseClient, pagoId: string): Promise<EfectosAnulacion> {
  const { data, error } = await supabase.rpc("admin_vista_anulacion_pago", { p_pago: pagoId });
  if (error) fallo("la vista previa de la anulación", error);
  return data as EfectosAnulacion;
}

export type OperacionSaldo = {
  cargo_id: string;
  estado: "aplicado" | "parcial" | "sin_saldo" | "pagado" | "revision";
  aplicado_centavos: number;
  pendiente_centavos: number;
  motivo: string | null;
  creado_en: string;
};

// Último intento de aplicar saldo a cada cargo. Solo la administración lo lee.
export async function ultimasOperacionesSaldo(supabase: SupabaseClient, cargoIds: string[]): Promise<Map<string, OperacionSaldo>> {
  const resultado = new Map<string, OperacionSaldo>();
  if (cargoIds.length === 0) return resultado;
  const { data, error } = await supabase
    .from("operaciones_saldo")
    .select("cargo_id, estado, aplicado_centavos, pendiente_centavos, motivo, creado_en")
    .in("cargo_id", cargoIds)
    .order("creado_en", { ascending: false })
    .overrideTypes<OperacionSaldo[], { merge: false }>();
  if (error) fallo("el saldo aplicado a los cargos", error);
  for (const fila of data) if (!resultado.has(fila.cargo_id)) resultado.set(fila.cargo_id, fila);
  return resultado;
}

// ─── Historial de pagos (T022) ────────────────────────────────────────────

export type HistorialPagos = { filas: Pago[]; total: number; importe: number };

// Una página de una bandeja filtrada en la base, con el total y el importe de
// todo lo que cumple el filtro.
export async function historialPagos(
  supabase: SupabaseClient,
  filtro: { estado: EstadoPago; q: string; familia: string | null; medio: MedioPago | null; desde: string | null; hasta: string | null; area?: string },
  pagina: number,
  tamano: number,
): Promise<HistorialPagos> {
  const { data, error } = await supabase.rpc("admin_historial_pagos", {
    p_estado: filtro.estado,
    p_texto: filtro.q || null,
    p_familia: filtro.familia,
    p_medio: filtro.medio,
    p_desde: filtro.desde,
    p_hasta: filtro.hasta,
    p_limite: tamano,
    p_desplazamiento: (pagina - 1) * tamano,
    p_area: filtro.area ?? null,
  });
  if (error) fallo("los pagos", error);
  const r = data as { total: number; importe_centavos: number; filas: Pago[] };
  const devueltos = await devueltosPorPago(supabase, r.filas.map((p) => p.id));
  return { filas: r.filas.map((p) => ({ ...p, devuelto: devueltos.get(p.id) ?? 0 })), total: r.total, importe: r.importe_centavos };
}

// ─── Devoluciones de dinero ────────────────────────────────────────────────

export type Devolucion = {
  id: string;
  pago_id: string;
  movimiento_id: string;
  importe_centavos: number;
  fecha: string;
  motivo: string;
  anulada_en: string | null;
  motivo_anulacion: string | null;
};

export async function devolucionesDePago(supabase: SupabaseClient, pagoId: string): Promise<Devolucion[]> {
  const { data, error } = await supabase
    .from("devoluciones")
    .select("id, pago_id, movimiento_id, importe_centavos, fecha, motivo, anulada_en, motivo_anulacion")
    .eq("pago_id", pagoId)
    .order("creado_en")
    .overrideTypes<Devolucion[], { merge: false }>();
  if (error) fallo("las devoluciones", error);
  return data;
}

async function devueltosPorPago(supabase: SupabaseClient, pagoIds: string[]): Promise<Map<string, number>> {
  const total = new Map<string, number>();
  if (pagoIds.length === 0) return total;
  const { data, error } = await supabase.from("devoluciones").select("pago_id, importe_centavos").in("pago_id", pagoIds).is("anulada_en", null);
  if (error) fallo("las devoluciones", error);
  for (const d of data as { pago_id: string; importe_centavos: number }[]) total.set(d.pago_id, (total.get(d.pago_id) ?? 0) + d.importe_centavos);
  return total;
}

// ─── Historiales de lectura con cursor (D032) ──────────────────────────────
export type Tramo<T> = { filas: T[]; total: number; anios: number[]; mas: boolean; tope: boolean };

type CursorConsulta = { fecha: string; id: string } | null;

// Cargos con saldo (abiertos, del más antiguo) o ya resueltos (pagados o
// anulados, del más reciente). RLS limita a la familia a sus alumnos vigentes.
export async function historialCargos(
  supabase: SupabaseClient,
  filtro: { alumno?: string | null; tiendaFamilia?: string; abiertos: boolean; anio?: number | null; hasta?: CursorConsulta; extra?: number; area?: string | null },
): Promise<Tramo<Cargo>> {
  const { data, error } = await supabase.rpc("historial_cargos", {
    p_alumno: filtro.alumno ?? null,
    p_abiertos: filtro.abiertos,
    p_tienda_familia: filtro.tiendaFamilia ?? null,
    p_anio: filtro.anio ?? null,
    p_hasta: filtro.hasta?.fecha ?? null,
    p_hasta_id: filtro.hasta?.id ?? null,
    p_extra: filtro.extra ?? 20,
    p_area: filtro.area ?? null,
  });
  if (error) fallo("los cargos", error);
  return data as Tramo<Cargo>;
}

// Pagos validados o anulados, del más reciente al más antiguo, con el importe
// validado del filtro completo.
export async function historialPagosCuenta(
  supabase: SupabaseClient,
  filtro: { familia?: string | null; anio?: number | null; hasta?: CursorConsulta; extra?: number; area?: string | null },
): Promise<Tramo<Pago> & { importe_validado_centavos: number }> {
  const { data, error } = await supabase.rpc("historial_pagos_cuenta", {
    p_familia: filtro.familia ?? null,
    p_anio: filtro.anio ?? null,
    p_hasta: filtro.hasta?.fecha ?? null,
    p_hasta_id: filtro.hasta?.id ?? null,
    p_extra: filtro.extra ?? 20,
    p_area: filtro.area ?? null,
  });
  if (error) fallo("los pagos", error);
  return data as Tramo<Pago> & { importe_validado_centavos: number };
}

// Pagos que esperan revisión o una corrección: pocos y siempre completos.
export async function pagosSinResolver(supabase: SupabaseClient): Promise<Pago[]> {
  const pagos: Pago[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from("pagos")
      .select(columnasPago)
      .in("estado", ["en_revision", "observado"])
      .order("registrado_en", { ascending: false })
      .order("id", { ascending: false })
      .range(pagos.length, pagos.length + 499)
      .overrideTypes<PagoFila[], { merge: false }>();
    if (error) fallo("los pagos", error);
    pagos.push(...data.map(aPago));
    if (data.length < 500) return pagos;
  }
}

// ─── T027, PR B: lecturas del reparto ───────────────────────────────────────

export type CuentaPagable = {
  familia: { id: string; nombre: string };
  credito_centavos: number;
  en_revision_centavos: number;
  cargos: Destino[];
};

export type AreaPagable = { id: string; clave: string; nombre: string; responsable: string; instrucciones_pago: string | null };
export type CuentaDeArea = CuentaPagable & { area: AreaPagable };

// Lo que la cuenta puede pagar hoy en cada área. La base comprueba que quien
// consulta la representa. Las áreas nunca se suman.
export async function destinosFamilia(supabase: SupabaseClient, familiaId: string): Promise<CuentaDeArea[]> {
  const { data, error } = await supabase.rpc("familia_destinos_pago", { p_familia: familiaId });
  if (error) fallo("los cargos por pagar", error);
  return (data ?? []) as CuentaDeArea[];
}

export type ResumenArea = {
  area_id: string;
  clave: string;
  nombre: string;
  responsable: string;
  pendiente_centavos: number;
  vencido_centavos: number;
  a_favor_centavos: number;
  en_revision_centavos: number;
  cargos: number;
  proximo_vencimiento: string | null;
};

export async function cuentasPorArea(supabase: SupabaseClient, familiaId: string): Promise<ResumenArea[]> {
  const { data, error } = await supabase.rpc("cuentas_por_area", { p_familia: familiaId });
  if (error) fallo("tu cuenta", error);
  return (data ?? []) as ResumenArea[];
}

export type VistaCobro = {
  familia: { id: string; nombre: string };
  credito_centavos: number;
  en_revision_centavos: number;
  asiento_pendiente_permitido: boolean;
  cargos: Destino[];
  pago: {
    id: string;
    estado: EstadoPago;
    origen: "familia" | "administracion";
    medio: Medio;
    fecha_pago: string;
    referencia: string | null;
    declarado_centavos: number;
    recibido_centavos: number | null;
  } | null;
  propuesta: {
    id: string;
    modo: ModoPropuesta;
    credito_centavos: number;
    por_asignar_centavos: number;
    sustituye_pago_id: string | null;
    enviada_en: string;
  } | null;
  coincidencias: CoincidenciaPago[];
};

// Una sola lectura para revisar un comprobante, registrar un pago de oficina o
// aplicar saldo. Los valores de cada cargo son los que se devuelven al confirmar.
export async function vistaCobro(supabase: SupabaseClient, familiaId: string | null, pagoId: string | null = null, areaId?: string): Promise<VistaCobro> {
  const { data, error } = await supabase.rpc("admin_vista_cobro", { p_familia: familiaId, p_pago: pagoId, p_area: areaId ?? null });
  if (error) fallo("la cuenta", error);
  return data as VistaCobro;
}

export type ResultadoPago = {
  pago_id: string;
  estado: EstadoPago;
  recibo_numero: number | null;
  declarado_centavos: number;
  recibido_centavos: number | null;
  modo: ModoPropuesta | null;
  credito_pedido_centavos: number | null;
  credito_aprobado_centavos: number | null;
  vinculado_a_recibo: number | null;
  explicaciones: { tipo: string; texto: string; fecha: string }[];
  lineas: {
    cargo_id: string | null;
    concepto: string | null;
    origen?: OrigenCargo | null;
    alumno?: string | null;
    periodo_desde?: string | null;
    periodo_hasta?: string | null;
    pedido_centavos: number | null;
    aprobado_centavos: number;
  }[];
};

// Lo pedido frente a lo aprobado. Sin notas internas ni datos de otras familias.
export async function resultadosPagos(supabase: SupabaseClient, pagoIds: string[]): Promise<Map<string, ResultadoPago>> {
  const leidos = await Promise.all(
    pagoIds.map(async (id) => {
      const { data, error } = await supabase.rpc("resultado_pago", { p_pago: id });
      if (error) fallo("el resultado del pago", error);
      return data as ResultadoPago;
    }),
  );
  return new Map(leidos.map((r) => [r.pago_id, r]));
}

// ─── Cobros globales y cuenta familiar (T027, PR C) ────────────────────────
export type FilaCobro = {
  cargo_id: string;
  area_id: string;
  voucher_id: string | null;
  origen: OrigenCargo;
  concepto: string;
  periodo_desde: string;
  periodo_hasta: string;
  vence_el: string;
  dias_vencido: number;
  importe_centavos: number;
  aplicado_centavos: number;
  pendiente_centavos: number;
  anulado: boolean;
  alumno_id: string | null;
  alumno: string | null;
  alumno_archivado: boolean;
  pedido_id: string | null;
  pedido_numero: number | null;
  familias: { id: string; nombre: string }[];
  en_revision_centavos: number;
};

export type Cobros = { hoy: string; total: number; pendiente_centavos: number; vencido_centavos: number; filas: FilaCobro[] };

// Una consulta de servidor por página; los totales cubren todo el filtro.
export async function listarCobros(
  supabase: SupabaseClient,
  filtro: { q?: string; familia?: string | null; vencidos?: boolean; parciales?: boolean; origen?: OrigenCargo | null; saldados?: boolean; area?: string },
  pagina: number,
  tamano: number,
): Promise<Cobros> {
  const { data, error } = await supabase.rpc("admin_cobros", {
    p_texto: filtro.q || null,
    p_familia: filtro.familia ?? null,
    p_vencidos: filtro.vencidos ?? false,
    p_parciales: filtro.parciales ?? false,
    p_origen: filtro.origen ?? null,
    p_saldados: filtro.saldados ?? false,
    p_limite: tamano,
    p_desplazamiento: (pagina - 1) * tamano,
    p_area: filtro.area ?? null,
  });
  if (error) fallo("los cobros", error);
  return data as Cobros;
}

export type ResumenCuenta = {
  familia: { id: string; nombre: string };
  credito_centavos: number;
  en_revision_centavos: number;
  en_revision: number;
  observados: number;
  pedidos_abiertos: number;
  alumnos: { id: string; nombre: string; compartido: boolean }[];
};

export async function resumenCuenta(supabase: SupabaseClient, familia: string, areaId?: string): Promise<ResumenCuenta | null> {
  const { data, error } = await supabase.rpc("admin_cuenta_familia", { p_familia: familia, p_area: areaId ?? null });
  if (error?.code === "P0001") return null;
  if (error) fallo("la cuenta", error);
  return data as ResumenCuenta;
}

export type PedidoCuenta = {
  id: string;
  numero: number;
  total_centavos: number;
  estado: "confirmado" | "entregado" | "cancelado";
  reserva: string;
  reserva_vence_en: string;
  confirmado_en: string;
};

// Pedidos de la familia, del más reciente. RLS de administración.
export async function pedidosCuenta(supabase: SupabaseClient, familia: string, pagina: number, tamano: number, areaId: string): Promise<{ filas: PedidoCuenta[]; total: number }> {
  const desde = (pagina - 1) * tamano;
  const { data, error, count } = await supabase
    .from("pedidos")
    .select("id, numero, total_centavos, estado, reserva, reserva_vence_en, confirmado_en", { count: "exact" })
    .eq("familia_id", familia)
    .eq("area_id", areaId)
    .order("confirmado_en", { ascending: false })
    .order("id", { ascending: false })
    .range(desde, desde + tamano - 1);
  if (error && error.code !== "PGRST103") fallo("los pedidos", error);
  return { filas: (data ?? []) as PedidoCuenta[], total: count ?? 0 };
}
