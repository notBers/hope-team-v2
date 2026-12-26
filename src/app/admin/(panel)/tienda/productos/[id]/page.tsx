import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../../../modules/areas/areas";
import { tiposFotoAceptados } from "../../../../../../modules/fotos/reglas";
import { centavosATexto } from "../../../../../../modules/finanzas/cobros/validacion";
import { fijarMinimo, ajustarExistencias,
  archivarProducto,
  archivarVariante,
  crearVariante,
  editarProducto,
  editarVariante,
  guardarImagenProducto,
} from "../../../../../../modules/tienda/acciones";
import { disponibles, listarCategorias, movimientosInventario, obtenerProducto } from "../../../../../../modules/tienda/datos";
import { textoMovimientoInventario } from "../../../../../../modules/tienda/textos";
import { CamposProducto } from "../../../../../../modules/tienda/ui/campos-producto";
import { FotoProducto } from "../../../../../../modules/tienda/ui/marcador";
import { formatMxn } from "../../../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Producto" };

export default async function ProductoAdminPage({ params, searchParams }: PageProps<"/admin/tienda/productos/[id]">) {
  const { id } = await params;
  const { creado } = await searchParams;
  const { supabase, puedeGestionar } = await exigirArea(`/admin/tienda/productos/${id}`, "tienda");
  if (!esUuid(id)) notFound();
  const [producto, categorias] = await Promise.all([obtenerProducto(supabase, id), listarCategorias(supabase)]);
  if (!producto) notFound();
  const ids = producto.variantes.map((v) => v.id);
  const [disponible, movimientos] = await Promise.all([disponibles(supabase, ids), movimientosInventario(supabase, ids)]);
  const archivado = producto.archivado_en !== null;

  return (
    <main className="shell admin-page tnd">
      <Link className="back-link" href="/admin/tienda">
        Volver a la tienda
      </Link>
      <h1>{producto.nombre}</h1>
      {creado ? (
        <p className="admin-lead" role="status">
          Producto creado. Agrega sus variantes con precio y existencias.
        </p>
      ) : null}
      {archivado ? <p className="admin-lead">Archivado: no aparece en la tienda.</p> : null}

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="datos-titulo">
          <h2 id="datos-titulo">Datos</h2>
          <div className="tnd-foto-admin">
            <FotoProducto
              id={producto.id}
              nombre={producto.nombre}
              categoria={categorias.find((c) => c.id === producto.categoria_id)?.nombre ?? null}
              conFoto={producto.imagen_ruta !== null}
              grande
            />
          </div>
          {puedeGestionar ? (
            <>
              <FormularioAccion accion={editarProducto.bind(null, producto.id)} boton="Guardar" enviando="Guardando…" etiqueta="Datos del producto">
                <CamposProducto categorias={categorias} producto={producto} />
              </FormularioAccion>
              <FormularioAccion
                accion={guardarImagenProducto.bind(null, producto.id)}
                boton={producto.imagen_ruta ? "Cambiar imagen" : "Subir imagen"}
                enviando="Subiendo…"
                variante="secundario"
                etiqueta="Imagen del producto"
              >
                <div className="field">
                  <label htmlFor="producto-imagen">Imagen (JPG, PNG o WebP, hasta 4 MB)</label>
                  <input id="producto-imagen" name="imagen" type="file" accept={tiposFotoAceptados} required />
                </div>
              </FormularioAccion>
              <FormularioAccion
                accion={archivarProducto.bind(null, producto.id, !archivado)}
                boton={archivado ? "Restaurar producto" : "Archivar producto"}
                enviando="Guardando…"
                variante="secundario"
                etiqueta={archivado ? "Restaurar producto" : "Archivar producto"}
              />
            </>
          ) : (
            <p className="admin-fact">
              {[producto.marca, categorias.find((c) => c.id === producto.categoria_id)?.nombre, producto.descripcion].filter(Boolean).join(" · ") || "Sin más datos."}
            </p>
          )}
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="variantes-titulo">
          <h2 id="variantes-titulo">Variantes y existencias</h2>
          <p className="admin-fact">
            Existencias: piezas en el taller. Disponible: las que no están apartadas. Un precio nuevo no cambia pedidos ya confirmados.
          </p>
          {producto.variantes.length === 0 ? <p className="empty-note">Sin variantes todavía.</p> : null}
          {producto.variantes.map((v) => {
            const variantArchivada = v.archivado_en !== null;
            return (
              <article key={v.id} className="tienda-variante" aria-labelledby={`variante-${v.id}`}>
                <h3 id={`variante-${v.id}`}>
                  {v.nombre} · {formatMxn(v.precio_centavos)}
                  {variantArchivada ? " · archivada" : ""}
                </h3>
                <p className="admin-fact">
                  SKU {v.sku ?? "sin asignar"} · existencias <strong>{v.existencias}</strong> · disponible <strong>{disponible.get(v.id) ?? 0}</strong> · mínimo {v.minimo}
                </p>
                {!variantArchivada && (disponible.get(v.id) ?? 0) <= v.minimo ? (
                  <p className="estado-tag" data-tono="alerta">
                    Inventario bajo
                  </p>
                ) : null}
                {puedeGestionar ? (
                  <>
                <details className="admin-details">
                  <summary>Editar</summary>
                  <FormularioAccion
                    accion={editarVariante.bind(null, v.id, producto.id)}
                    boton="Guardar variante"
                    enviando="Guardando…"
                    etiqueta={`Editar ${v.nombre}`}
                  >
                    <div className="field-pair">
                      <div className="field">
                        <label htmlFor={`nombre-${v.id}`}>Variante</label>
                        <input id={`nombre-${v.id}`} name="nombre" maxLength={80} required defaultValue={v.nombre} />
                      </div>
                      <div className="field">
                        <label htmlFor={`precio-${v.id}`}>Precio en MXN</label>
                        <input id={`precio-${v.id}`} name="precio" inputMode="decimal" required defaultValue={centavosATexto(v.precio_centavos)} />
                      </div>
                      <div className="field">
                        <label htmlFor={`sku-${v.id}`}>SKU</label>
                        <input id={`sku-${v.id}`} name="sku" maxLength={40} autoComplete="off" defaultValue={v.sku ?? ""} />
                      </div>
                    </div>
                  </FormularioAccion>
                  <FormularioAccion
                    accion={archivarVariante.bind(null, v.id, producto.id, !variantArchivada)}
                    boton={variantArchivada ? "Restaurar variante" : "Archivar variante"}
                    enviando="Guardando…"
                    variante="secundario"
                    etiqueta={variantArchivada ? `Restaurar ${v.nombre}` : `Archivar ${v.nombre}`}
                  />
                </details>
                <details className="admin-details">
                  <summary>Aviso de inventario bajo</summary>
                  <FormularioAccion accion={fijarMinimo.bind(null, v.id, producto.id)} boton="Guardar mínimo" enviando="Guardando…" variante="secundario" etiqueta={`Mínimo de ${v.nombre}`}>
                    <div className="field">
                      <label htmlFor={`minimo-${v.id}`}>Avisar cuando queden</label>
                      <input id={`minimo-${v.id}`} name="minimo" type="number" min={0} max={1000} required defaultValue={v.minimo} />
                    </div>
                  </FormularioAccion>
                </details>
                <details className="admin-details">
                  <summary>Ajustar existencias</summary>
                  <FormularioAccion
                    accion={ajustarExistencias.bind(null, v.id, producto.id)}
                    boton="Registrar ajuste"
                    enviando="Registrando…"
                    etiqueta={`Ajustar existencias de ${v.nombre}`}
                    limpiarAlGuardar
                  >
                    <input type="hidden" name="clave" value={randomUUID()} />
                    <div className="field-pair">
                      <div className="field">
                        <label htmlFor={`cantidad-${v.id}`}>Unidades (+ entran, − salen)</label>
                        <input id={`cantidad-${v.id}`} name="cantidad" inputMode="numeric" required autoComplete="off" />
                      </div>
                      <div className="field">
                        <label htmlFor={`motivo-${v.id}`}>Motivo</label>
                        <input id={`motivo-${v.id}`} name="motivo" maxLength={300} required autoComplete="off" />
                      </div>
                    </div>
                  </FormularioAccion>
                </details>
                  </>
                ) : null}
                {(movimientos.get(v.id) ?? []).length > 0 ? (
                  <details className="admin-details">
                    <summary>Movimientos recientes</summary>
                    <ul className="admin-history" aria-label={`Movimientos de ${v.nombre}`}>
                      {(movimientos.get(v.id) ?? []).map((m) => (
                        <li key={m.id}>
                          <strong>
                            {textoMovimientoInventario[m.tipo]} {m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}
                          </strong>
                          <span>
                            {formatearFecha(m.creado_en)} · quedan {m.existencias_despues}
                            {m.motivo ? ` · ${m.motivo}` : ""}
                            {m.pedido_id ? (
                              <>
                                {" · "}
                                <Link href={`/admin/tienda/pedidos/${m.pedido_id}`}>ver pedido</Link>
                              </>
                            ) : null}
                            {m.voucher_id ? (
                              <>
                                {" · "}
                                <Link href={`/admin/taller/${m.voucher_id}`}>ver voucher</Link>
                              </>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </article>
            );
          })}
          {puedeGestionar ? (
            <>
          <h3>Nueva variante</h3>
          <FormularioAccion accion={crearVariante.bind(null, producto.id)} boton="Agregar variante" enviando="Agregando…" etiqueta="Nueva variante" limpiarAlGuardar>
            <div className="field-pair">
              <div className="field">
                <label htmlFor="variante-nombre">Talla o presentación</label>
                <input id="variante-nombre" name="nombre" maxLength={80} required autoComplete="off" />
              </div>
              <div className="field">
                <label htmlFor="variante-precio">Precio en MXN</label>
                <input id="variante-precio" name="precio" inputMode="decimal" required autoComplete="off" />
              </div>
            </div>
            <div className="field">
              <label htmlFor="variante-sku">SKU (opcional)</label>
              <input id="variante-sku" name="sku" maxLength={40} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="variante-existencias">Existencias iniciales</label>
              <input id="variante-existencias" name="existencias" type="number" min={0} max={100000} required defaultValue={0} />
            </div>
          </FormularioAccion>
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}
