import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listarFamilias } from "../../../../../modules/academia/admin/datos";
import { exigirArea } from "../../../../../modules/areas/areas";
import { FormularioCargoManual } from "../../../../../modules/finanzas/cobros/cargo-manual";
import { textoOrigenCargo } from "../../../../../modules/finanzas/cobros/saldos";
import { Encabezado } from "../../../../../modules/finanzas/encabezado";
import { hoyEnMexicoIso } from "../../../../../modules/finanzas/planes/vigencia";
import { listarCobros } from "../../../../../modules/finanzas/cobros/datos";
import { filtrandoCobros, leerFiltrosCobros, rutaCobros, type FiltrosCobros } from "../../../../../modules/finanzas/cobros/listado-cobros";
import { PestanasPagos } from "../../../../../modules/finanzas/cobros/pestanas-pagos";
import { TablaCobros } from "../../../../../modules/finanzas/cobros/tabla-cobros";
import { formatMxn } from "../../../../../shared/format-mxn";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../../shared/listado";
import { esConsultaCanonica, TAMANO_PAGINA, totalPaginas } from "../../../../../shared/listados";
import { VolverAFila } from "../../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Por cobrar" };

// Cargos con saldo de todas las cuentas del área, del vencimiento más antiguo. Los
// totales cubren todo el filtro, no solo la página.
export default async function CobrosPage({ searchParams }: PageProps<"/admin/pagos/cobros">) {
  const { supabase, area, puedeGestionar } = await exigirArea("/admin/pagos/cobros");
  const parametros = await searchParams;
  const filtros = leerFiltrosCobros(parametros);
  const actual = rutaCobros(filtros);
  if (!esConsultaCanonica(parametros, actual)) redirect(actual);
  const [cobros, cuentas] = await Promise.all([
    listarCobros(supabase, { ...filtros, area: area.id }, filtros.pagina, TAMANO_PAGINA),
    puedeGestionar ? listarFamilias(supabase) : Promise.resolve([]),
  ]);
  if (cobros.filas.length === 0 && cobros.total > 0) redirect(rutaCobros({ ...filtros, pagina: totalPaginas(cobros.total) }));
  const filtrando = filtrandoCobros(filtros);
  const ruta = (cambios: Partial<FiltrosCobros>) => rutaCobros({ ...filtros, ...cambios });

  return (
    <main className="shell admin-page">
      <Encabezado titulo="Pagos" area={area} />
      <PestanasPagos actual="cobros" />
      {puedeGestionar ? <FormularioCargoManual areaId={area.id} hoy={hoyEnMexicoIso()} cuentas={cuentas.filter((c) => c.archivado_en === null)} /> : null}
      <FormularioBusqueda
        key={actual}
        ruta="/admin/pagos/cobros"
        etiqueta="Buscar por cuenta, alumno o pedido"
        q={filtros.q}
        restablecer={filtrando ? rutaCobros({ q: "", vencidos: false, parciales: false, origen: null, pagina: 1 }) : null}
      >
        <div className="field">
          <label htmlFor="filtro-origen">Origen</label>
          <select id="filtro-origen" name="origen" defaultValue={filtros.origen ?? ""}>
            <option value="">Todos</option>
            {Object.entries(textoOrigenCargo).map(([valor, texto]) => (
              <option key={valor} value={valor}>
                {texto}
              </option>
            ))}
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
            <dd>{formatMxn(cobros.pendiente_centavos)}</dd>
          </div>
          <div>
            <dt>Vencido</dt>
            <dd>{formatMxn(cobros.vencido_centavos)}</dd>
          </div>
        </dl>
      ) : null}
      <ResumenResultados total={cobros.total} pagina={filtros.pagina} unidad={["cargo", "cargos"]} />
      {cobros.filas.length === 0 ? (
        <p className="empty-note">{filtrando ? "Ningún cargo pendiente coincide con la búsqueda." : "No hay cargos pendientes de cobro."}</p>
      ) : (
        <TablaCobros filas={cobros.filas} etiqueta="Cargos por cobrar" regreso={actual} puedeGestionar={puedeGestionar} />
      )}
      <Paginacion pagina={filtros.pagina} total={cobros.total} enlace={(p) => ruta({ pagina: p })} etiqueta="Páginas de cobros" />
      <VolverAFila />
    </main>
  );
}
