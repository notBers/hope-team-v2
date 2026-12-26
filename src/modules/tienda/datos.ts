import type { SupabaseClient } from "@supabase/supabase-js";

// Lecturas de la tienda con la sesión de quien consulta. RLS limita el
// catálogo a la administración y a quien tiene una cuenta familiar vigente, y
// los pedidos a los de sus cuentas.

export type Variante = {
  id: string;
  producto_id: string;
  nombre: string;
  precio_centavos: number;
  existencias: number;
  archivado_en: string | null;
  sku: string | null;
  minimo: number;
};

export type Producto = {
  id: string;
  nombre: string;
  descripcion: string | null;
  imagen_ruta: string | null;
  archivado_en: string | null;
  variantes: Variante[];
  marca: string | null;
  categoria_id: string | null;
  creado_en: string;
};

export type Categoria = { id: string; nombre: string; orden: number };

export type EstadoPedido = "confirmado" | "entregado" | "cancelado";
export type EstadoReserva = "reservada" | "entregada" | "liberada";
export type EstadoPagoPedido = "pendiente" | "parcial" | "pagado" | "anulado";

export type PedidoResumen = {
  id: string;
  numero: number;
  numero_texto: string;
  familia_id: string;
  area_id: string;
  familia: string;
  estado: EstadoPedido;
  reserva: EstadoReserva;
  reserva_vence_en: string;
  total_centavos: number;
  confirmado_en: string;
  entregado_en: string | null;
  cancelado_en: string | null;
  motivo_cancelacion: string | null;
  cargo_id: string;
  aplicado_centavos: number;
  pendiente_centavos: number;
  pago: EstadoPagoPedido;
  reserva_vigente: boolean;
  revision: string | null;
};

export type LineaPedido = {
  id: string;
  variante_id: string;
  producto_nombre: string;
  variante_nombre: string;
  precio_centavos: number;
  cantidad: number;
  subtotal_centavos: number;
};

export type TipoMovimiento = "alta" | "ajuste" | "reserva" | "liberacion" | "entrega" | "taller" | "devolucion_taller";

export type MovimientoInventario = {
  id: string;
  tipo: TipoMovimiento;
  cantidad: number;
  existencias_despues: number;
  pedido_id: string | null;
  voucher_id: string | null;
  motivo: string | null;
  creado_en: string;
};

export type AplicacionPedido = {
  id: string;
  importe_centavos: number;
  origen: "manual" | "automatica" | "anulacion" | "cancelacion";
  motivo: string | null;
  creado_en: string;
  pago: { id: string; recibo_numero: number | null; estado: string; medio: string } | null;
};

export type VistaPedido = {
  lineas: {
    variante: string;
    producto: string;
    variante_nombre: string;
    precio_centavos: number;
    cantidad: number;
    subtotal_centavos: number;
    disponible: number;
  }[];
  total_centavos: number;
  saldo_a_favor_centavos: number;
  a_aplicar_centavos: number;
  pendiente_centavos: number;
  dias_reserva: number;
};

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

const columnasProducto =
  "id, nombre, descripcion, imagen_ruta, archivado_en, marca, categoria_id, creado_en, variantes(id, producto_id, nombre, precio_centavos, existencias, archivado_en, sku, minimo)";

export async function listarCategorias(supabase: SupabaseClient): Promise<Categoria[]> {
  const { data, error } = await supabase.from("categorias_producto").select("id, nombre, orden").is("archivada_en", null).order("orden").order("nombre");
  if (error) fallo("las categorías", error);
  return data as Categoria[];
}

