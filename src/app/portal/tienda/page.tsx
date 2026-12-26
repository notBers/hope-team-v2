import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { filtrarCatalogo, marcasDe, ordenes, textoDisponible } from "../../../modules/tienda/catalogo";
import { leerCatalogo } from "../../../modules/tienda/lectura-catalogo";
import { EnlaceCarrito } from "../../../modules/tienda/ui/enlace-carrito";
import { FotoProducto } from "../../../modules/tienda/ui/marcador";
import { formatMxn } from "../../../shared/format-mxn";
import { construirRuta, leerBusqueda, valor } from "../../../shared/listados";

export const metadata: Metadata = { title: "Tienda" };

export default async function TiendaFamiliaPage({ searchParams }: PageProps<"/portal/tienda">) {
  const { supabase, user } = await exigirSesionFamiliar("/portal/tienda");
  const p = await searchParams;
  const { catalogo, categorias } = await leerCatalogo(supabase);
  const marcas = marcasDe(catalogo);
  const filtro = {
    q: leerBusqueda(valor(p, "q")),
    categoria: categorias.find((c) => c.id === valor(p, "categoria"))?.id ?? null,
    marca: marcas.find((m) => m === valor(p, "marca")) ?? null,
    orden: ordenes.find((o) => o.valor === valor(p, "orden"))?.valor ?? "novedades",
  };
  const visibles = filtrarCatalogo(catalogo, filtro);
  const conProductos = categorias.filter((c) => catalogo.some((x) => x.categoriaId === c.id));
  const ruta = (categoria: string | null) =>
    construirRuta("/portal/tienda", { categoria, q: filtro.q, marca: filtro.marca, orden: filtro.orden === "novedades" ? null : filtro.orden });
  // La portada destaca la prenda del equipo con existencias; si no hay, lo primero con foto.
  const conFoto = catalogo.filter((x) => x.conFoto && x.existencia !== "agotado");
  const portada = conFoto.find((x) => x.marca === "Hope Team" && x.categoria === "Ropa") ?? conFoto[0];
  const filtrando = !!(filtro.q || filtro.categoria || filtro.marca);

  return (
    <main className="shell admin-page tnd">
      <div className="encabezado">
        <h1>Tienda</h1>
        <div className="encabezado-acciones">
          <Link className="secondary-action admin-button" href="/portal/tienda/pedidos">
            Mis pedidos
          </Link>
          <EnlaceCarrito cuenta={user.id} />
        </div>
      </div>

      {catalogo.length === 0 ? (
        <div className="vacio">
          <h2>Aún no hay productos a la venta</h2>
          <p>Cuando el taller publique productos los verás aquí.</p>
        </div>
      ) : (
        <>
          {portada && !filtrando ? (
            <Link className="tnd-portada" href={`/portal/tienda/producto/${portada.id}`}>
              <FotoProducto id={portada.id} nombre={portada.nombre} categoria={portada.categoria} conFoto grande />
              <span className="tnd-portada-texto">
                <strong>{portada.nombre}</strong>
                <span>{portada.descripcion}</span>
                <span className="cifra">
                  {portada.variosPrecios ? "Desde " : ""}
                  {formatMxn(portada.desde)}
                </span>
              </span>
            </Link>
          ) : null}
          <nav className="admin-tabs" aria-label="Categorías">
            <Link href={ruta(null)} aria-current={!filtro.categoria ? "page" : undefined}>
              Todo
            </Link>
            {conProductos.map((c) => (
              <Link key={c.id} href={ruta(c.id)} aria-current={filtro.categoria === c.id ? "page" : undefined}>
                {c.nombre}
              </Link>
            ))}
          </nav>
          <Form className="tnd-filtros" action="/portal/tienda" role="search" key={JSON.stringify(filtro)}>
            {filtro.categoria ? <input type="hidden" name="categoria" value={filtro.categoria} /> : null}
            <div className="field tnd-filtro-texto">
              <label htmlFor="tnd-q">Buscar</label>
              <input id="tnd-q" name="q" type="search" defaultValue={filtro.q} maxLength={80} autoComplete="off" />
            </div>
            {marcas.length > 0 ? (
              <div className="field">
                <label htmlFor="tnd-marca">Marca</label>
                <select id="tnd-marca" name="marca" defaultValue={filtro.marca ?? ""}>
                  <option value="">Todas</option>
                  {marcas.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="field">
              <label htmlFor="tnd-orden">Orden</label>
              <select id="tnd-orden" name="orden" defaultValue={filtro.orden}>
                {ordenes.map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.texto}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="secondary-action admin-button">
              Aplicar
            </button>
          </Form>
          <p className="list-summary" role="status">
            {visibles.length} {visibles.length === 1 ? "producto" : "productos"}
            {filtrando ? (
              <>
                {" · "}
                <Link className="enlace" href="/portal/tienda">
                  Quitar filtros
                </Link>
              </>
            ) : null}
          </p>
          {visibles.length === 0 ? (
            <div className="vacio">
              <h2>Nada coincide</h2>
              <p>Prueba con otra palabra, marca o categoría.</p>
            </div>
          ) : (
            <ul className="tnd-cuadricula" aria-label="Productos">
              {visibles.map((x) => (
                <li key={x.id} data-existencia={x.existencia}>
                  <Link href={`/portal/tienda/producto/${x.id}`}>
                    <FotoProducto id={x.id} nombre={x.nombre} categoria={x.categoria} conFoto={x.conFoto} />
                    {x.marca ? <span className="tnd-marca">{x.marca}</span> : null}
                    <strong className="tnd-nombre">{x.nombre}</strong>
                    <span className="tnd-precio">
                      {x.variosPrecios ? "Desde " : ""}
                      {formatMxn(x.desde)}
                    </span>
                    {x.existencia !== "disponible" ? (
                      <span className="estado-tag" data-tono={x.existencia === "agotado" ? "peligro" : "alerta"}>
                        {textoDisponible(x.disponible)}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
