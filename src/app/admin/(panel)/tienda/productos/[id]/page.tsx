import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../../modules/cuenta/sesion";
import { tiposFotoAceptados } from "../../../../../../modules/fotos/reglas";
import { centavosATexto } from "../../../../../../modules/finanzas/cobros/validacion";
import {
  ajustarExistencias,
  archivarProducto,
  archivarVariante,
  crearVariante,
  editarProducto,
  editarVariante,
  guardarImagenProducto,
} from "../../../../../../modules/tienda/acciones";
import { disponibles, movimientosInventario, obtenerProducto } from "../../../../../../modules/tienda/datos";
import { textoMovimientoInventario } from "../../../../../../modules/tienda/textos";
import { formatUsd } from "../../../../../../shared/format-usd";

export const metadata: Metadata = { title: "Producto | Administración Leones FC" };

export default async function ProductoAdminPage({ params, searchParams }: PageProps<"/admin/tienda/productos/[id]">) {
  const { id } = await params;
  const { creado } = await searchParams;
  const { supabase } = await exigirAdministrador(`/admin/tienda/productos/${id}`);
  if (!esUuid(id)) notFound();
  const producto = await obtenerProducto(supabase, id);
  if (!producto) notFound();
  const ids = producto.variantes.map((v) => v.id);
  const [disponible, movimientos] = await Promise.all([disponibles(supabase, ids), movimientosInventario(supabase, ids)]);
  const archivado = producto.archivado_en !== null;

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/tienda">
        Volver a la tienda
      </Link>
      <h1>{producto.nombre}</h1>
      {creado ? (
        <p className="admin-lead" role="status">
          Producto creado. Agrega sus variantes con precio y existencias.
        </p>
      ) : null}
      {archivado ? <p className="admin-lead">Archivado: no aparece en la tienda de las familias.</p> : null}

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="datos-titulo">
          <h2 id="datos-titulo">Datos</h2>
          {producto.imagen_ruta ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="tienda-imagen tienda-imagen-ficha" src={`/tienda/imagen/${producto.id}`} alt={`Imagen de ${producto.nombre}`} width={240} height={320} />
          ) : null}
          <FormularioAccion accion={editarProducto.bind(null, producto.id)} boton="Guardar" enviando="Guardando…" etiqueta="Datos del producto">
            <div className="field">
              <label htmlFor="producto-nombre">Nombre</label>
              <input id="producto-nombre" name="nombre" maxLength={120} required defaultValue={producto.nombre} />
            </div>
            <div className="field">
              <label htmlFor="producto-descripcion">Descripción (opcional)</label>
              <textarea id="producto-descripcion" name="descripcion" maxLength={600} rows={3} defaultValue={producto.descripcion ?? ""} />
            </div>
          </FormularioAccion>
          <FormularioAccion
            accion={guardarImagenProducto.bind(null, producto.id)}
            boton={producto.imagen_ruta ? "Cambiar imagen" : "Subir imagen"}
            enviando="Subiendo…"
            variante="secundario"
            etiqueta="Imagen del producto"
            className="tienda-bloque"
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
            className="tienda-bloque"
          />
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="variantes-titulo">
          <h2 id="variantes-titulo">Variantes y existencias</h2>
          <p className="admin-fact">
            Las existencias son las unidades que hay en la oficina; lo disponible es lo que queda sin reservar. Si cambias un precio, los pedidos ya confirmados mantienen el anterior.
          </p>
          {producto.variantes.length === 0 ? <p className="empty-note">Sin variantes todavía.</p> : null}
          {producto.variantes.map((v) => {
            const variantArchivada = v.archivado_en !== null;
            return (
              <article key={v.id} className="tienda-variante" aria-labelledby={`variante-${v.id}`}>
                <h3 id={`variante-${v.id}`}>
                  {v.nombre} · {formatUsd(v.precio_centavos)}
                  {variantArchivada ? " · archivada" : ""}
                </h3>
                <p className="admin-fact">
                  Existencias <strong>{v.existencias}</strong> · disponible <strong>{disponible.get(v.id) ?? 0}</strong>
                </p>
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
                        <label htmlFor={`precio-${v.id}`}>Precio en USD</label>
                        <input id={`precio-${v.id}`} name="precio" inputMode="decimal" required defaultValue={centavosATexto(v.precio_centavos)} />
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
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </article>
            );
          })}
          <h3>Nueva variante</h3>
          <FormularioAccion accion={crearVariante.bind(null, producto.id)} boton="Agregar variante" enviando="Agregando…" etiqueta="Nueva variante" limpiarAlGuardar>
            <div className="field-pair">
              <div className="field">
                <label htmlFor="variante-nombre">Talla o presentación</label>
                <input id="variante-nombre" name="nombre" maxLength={80} required autoComplete="off" />
              </div>
              <div className="field">
                <label htmlFor="variante-precio">Precio en USD</label>
                <input id="variante-precio" name="precio" inputMode="decimal" required autoComplete="off" />
              </div>
            </div>
            <div className="field">
              <label htmlFor="variante-existencias">Existencias iniciales</label>
              <input id="variante-existencias" name="existencias" type="number" min={0} max={100000} required defaultValue={0} />
            </div>
          </FormularioAccion>
        </section>
      </div>
    </main>
  );
}
