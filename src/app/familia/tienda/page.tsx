import type { Metadata } from "next";
import Link from "next/link";
import { FormularioAccion } from "../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { Paginacion, ResumenResultados } from "../../../shared/listado";
import { construirRuta, leerPagina, TAMANO_PAGINA, valor } from "../../../shared/listados";
import { revisarPedido } from "../../../modules/tienda/acciones";
import { disponibles, listarPedidos, listarProductos } from "../../../modules/tienda/datos";
import { textoEstadoPedido, textoPagoPedido } from "../../../modules/tienda/textos";
import { leerCarrito, maximaCantidad } from "../../../modules/tienda/validacion";
import { formatUsd } from "../../../shared/format-usd";

export const metadata: Metadata = { title: "Tienda | Leones FC" };

export default async function TiendaFamiliaPage({ searchParams }: PageProps<"/familia/tienda">) {
  const { supabase } = await exigirSesionFamiliar("/familia/tienda");
  const parametros = await searchParams;
  const pagina = leerPagina(valor(parametros, "pagina"));
  // Al volver desde la revisión se conservan las cantidades elegidas.
  const elegidas = new Map((leerCarrito(valor(parametros, "l")) ?? []).map((l) => [l.variante, l.cantidad]));
  const [productos, pedidos] = await Promise.all([
    listarProductos(supabase),
    listarPedidos(supabase, { desde: (pagina - 1) * TAMANO_PAGINA, tamano: TAMANO_PAGINA }),
  ]);
  const disponible = await disponibles(
    supabase,
    productos.flatMap((p) => p.variantes.filter((v) => v.archivado_en === null).map((v) => v.id)),
  );
  const conVenta = productos.filter((p) => p.variantes.some((v) => v.archivado_en === null));

  return (
    <main className="shell admin-page">
      <h1>Tienda</h1>
      <p className="admin-lead">
        Elige lo que quieres y revisa el pedido antes de confirmarlo. Al confirmarlo te guardamos los productos y usamos primero tu saldo a favor; el resto lo pagas por transferencia desde Pagos.
      </p>

      {conVenta.length === 0 ? (
        <p className="empty-note">La tienda todavía no tiene productos a la venta.</p>
      ) : (
        <FormularioAccion accion={revisarPedido} boton="Revisar pedido" enviando="Abriendo…" etiqueta="Elegir productos">
          <ul className="tienda-catalogo" aria-label="Productos">
            {conVenta.map((p) => (
              <li key={p.id} className="admin-card tienda-producto">
                {p.imagen_ruta ? (
                  // eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso
                  <img className="tienda-imagen" src={`/tienda/imagen/${p.id}`} alt="" width={160} height={160} loading="lazy" />
                ) : null}
                <div className="tienda-producto-texto">
                  <h2>{p.nombre}</h2>
                  {p.descripcion ? <p className="admin-fact">{p.descripcion}</p> : null}
                  <ul className="tienda-variantes" aria-label={`Opciones de ${p.nombre}`}>
                    {p.variantes
                      .filter((v) => v.archivado_en === null)
                      .map((v) => {
                        const quedan = disponible.get(v.id) ?? 0;
                        const campo = `cantidad-${v.id}`;
                        return (
                          <li key={v.id} className="tienda-opcion">
                            <label htmlFor={campo}>
                              <strong>{v.nombre}</strong> {formatUsd(v.precio_centavos)}
                              <span className="field-help">{quedan === 0 ? "Agotado" : quedan === 1 ? "Queda 1" : `Quedan ${quedan}`}</span>
                            </label>
                            <input
                              id={campo}
                              name={campo}
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={Math.min(quedan, maximaCantidad)}
                              defaultValue={elegidas.get(v.id) ?? ""}
                              placeholder="0"
                              disabled={quedan === 0}
                              aria-label={`Cantidad de ${p.nombre} ${v.nombre}`}
                            />
                          </li>
                        );
                      })}
                  </ul>
                </div>
              </li>
            ))}
          </ul>
        </FormularioAccion>
      )}

      <section className="admin-block" aria-labelledby="mis-pedidos-titulo">
        <h2 id="mis-pedidos-titulo" className="section-title">
          Mis pedidos
        </h2>
        {pedidos.total === 0 ? (
          <p className="empty-note">Todavía no hiciste pedidos.</p>
        ) : (
          <>
            <ResumenResultados total={pedidos.total} pagina={pagina} unidad={["pedido", "pedidos"]} />
            <ul className="admin-history" aria-label="Mis pedidos">
              {pedidos.filas.map((p) => (
                <li key={p.id}>
                  <Link className="cargo-concepto" href={`/familia/tienda/pedidos/${p.id}`}>
                    Pedido {p.numero_texto}
                  </Link>
                  <span>
                    {formatearFecha(p.confirmado_en)} · {formatUsd(p.total_centavos)} · {textoEstadoPedido[p.estado]}
                    {p.estado === "confirmado" ? ` · ${textoPagoPedido[p.pago]}` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <Paginacion total={pedidos.total} pagina={pagina} enlace={(p) => construirRuta("/familia/tienda", { pagina: p })} etiqueta="Páginas de pedidos" />
          </>
        )}
      </section>
    </main>
  );
}
