import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { exigirArea } from "../../../../modules/areas/areas";
import { archivarCategoria, guardarCategoria, configurarTienda, crearProducto } from "../../../../modules/tienda/acciones";
import { diasReserva, disponibles, listarCategorias, listarProductos } from "../../../../modules/tienda/datos";
import { CamposProducto } from "../../../../modules/tienda/ui/campos-producto";
import { FotoProducto } from "../../../../modules/tienda/ui/marcador";
import { PestanasTienda } from "../../../../modules/tienda/ui/pestanas-admin";
import { formatMxn } from "../../../../shared/format-mxn";
import { leerBusqueda, normalizarBusqueda, valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Productos e inventario" };

export default async function TiendaAdminPage({ searchParams }: PageProps<"/admin/tienda">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/tienda", "tienda");
  const p = await searchParams;
  const q = leerBusqueda(valor(p, "q"));
  const [productos, categorias, dias] = await Promise.all([listarProductos(supabase, { archivados: true }), listarCategorias(supabase), diasReserva(supabase)]);
  const disponible = await disponibles(
    supabase,
    productos.flatMap((x) => x.variantes.filter((v) => v.archivado_en === null).map((v) => v.id)),
  );
  const categoria = categorias.find((c) => c.id === valor(p, "categoria"))?.id ?? null;
  const nombreCategoria = new Map(categorias.map((c) => [c.id, c.nombre]));
  const activos = productos.filter((x) => x.archivado_en === null);
  const archivados = productos.filter((x) => x.archivado_en !== null);
  const palabras = normalizarBusqueda(q).split(" ").filter(Boolean);
  const visibles = activos.filter((x) => {
    const texto = normalizarBusqueda([x.nombre, x.marca, ...x.variantes.map((v) => v.sku)].filter(Boolean).join(" "));
    return (!categoria || x.categoria_id === categoria) && palabras.every((w) => texto.includes(w));
  });
  const bajos = activos.flatMap((x) =>
    x.variantes.filter((v) => v.archivado_en === null && (disponible.get(v.id) ?? 0) <= v.minimo).map((v) => ({ producto: x, v, quedan: disponible.get(v.id) ?? 0 })),
  );

  return (
    <main className="shell admin-page tnd">
      <h1>Productos e inventario</h1>
      <PestanasTienda actual="/admin/tienda" />
      {bajos.length > 0 ? (
        <p className="aviso-alerta">
          {bajos.length === 1 ? "1 variante está en su mínimo o por debajo." : `${bajos.length} variantes están en su mínimo o por debajo.`}{" "}
          <Link className="enlace" href="/admin/tienda/inventario">
            Ver inventario
          </Link>
        </p>
      ) : null}

      <Form className="tnd-filtros" action="/admin/tienda" role="search" key={`${q}|${categoria}`}>
        <div className="field tnd-filtro-texto">
          <label htmlFor="tnd-q">Buscar por nombre, marca o SKU</label>
          <input id="tnd-q" name="q" type="search" defaultValue={q} maxLength={80} autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="tnd-categoria">Categoría</label>
          <select id="tnd-categoria" name="categoria" defaultValue={categoria ?? ""}>
            <option value="">Todas</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="secondary-action admin-button">
          Buscar
        </button>
      </Form>

      {visibles.length === 0 ? (
        <p className="empty-note">{activos.length === 0 ? "Todavía no hay productos." : "Ningún producto coincide."}</p>
      ) : (
        <table className="admin-table" aria-label="Productos">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Foto</span>
              </th>
              <th scope="col">Producto</th>
              <th scope="col">Categoría</th>
              <th scope="col">Variantes</th>
              <th scope="col" className="importe">
                Disponibles
              </th>
              <th scope="col" className="importe">
                Desde
              </th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((x) => {
              const variantes = x.variantes.filter((v) => v.archivado_en === null);
              return (
                <tr key={x.id}>
                  <td className="tnd-miniatura">
                    <FotoProducto id={x.id} nombre={x.nombre} categoria={nombreCategoria.get(x.categoria_id ?? "") ?? null} conFoto={x.imagen_ruta !== null} />
                  </td>
                  <th scope="row">
                    <Link href={`/admin/tienda/productos/${x.id}`}>{x.nombre}</Link>
                    {x.marca ? <span className="tnd-marca"> · {x.marca}</span> : null}
                  </th>
                  <td data-etiqueta="Categoría">{nombreCategoria.get(x.categoria_id ?? "") ?? "Sin categoría"}</td>
                  <td data-etiqueta="Variantes">{variantes.length || "Sin variantes"}</td>
                  <td data-etiqueta="Disponibles" className="importe">
                    {variantes.reduce((t, v) => t + (disponible.get(v.id) ?? 0), 0)}
                  </td>
                  <td data-etiqueta="Desde" className="importe">
                    {variantes.length ? formatMxn(Math.min(...variantes.map((v) => v.precio_centavos))) : "Sin precio"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {archivados.length > 0 ? (
        <details>
          <summary>Archivados ({archivados.length})</summary>
          <ul className="admin-history" aria-label="Productos archivados">
            {archivados.map((x) => (
              <li key={x.id}>
                <Link href={`/admin/tienda/productos/${x.id}`}>{x.nombre}</Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {puedeGestionar ? (
        <div className="admin-sections">
          <section className="admin-card" aria-labelledby="nuevo-producto-titulo">
            <h2 id="nuevo-producto-titulo">Nuevo producto</h2>
            <FormularioAccion accion={crearProducto} boton="Crear producto" enviando="Creando…" etiqueta="Nuevo producto">
              <CamposProducto categorias={categorias} />
              <p className="field-help">Después agregas variantes con SKU, precio y existencias.</p>
            </FormularioAccion>
          </section>
          <section className="admin-card" aria-labelledby="categorias-titulo">
            <h2 id="categorias-titulo">Categorías</h2>
            {categorias.map((c) => (
              <details key={c.id} className="admin-details">
                <summary>{c.nombre}</summary>
                <FormularioAccion accion={guardarCategoria.bind(null, c.id)} boton="Guardar" enviando="Guardando…" etiqueta={`Editar ${c.nombre}`}>
                  <div className="field">
                    <label htmlFor={`cat-${c.id}`}>Nombre</label>
                    <input id={`cat-${c.id}`} name="nombre" maxLength={60} required defaultValue={c.nombre} />
                  </div>
                </FormularioAccion>
                <FormularioAccion accion={archivarCategoria.bind(null, c.id)} boton="Archivar" enviando="Archivando…" variante="secundario" etiqueta={`Archivar ${c.nombre}`} />
              </details>
            ))}
            <FormularioAccion accion={guardarCategoria.bind(null, null)} boton="Agregar categoría" enviando="Agregando…" variante="secundario" etiqueta="Nueva categoría" limpiarAlGuardar>
              <div className="field">
                <label htmlFor="cat-nueva">Nueva categoría</label>
                <input id="cat-nueva" name="nombre" maxLength={60} required />
              </div>
            </FormularioAccion>
          </section>
          <section className="admin-card" aria-labelledby="reserva-titulo">
            <h2 id="reserva-titulo">Configuración</h2>
            <p className="admin-fact">Un pedido sin pagar completo se cancela al vencer su reserva y lo que ya se pagó vuelve como saldo a favor.</p>
            <FormularioAccion accion={configurarTienda} boton="Guardar" enviando="Guardando…" variante="secundario" etiqueta="Duración de la reserva">
              <div className="field">
                <label htmlFor="reserva-dias">Días de reserva</label>
                <input id="reserva-dias" name="dias" type="number" min={1} max={30} required defaultValue={dias} />
              </div>
            </FormularioAccion>
          </section>
        </div>
      ) : null}
    </main>
  );
}
