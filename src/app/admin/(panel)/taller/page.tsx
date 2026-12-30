import type { Metadata } from "next";
import Link from "next/link";
import { esUuid } from "../../../../modules/academia/admin/validacion";
import { exigirArea } from "../../../../modules/areas/areas";
import { listarMecanicos, vouchersDeExternos, listarVouchers } from "../../../../modules/taller/datos";
import { atrasado, contarGrupo, formatearDiaCorto, grupos, leerGrupo, nombreBici, numeroVoucher, textoEstado, tonoEstado } from "../../../../modules/taller/estados";
import { TramoMini } from "../../../../modules/taller/tramo";
import { hoyEnMexicoIso } from "../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../shared/format-mxn";
import { FormularioBusqueda, Paginacion, ResumenResultados, SelectorFiltro } from "../../../../shared/listado";
import { construirRuta, leerBusqueda, leerPagina, TAMANO_PAGINA, valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Taller" };

export default async function TallerPage({ searchParams }: PageProps<"/admin/taller">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/taller", "taller");
  const p = await searchParams;
  const grupo = leerGrupo(valor(p, "ver"));
  const q = leerBusqueda(valor(p, "q"));
  const pedido = valor(p, "mecanico");
  const mecanico = esUuid(pedido) ? pedido : null;
  const pagina = leerPagina(valor(p, "pagina"));
  const [lista, mecanicos] = await Promise.all([
    listarVouchers(supabase, { grupo, texto: q, mecanico, limite: TAMANO_PAGINA, desplazamiento: (pagina - 1) * TAMANO_PAGINA }),
    listarMecanicos(supabase),
  ]);
  const externos = await vouchersDeExternos(supabase, lista.filas.map((v) => v.id));
  const hoy = hoyEnMexicoIso();
  const ruta = (cambios: Record<string, string | number | null>) =>
    construirRuta("/admin/taller", { ver: grupo === "activos" ? null : grupo, q, mecanico, pagina, ...cambios });
  const filtrado = q !== "" || mecanico !== null;

  return (
    <main className="shell admin-page">
      <header className="encabezado">
        <h1>Taller</h1>
        <div className="encabezado-acciones">
          <Link className="secondary-action admin-button" href="/admin/taller/mecanicos">
            Mecánicos
          </Link>
          {puedeGestionar ? (
            <Link className="primary-action admin-button" href="/admin/taller/nuevo">
              Recibir bici
            </Link>
          ) : null}
        </div>
      </header>

      <nav className="admin-tabs" aria-label="Etapas">
        {grupos.map((g) => (
          <Link key={g.valor} href={ruta({ ver: g.valor === "activos" ? null : g.valor, pagina: 1 })} aria-current={g.valor === grupo ? "page" : undefined}>
            {g.texto}
            <span className="tll-conteo">{contarGrupo(lista.por_estado, g.valor)}</span>
          </Link>
        ))}
      </nav>

      <FormularioBusqueda ruta="/admin/taller" etiqueta="Buscar por número, cliente o bici" q={q} ocultos={grupo === "activos" ? {} : { ver: grupo }} restablecer={filtrado ? ruta({ q: null, mecanico: null, pagina: 1 }) : null}>
        <SelectorFiltro id="filtro-mecanico" nombre="mecanico" etiqueta="Mecánico" valor={mecanico} opciones={mecanicos} todas="Todos" />
      </FormularioBusqueda>

      {lista.filas.length === 0 ? (
        <div className="vacio">
          <h2>{filtrado ? "Sin coincidencias" : grupo === "activos" ? "No hay bicis en el taller" : "Nada en esta etapa"}</h2>
          <p>{filtrado ? "Prueba con otro texto o quita el filtro." : "Recibe una bici para abrir el primero."}</p>
          {!filtrado && grupo === "activos" && puedeGestionar ? (
            <Link className="secondary-action admin-button" href="/admin/taller/nuevo">
              Recibir bici
            </Link>
          ) : null}
        </div>
      ) : (
        <>
          <ResumenResultados total={lista.total} pagina={pagina} unidad={["trabajo", "trabajos"]} />
          <ul className="tll-tablero">
            {lista.filas.map((v) => {
              const tarde = atrasado(v, hoy);
              return (
                <li key={v.id}>
                  <Link href={`/admin/taller/${v.id}`} className="tll-fila">
                    <span className="tll-numero cifra">{numeroVoucher(v.numero)}</span>
                    <span className="tll-principal">
                      <strong>{v.titulo}</strong>
                      <span>
                        {nombreBici(v.bicicleta)} · {v.cliente}
                        {externos.has(v.id) ? " · Cliente externo" : ""}
                      </span>
                    </span>
                    <span className="tll-etapa">
                      <span className="estado-tag" data-tono={tonoEstado[v.estado]}>
                        {textoEstado[v.estado]}
                      </span>
                      <TramoMini estado={v.estado} />
                      {v.por_aprobar ? <span className="estado-tag" data-tono="oro">Por aprobar</span> : null}
                    </span>
                    <span className="tll-mecanico">{v.mecanico ?? <span className="muted">Sin mecánico</span>}</span>
                    <span className="tll-fecha" data-tarde={tarde || undefined}>
                      {v.prometido_para ? (
                        <>
                          <span className="tll-rotulo">{tarde ? "Atrasada" : "Para"}</span> {formatearDiaCorto(v.prometido_para)}
                        </>
                      ) : (
                        <span className="muted">Sin fecha</span>
                      )}
                    </span>
                    <span className="tll-dinero cifra">
                      {v.total_centavos != null ? formatMxn(v.total_centavos) : <span className="muted">Sin cotizar</span>}
                      {(v.pendiente_centavos ?? 0) > 0 ? <small>Pendiente {formatMxn(v.pendiente_centavos!)}</small> : v.cargo_id ? <small className="tll-pagado">Pagado</small> : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Paginacion pagina={pagina} total={lista.total} enlace={(n) => ruta({ pagina: n })} etiqueta="Páginas de trabajos" />
        </>
      )}
    </main>
  );
}
