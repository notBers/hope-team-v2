"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { esUuid, limpiarTexto, mensajeDeError } from "../academia/admin/validacion";
import { procesarFoto } from "../fotos/imagen";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { createSupabaseServerClient } from "../../shared/supabase/server";
import { bucketTienda, leerAjuste, leerCarrito, leerClaveTienda, leerDiasReserva, leerProducto, leerVariante } from "./validacion";

// Acciones de la tienda con la sesión de quien las usa. La base comprueba el
// rol o la cuenta, bloquea filas, registra el cambio y es idempotente
// con la clave de cada formulario.

function error(mensaje: string): EstadoFormulario {
  return { error: mensaje, vez: Date.now() };
}

function ok(mensaje: string): EstadoFormulario {
  return { ok: mensaje, vez: Date.now() };
}

function revalidarTienda(productoId?: string) {
  revalidatePath("/admin/tienda");
  if (productoId) revalidatePath(`/admin/tienda/productos/${productoId}`);
  revalidatePath("/portal/tienda", "layout");
}

// ─── Administración ────────────────────────────────────────────────────────

export async function crearProducto(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const leido = leerProducto(form);
  if ("error" in leido) return error(leido.error);
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("admin_guardar_producto", { p_id: null, p_nombre: leido.datos.nombre, p_descripcion: leido.datos.descripcion, p_marca: leido.datos.marca, p_categoria: leido.datos.categoria });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda();
  redirect(`/admin/tienda/productos/${data as string}?creado=1`);
}

export async function editarProducto(productoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(productoId)) return error("El producto no es válido.");
  const leido = leerProducto(form);
  if ("error" in leido) return error(leido.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_guardar_producto", { p_id: productoId, p_nombre: leido.datos.nombre, p_descripcion: leido.datos.descripcion, p_marca: leido.datos.marca, p_categoria: leido.datos.categoria });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda(productoId);
  return ok("Producto guardado.");
}

export async function archivarProducto(productoId: string, archivar: boolean): Promise<EstadoFormulario> {
  if (!esUuid(productoId)) return error("El producto no es válido.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_archivar_producto", { p_id: productoId, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda(productoId);
  return ok(archivar ? "Producto archivado. Ya no aparece en la tienda." : "Producto restaurado.");
}

export async function guardarImagenProducto(productoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(productoId)) return error("El producto no es válido.");
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return error("Tu sesión terminó. Vuelve a ingresar.");
  const procesada = await procesarFoto(form.get("imagen"), null);
  if ("error" in procesada) return error(procesada.error.replace(/foto/g, "imagen").replace(/Foto/g, "Imagen"));

  const bucket = createPrivilegedSupabaseClient().storage.from(bucketTienda);
  const ruta = `productos/${productoId}/${randomUUID()}.jpg`;
  const subida = await bucket.upload(ruta, procesada.foto.bytes, { contentType: "image/jpeg", upsert: false });
  if (subida.error) return error("No se pudo guardar la imagen. Inténtalo de nuevo.");
  const { data: anterior, error: fallo } = await supabase.rpc("admin_guardar_imagen_producto", { p_id: productoId, p_ruta: ruta });
  if (fallo) {
    if (["P0001", "42501"].includes(fallo.code)) await bucket.remove([ruta]);
    return error(mensajeDeError(fallo));
  }
  if (typeof anterior === "string") await bucket.remove([anterior]);
  revalidarTienda(productoId);
  return ok("Imagen guardada.");
}

export async function crearVariante(productoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(productoId)) return error("El producto no es válido.");
  const leido = leerVariante(form, true);
  if ("error" in leido) return error(leido.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_guardar_variante", {
    p_id: null,
    p_producto: productoId,
    p_nombre: leido.datos.nombre,
    p_precio_centavos: leido.datos.precio,
    p_existencias: leido.datos.existencias,
    p_sku: leido.datos.sku,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda(productoId);
  return ok("Variante creada.");
}

export async function editarVariante(varianteId: string, productoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(varianteId) || !esUuid(productoId)) return error("La variante no es válida.");
  const leido = leerVariante(form, false);
  if ("error" in leido) return error(leido.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_guardar_variante", {
    p_id: varianteId,
    p_producto: productoId,
    p_nombre: leido.datos.nombre,
    p_precio_centavos: leido.datos.precio,
    p_existencias: null,
    p_sku: leido.datos.sku ?? "",
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda(productoId);
  return ok("Variante guardada. El precio nuevo vale para los pedidos siguientes.");
}

export async function archivarVariante(varianteId: string, productoId: string, archivar: boolean): Promise<EstadoFormulario> {
  if (!esUuid(varianteId) || !esUuid(productoId)) return error("La variante no es válida.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_archivar_variante", { p_id: varianteId, p_archivar: archivar });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda(productoId);
  return ok(archivar ? "Variante archivada." : "Variante restaurada.");
}

export async function fijarMinimo(varianteId: string, productoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(varianteId) || !esUuid(productoId)) return error("La variante no es válida.");
  const minimo = Number(limpiarTexto(form.get("minimo")));
  if (limpiarTexto(form.get("minimo")) === "" || !Number.isInteger(minimo) || minimo < 0 || minimo > 1000) return error("El mínimo va de 0 a 1000 piezas.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_fijar_minimo_variante", { p_variante: varianteId, p_minimo: minimo });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda(productoId);
  return ok("Mínimo guardado.");
}