export async function listarProductos(supabase: SupabaseClient, { archivados = false } = {}): Promise<Producto[]> {
  let consulta = supabase.from("productos").select(columnasProducto);
  if (!archivados) consulta = consulta.is("archivado_en", null);
  const { data, error } = await consulta.order("nombre").order("id").limit(500);
  if (error) fallo("los productos", error);
  return (data as Producto[]).map((p) => ({ ...p, variantes: [...p.variantes].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")) }));
}

export async function obtenerProducto(supabase: SupabaseClient, id: string): Promise<Producto | null> {
  const { data, error } = await supabase.from("productos").select(columnasProducto).eq("id", id).maybeSingle();
  if (error) fallo("el producto", error);
  if (!data) return null;
  const producto = data as Producto;
  return { ...producto, variantes: [...producto.variantes].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")) };
}

// Unidades disponibles (existencias menos reservas vigentes), calculadas en la base.
export async function disponibles(supabase: SupabaseClient, variantes: string[]): Promise<Map<string, number>> {
  const pares = await Promise.all(
    variantes.map(async (id) => {
      const { data, error } = await supabase.rpc("disponible_variante", { p_variante: id });
      if (error) fallo("la disponibilidad", error);
      return [id, (data as number | null) ?? 0] as const;
    }),
  );
  return new Map(pares);
}

export async function movimientosInventario(supabase: SupabaseClient, variantes: string[]): Promise<Map<string, MovimientoInventario[]>> {
  if (variantes.length === 0) return new Map();
  const { data, error } = await supabase
    .from("inventario_movimientos")
    .select("id, variante_id, tipo, cantidad, existencias_despues, pedido_id, voucher_id, motivo, creado_en")
    .in("variante_id", variantes)
    .order("creado_en", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (error) fallo("el inventario", error);
  const mapa = new Map<string, MovimientoInventario[]>();
  for (const m of data as (MovimientoInventario & { variante_id: string })[]) {
    const lista = mapa.get(m.variante_id) ?? [];
    if (lista.length < 10) lista.push(m);
    mapa.set(m.variante_id, lista);
  }
  return mapa;
}

export type BandejaPedidos = "por_pagar" | "por_entregar" | "revision" | "entregados" | "cancelados";

export async function listarPedidos(
  supabase: SupabaseClient,
  filtro: { bandeja?: BandejaPedidos; familia?: string; area?: string; desde?: number; tamano?: number } = {},
): Promise<{ filas: PedidoResumen[]; total: number }> {
  let consulta = supabase.from("pedidos_resumen").select("*", { count: "exact" });
  if (filtro.familia) consulta = consulta.eq("familia_id", filtro.familia);
  if (filtro.area) consulta = consulta.eq("area_id", filtro.area);
  switch (filtro.bandeja) {
    case "por_pagar":
      consulta = consulta.eq("estado", "confirmado").neq("pago", "pagado");
      break;
    case "por_entregar":
      consulta = consulta.eq("estado", "confirmado").eq("pago", "pagado");
      break;
    case "revision":
      consulta = consulta.not("revision", "is", null);
      break;
    case "entregados":
      consulta = consulta.eq("estado", "entregado");
      break;
    case "cancelados":
      consulta = consulta.eq("estado", "cancelado");
      break;
  }
  const desde = filtro.desde ?? 0;
  const tamano = filtro.tamano ?? 25;
  const { data, error, count } = await consulta
    .order("confirmado_en", { ascending: false })
    .order("id", { ascending: false })
    .range(desde, desde + tamano - 1);
  if (error) fallo("los pedidos", error);
  return { filas: data as PedidoResumen[], total: count ?? 0 };
}

export async function obtenerPedido(
  supabase: SupabaseClient,
  id: string,
): Promise<(PedidoResumen & { lineas: LineaPedido[]; aplicaciones: AplicacionPedido[] }) | null> {
  const { data, error } = await supabase.from("pedidos_resumen").select("*").eq("id", id).maybeSingle();
  if (error) fallo("el pedido", error);
  if (!data) return null;
  const pedido = data as PedidoResumen;
  const [lineas, aplicaciones] = await Promise.all([
    supabase.from("pedido_lineas").select("id, variante_id, producto_nombre, variante_nombre, precio_centavos, cantidad, subtotal_centavos").eq("pedido_id", id).order("producto_nombre").order("variante_nombre"),
    supabase
      .from("aplicaciones_pago")
      .select("id, importe_centavos, origen, motivo, creado_en, pago:pagos(id, recibo_numero, estado, medio)")
      .eq("cargo_id", pedido.cargo_id)
      .order("creado_en")
      .order("id"),
  ]);
  if (lineas.error) fallo("las líneas del pedido", lineas.error);
  if (aplicaciones.error) fallo("los pagos del pedido", aplicaciones.error);
  return { ...pedido, lineas: lineas.data as LineaPedido[], aplicaciones: aplicaciones.data as unknown as AplicacionPedido[] };
}

export async function diasReserva(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.from("tienda_configuracion").select("dias_reserva").maybeSingle();
  if (error) fallo("la configuración de la tienda", error);
  return data?.dias_reserva ?? 3;
}

export async function vistaPedido(
  supabase: SupabaseClient,
  familia: string,
  lineas: { variante: string; cantidad: number }[],
): Promise<{ vista: VistaPedido } | { error: { code?: string; message: string } }> {
  const { data, error } = await supabase.rpc("familia_vista_pedido", { p_familia: familia, p_lineas: lineas });
  if (error) return { error };
  return { vista: data as VistaPedido };
}

export type MovimientoConProducto = MovimientoInventario & {
  variante: { nombre: string; sku: string | null; producto: { id: string; nombre: string } };
};

export async function historialInventario(
  supabase: SupabaseClient,
  { tipo, desde = 0, tamano = 25 }: { tipo?: TipoMovimiento | null; desde?: number; tamano?: number },
): Promise<{ filas: MovimientoConProducto[]; total: number }> {
  let consulta = supabase
    .from("inventario_movimientos")
    .select("id, tipo, cantidad, existencias_despues, pedido_id, voucher_id, motivo, creado_en, variante:variantes!inner(nombre, sku, producto:productos!inner(id, nombre))", { count: "exact" });
  if (tipo) consulta = consulta.eq("tipo", tipo);
  const { data, error, count } = await consulta
    .order("creado_en", { ascending: false })
    .order("id", { ascending: false })
    .range(desde, desde + tamano - 1);
  if (error) fallo("el inventario", error);
  return { filas: data as unknown as MovimientoConProducto[], total: count ?? 0 };
}
