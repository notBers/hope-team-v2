import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { listarCobros } from "../../../../../modules/finanzas/cobros/datos";
import { filtrandoCobros, leerFiltrosCobros, rutaCobros, type FiltrosCobros } from "../../../../../modules/finanzas/cobros/listado-cobros";
import { PestanasPagos } from "../../../../../modules/finanzas/cobros/pestanas-pagos";
import { TablaCobros } from "../../../../../modules/finanzas/cobros/tabla-cobros";
import { formatUsd } from "../../../../../shared/format-usd";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { esConsultaCanonica, TAMANO_PAGINA, totalPaginas } from "../../../../../shared/listados";
import { VolverAFila } from "../../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Cobros | Administración Leones FC" };

// Cargos con saldo de todas las familias, del vencimiento más antiguo. Los
// totales cubren todo el filtro, no solo la página.
export default async function CobrosPage({ searchParams }: PageProps<"/admin/pagos/cobros">) {
  const { supabase } = await exigirAdministrador("/admin/pagos/cobros");
  const parametros = await searchParams;
  const filtros = leerFiltrosCobros(parametros);
  const actual = rutaCobros(filtros);
  if (!esConsultaCanonica(parametros, actual)) redirect(actual);
  const cobros = await listarCobros(supabase, filtros, filtros.pagina, TAMANO_PAGINA);
  if (cobros.filas.length === 0 && cobros.total > 0) redirect(rutaCobros({ ...filtros, pagina: totalPaginas(cobros.total) }));
  const filtrando = filtrandoCobros(filtros);
  const ruta = (cambios: Partial<FiltrosCobros>) => rutaCobros({ ...filtros, ...cambios });

  return (
    <main className="shell admin-page">
      <h1>Pagos</h1>
      <p className="admin-lead">Lo que falta cobrar, empezando por lo que venció hace más tiempo. Abre la cuenta de una familia para registrar un pago o aplicar su saldo a favor.</p>
      <PestanasPagos actual="cobros" />
      <FormularioBusqueda
        key={actual}
        ruta="/admin/pagos/cobros"
        etiqueta="Buscar por familia, alumno o pedido"
        q={filtros.q}
        restablecer={filtrando ? rutaCobros({ q: "", vencidos: false, parciales: false, origen: null, pagina: 1 }) : null}
      >
        <div className="field">
          <label htmlFor="filtro-origen">Origen</label>
          <select id="filtro-origen" name="origen" defaultValue={filtros.origen ?? ""}>
            <option value="">Academia y tienda</option>
            <option value="academia">Academia</option>
            <option value="tienda">Tienda</option>
          </select>
        </div>
        <fieldset className="field filtro-marcas">
          <legend>Mostrar solo</legend>
          <label>
            <input type="checkbox" name="vencidos" value="si" defaultChecked={filtros.vencidos} /> Vencidos
          </label>
          <label>
            <input type="checkbox" name="parciales" value="si" defaultChecked={filtros.parciales} /> Con pago parcial
          </label>
        </fieldset>
      </FormularioBusqueda>

      {cobros.total > 0 ? (
        <dl className="balance-summary cobros-totales" aria-label="Totales de la búsqueda">
          <div>
            <dt>Cargos</dt>
            <dd>{cobros.total}</dd>
          </div>
          <div>
            <dt>Pendiente</dt>
            <dd>{formatUsd(cobros.pendiente_centavos)}</dd>
          </div>
          <div>
            <dt>Vencido</dt>
            <dd>{formatUsd(cobros.vencido_centavos)}</dd>
          </div>
        </dl>
      ) : null}
      <ResumenResultados total={cobros.total} pagina={filtros.pagina} unidad={["cargo", "cargos"]} />
      {cobros.filas.length === 0 ? (
        <p className="empty-note">{filtrando ? "Ningún cargo pendiente coincide con la búsqueda." : "No hay cargos pendientes de cobro."}</p>
      ) : (
        <TablaCobros filas={cobros.filas} etiqueta="Cargos por cobrar" regreso={actual} />
      )}
      <Paginacion pagina={filtros.pagina} total={cobros.total} enlace={(p) => ruta({ pagina: p })} etiqueta="Páginas de cobros" />
      <p className="admin-fact">
        Si un alumno está en dos familias, su cargo aparece una sola vez. Los cargos ya pagados o anulados están en la cuenta de cada familia, y los pagos, en{" "}
        <Link href="/admin/pagos?estado=validado">Validados</Link>.
      </p>
      <VolverAFila />
    </main>
  );
}