export async function guardarCategoria(id: string | null, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (id !== null && !esUuid(id)) return error("La categoría no es válida.");
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "" || nombre.length > 60) return error("Escribe un nombre de hasta 60 caracteres.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_guardar_categoria_producto", { p_id: id, p_nombre: nombre, p_orden: null });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda();
  return ok("Categoría guardada.");
}

export async function archivarCategoria(id: string): Promise<EstadoFormulario> {
  if (!esUuid(id)) return error("La categoría no es válida.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_archivar_categoria_producto", { p_id: id, p_archivar: true });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda();
  return ok("Categoría archivada.");
}

export async function ajustarExistencias(varianteId: string, productoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(varianteId) || !esUuid(productoId)) return error("La variante no es válida.");
  const leido = leerAjuste(form);
  if ("error" in leido) return error(leido.error);
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("admin_ajustar_existencias", {
    p_variante: varianteId,
    p_cantidad: leido.datos.cantidad,
    p_motivo: leido.datos.motivo,
    p_clave: leido.datos.clave,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda(productoId);
  return ok(`Existencias ajustadas: quedan ${data as number}.`);
}

export async function configurarTienda(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const dias = leerDiasReserva(form);
  if ("error" in dias) return error(dias.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_configurar_tienda", { p_dias_reserva: dias.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidarTienda();
  return ok(`Las reservas nuevas duran ${dias.datos} ${dias.datos === 1 ? "día" : "días"}.`);
}

export async function liberarReservasVencidas(): Promise<EstadoFormulario> {
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("admin_vencer_reservas");
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/admin/tienda/pedidos");
  const n = data as number;
  return ok(n === 0 ? "No había reservas vencidas." : n === 1 ? "Se liberó 1 reserva vencida." : `Se liberaron ${n} reservas vencidas.`);
}

export async function entregarPedido(pedidoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(pedidoId)) return error("El pedido no es válido.");
  const clave = leerClaveTienda(form);
  if ("error" in clave) return error(clave.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_entregar_pedido", { p_pedido: pedidoId, p_clave: clave.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(`/admin/tienda/pedidos/${pedidoId}`);
  revalidatePath("/admin/tienda/pedidos");
  return ok("Pedido entregado. Las existencias se descontaron.");
}

export async function cancelarPedidoAdmin(pedidoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(pedidoId)) return error("El pedido no es válido.");
  const clave = leerClaveTienda(form);
  if ("error" in clave) return error(clave.error);
  const motivo = limpiarTexto(form.get("motivo"));
  if (motivo === "") return error("Escribe el motivo de la cancelación.");
  if (motivo.length > 300) return error("Usa como máximo 300 caracteres en el motivo.");
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("admin_cancelar_pedido", { p_pedido: pedidoId, p_motivo: motivo, p_clave: clave.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(`/admin/tienda/pedidos/${pedidoId}`);
  revalidatePath("/admin/tienda/pedidos");
  return ok("Pedido cancelado. El saldo aplicado quedó como saldo a favor de la cuenta y la reserva se liberó.");
}

// ─── Familia ───────────────────────────────────────────────────────────────

export async function confirmarPedido(_previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const clave = leerClaveTienda(form);
  if ("error" in clave) return error(clave.error);
  const familia = form.get("familia");
  if (!esUuid(familia)) return error("Elige la cuenta.");
  const lineas = leerCarrito(String(form.get("carrito") ?? ""));
  if (!lineas) return error("El pedido no es válido. Vuelve a la tienda.");
  const total = Number(form.get("total"));
  if (!Number.isInteger(total) || total <= 0) return error("El pedido no es válido. Vuelve a la tienda.");
  const supabase = await createSupabaseServerClient();
  const { data, error: fallo } = await supabase.rpc("familia_confirmar_pedido", {
    p_familia: familia,
    p_lineas: lineas,
    p_total_centavos: total,
    p_clave: clave.datos,
  });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath("/portal/tienda");
  revalidatePath("/portal/pagos");
  redirect(`/portal/tienda/pedidos/${(data as { pedido_id: string }).pedido_id}?confirmado=1`);
}

export async function cancelarPedidoFamilia(pedidoId: string, _previo: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  if (!esUuid(pedidoId)) return error("El pedido no es válido.");
  const clave = leerClaveTienda(form);
  if ("error" in clave) return error(clave.error);
  const supabase = await createSupabaseServerClient();
  const { error: fallo } = await supabase.rpc("familia_cancelar_pedido", { p_pedido: pedidoId, p_clave: clave.datos });
  if (fallo) return error(mensajeDeError(fallo));
  revalidatePath(`/portal/tienda/pedidos/${pedidoId}`);
  revalidatePath("/portal/tienda");
  revalidatePath("/portal/pagos");
  return ok("Pedido cancelado. Lo que se había aplicado de tu saldo vuelve a quedar a favor.");
}
