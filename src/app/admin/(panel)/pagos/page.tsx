import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { listarFamilias } from "../../../../modules/academia/admin/datos";
import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";
import { textoMotivoCoincidencia } from "../../../../modules/finanzas/cobros/coincidencias";
import { historialPagos, listarPosiblesDuplicados, type PosibleDuplicado } from "../../../../modules/finanzas/cobros/datos";
import { filtrandoPagos, leerFiltrosPagos, rutaPagos, type FiltrosPagos } from "../../../../modules/finanzas/historial";
import { conRetorno } from "../../../../modules/academia/admin/listados";
import { FormularioBusqueda, Paginacion, ResumenResultados } from "../../../../shared/listado";
import { esConsultaCanonica, TAMANO_PAGINA, totalPaginas } from "../../../../shared/listados";
import { VolverAFila } from "../../../../shared/volver-a-fila";
import { redirect } from "next/navigation";
import { disponiblePago, numeroRecibo, textoMedio, type EstadoPago } from "../../../../modules/finanzas/cobros/saldos";
import { formatearDia } from "../../../../modules/finanzas/planes/vigencia";
import { formatUsd } from "../../../../shared/format-usd";

export const metadata: Metadata = { title: "Pagos | Administración Leones FC" };

const bandejas: { estado: EstadoPago; texto: string; vacio: string }[] = [
  { estado: "en_revision", texto: "Por revisar", vacio: "No hay comprobantes por revisar." },
  { estado: "validado", texto: "Validados", vacio: "Todavía no hay pagos validados." },
  { estado: "observado", texto: "Corrección pedida", vacio: "No hay comprobantes esperando corrección." },
  { estado: "vinculado", texto: "Vinculados", vacio: "No hay comprobantes vinculados a pagos de oficina." },
  { estado: "anulado", texto: "Anulados", vacio: "No hay pagos anulados." },
];

const textoEstadoBreve = { en_revision: "en revisión", validado: "validado" } as const;

type FilaConReparto = { origen: string; modo?: "cargos" | "anticipo" | "ayuda" | null; sustituye_pago_id?: string | null; vinculado_recibo?: number | null };

// Lo que conviene saber antes de abrir un comprobante de la cola.
function MarcaReparto({ p }: { p: FilaConReparto }) {
  if (p.origen !== "familia") return null;
  return (
    <>
      {p.modo === "ayuda" ? <span className="estado-tag marca-ayuda">Pidió ayuda</span> : null}
      {p.modo === "anticipo" ? <span className="estado-tag">Solo saldo a favor</span> : null}
      {!p.modo ? <span className="estado-tag">Sin reparto</span> : null}
      {p.sustituye_pago_id ? <span className="estado-tag">Corrige otro</span> : null}
    </>
  );
}

function DatosDuplicado({ d, otro }: { d: PosibleDuplicado; otro?: boolean }) {
  const recibo = otro ? d.otro_recibo_numero : d.recibo_numero;
  const fecha = otro ? d.otro_fecha_pago : d.fecha_pago;
  const referencia = otro ? d.otro_referencia : d.referencia;
  return (
    <Link href={`/admin/pagos/${otro ? d.coincide_con : d.pago_id}`}>
      {recibo !== null ? `Recibo ${numeroRecibo(recibo)}` : "Comprobante"} · {formatearDia(fecha)}
      {referencia ? ` · ${referencia}` : ""} · {textoEstadoBreve[otro ? d.otro_estado : d.estado]}
    </Link>
  );
}

// Pares de pagos parecidos ya registrados. Solo lectura: decidir si son el
// mismo abono y corregirlo sigue los caminos de cada pago.
function PosiblesRepetidos({ duplicados }: { duplicados: PosibleDuplicado[] }) {
  const pendientes = duplicados.filter((d) => !d.confirmado);
  const confirmados = duplicados.filter((d) => d.confirmado);
  if (duplicados.length === 0) return <p className="empty-note">No hay pagos parecidos entre sí.</p>;
  return (
    <>
      {[
        { lista: pendientes, titulo: "Sin revisar", vacio: "Todos los pares tienen un motivo registrado." },
        { lista: confirmados, titulo: "Confirmados como pagos distintos", vacio: "Ningún par se confirmó todavía." },
      ].map(({ lista, titulo, vacio }) => (
        <section key={titulo} aria-label={titulo} className="duplicados-grupo">
          <h2 className="section-title">
            {titulo} ({lista.length})
          </h2>
          {lista.length === 0 ? (
            <p className="empty-note">{vacio}</p>
          ) : (
            <ul className="document-list">
              {lista.map((d) => (
                <li key={`${d.pago_id}-${d.coincide_con}`} className="admin-card document-card">
                  <div className="document-heading">
                    <h3>
                      {d.familia} · {formatUsd(d.importe_centavos)} · {textoMedio[d.medio]}
                    </h3>
                    <span className="estado-tag">{textoMotivoCoincidencia[d.motivo]}</span>
                  </div>
                  <p className="document-file">
                    <DatosDuplicado d={d} />
                    <DatosDuplicado d={d} otro />
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

export default async function PagosAdminPage({ searchParams }: PageProps<"/admin/pagos">) {
  const { supabase } = await exigirAdministrador("/admin/pagos");
  const parametros = await searchParams;
  const filtros = leerFiltrosPagos(parametros);
  const actual = rutaPagos(filtros);
  if (!esConsultaCanonica(parametros, actual)) redirect(actual);
  const repetidos = filtros.estado === "repetidos";
  const bandeja = bandejas.find((b) => b.estado === filtros.estado) ?? bandejas[0];
  const [historial, familias, duplicados] = await Promise.all([
    repetidos ? Promise.resolve(null) : historialPagos(supabase, { ...filtros, estado: bandeja.estado }, filtros.pagina, TAMANO_PAGINA),
    listarFamilias(supabase),
    listarPosiblesDuplicados(supabase),
  ]);
  if (historial && historial.filas.length === 0 && historial.total > 0) redirect(rutaPagos({ ...filtros, pagina: totalPaginas(historial.total) }));
  // Pagos con un parecido sin motivo registrado: se marcan en las bandejas.
  const sinRevisar = new Set(duplicados.filter((d) => !d.confirmado).flatMap((d) => [d.pago_id, d.coincide_con]));
  const filtrando = filtrandoPagos(filtros);
  const ruta = (cambios: Partial<FiltrosPagos>) => rutaPagos({ ...filtros, ...cambios });
  const familiaFiltrada = filtros.familia ? familias.find((f) => f.id === filtros.familia) : undefined;

  return (
    <main className="shell admin-page">
      <h1>Pagos</h1>
      <p className="admin-lead">
        Abre un comprobante para comparar lo que llegó con lo que pidió la familia y confirmarlo de una vez. Lo que no apliques a un cargo queda como saldo a favor de la familia.
      </p>
      <nav className="admin-tabs" aria-label="Estado de los pagos">
        {bandejas.map((b) => (
          <Fragment key={b.estado}>
            <Link href={ruta({ estado: b.estado, pagina: 1 })} aria-current={!repetidos && b.estado === bandeja.estado ? "page" : undefined}>
              {b.texto}
            </Link>
            {b.estado === "en_revision" ? <Link href="/admin/pagos/cobros">Cobros</Link> : null}
          </Fragment>
        ))}
        <Link href="/admin/pagos?estado=repetidos" aria-current={repetidos ? "page" : undefined}>
          Posibles repetidos{sinRevisar.size > 0 ? ` (${duplicados.filter((d) => !d.confirmado).length})` : ""}
        </Link>
      </nav>
      {repetidos || !historial ? (
        <PosiblesRepetidos duplicados={duplicados} />
      ) : (
        <>
          <FormularioBusqueda
            key={actual}
            ruta="/admin/pagos"
            etiqueta="Buscar por familia, referencia o recibo"
            q={filtros.q}
            ocultos={{
              ...(bandeja.estado === "en_revision" ? {} : { estado: bandeja.estado }),
              ...(filtros.familia ? { familia: filtros.familia } : {}),
            }}
            restablecer={filtrando ? rutaPagos({ ...filtros, q: "", familia: null, medio: null, desde: null, hasta: null, pagina: 1 }) : null}
          >
            <div className="field">
              <label htmlFor="filtro-medio">Medio</label>
              <select id="filtro-medio" name="medio" defaultValue={filtros.medio ?? ""}>
                <option value="">Todos</option>
                <option value="transferencia">Transferencia</option>
                <option value="efectivo">Efectivo</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="filtro-desde">Pagado desde</label>
              <input id="filtro-desde" name="desde" type="date" defaultValue={filtros.desde ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="filtro-hasta">Hasta</label>
              <input id="filtro-hasta" name="hasta" type="date" defaultValue={filtros.hasta ?? ""} />
            </div>
          </FormularioBusqueda>
          {familiaFiltrada ? (
            <p className="admin-fact historial-familia">
              Solo pagos de <strong>{familiaFiltrada.nombre}</strong>. <Link href={ruta({ familia: null, pagina: 1 })}>Ver todas las familias</Link>
            </p>
          ) : null}
          <ResumenResultados total={historial.total} pagina={filtros.pagina} unidad={["pago", "pagos"]} />
          {historial.total > 0 ? (
            <p className="admin-fact historial-total">
              Importe de {historial.total === 1 ? "este pago" : `los ${historial.total} pagos`}: <strong>{formatUsd(historial.importe)}</strong>
            </p>
          ) : null}
          {historial.filas.length === 0 ? (
            <p className="empty-note">{filtrando ? "Ningún pago coincide con la búsqueda." : bandeja.vacio}</p>
          ) : (
            <ul className="document-list" aria-label={bandeja.texto}>
              {historial.filas.map((p) => (
                <li key={p.id} id={`pago-${p.id}`} className="admin-card document-card">
                  <div className="document-heading">
                    <h2>
                      <Link href={conRetorno(`/admin/pagos/${p.id}`, actual, `pago-${p.id}`)}>
                        {p.familia} · {formatUsd(p.importe_centavos ?? p.importe_declarado_centavos)}
                      </Link>
                    </h2>
                    {sinRevisar.has(p.id) ? <span className="estado-tag posible-repetido">Posible repetido</span> : null}
                    {p.estado === "en_revision" ? <MarcaReparto p={p as FilaConReparto} /> : null}
                  </div>
                  <p className="document-file">
                    <span>
                      {textoMedio[p.medio]} del {formatearDia(p.fecha_pago)}
                      {p.referencia ? ` · ${p.referencia}` : ""} · recibido {formatearFecha(p.registrado_en)}
                    </span>
                    {p.estado === "validado" && p.recibo_numero !== null ? (
                      <span>
                        Recibo {numeroRecibo(p.recibo_numero)} · aplicado {formatUsd(p.aplicado)} · disponible {formatUsd(disponiblePago(p, p.aplicado))}
                      </span>
                    ) : null}
                    {p.estado === "anulado" && p.recibo_numero !== null ? (
                      <span>
                        Recibo {numeroRecibo(p.recibo_numero)} anulado el {formatearFecha(p.anulado_en!)}
                      </span>
                    ) : null}
                  </p>
                  {p.estado === "anulado" ? (
                    <p className="document-observation">
                      <strong>Motivo de la anulación:</strong> {p.motivo_anulacion}
                    </p>
                  ) : null}
                  {p.estado === "vinculado" ? (
                    <p className="document-observation">
                      Corresponde al pago de oficina
                      {(p as FilaConReparto).vinculado_recibo ? ` con recibo ${numeroRecibo((p as FilaConReparto).vinculado_recibo!)}` : ""}. No generó otro ingreso.
                    </p>
                  ) : null}
                  {p.estado === "observado" ? (
                    <p className="document-observation">
                      <strong>Corrección pedida:</strong> {p.observacion}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <Paginacion pagina={filtros.pagina} total={historial.total} enlace={(n) => ruta({ pagina: n })} etiqueta="Páginas de pagos" />
          <VolverAFila />
        </>
      )}

      <section className="admin-card admin-block" aria-labelledby="registrar-titulo">
        <h2 id="registrar-titulo">Registrar un pago recibido</h2>
        <p className="admin-fact">Para transferencias o efectivo que la familia no envió por la plataforma. En el siguiente paso eliges qué cargos paga; queda validado con su recibo.</p>
        <form className="admin-form" method="get" action="/admin/pagos/cobrar" aria-label="Elegir familia para registrar un pago">
          <div className="field">
            <label htmlFor="registro-familia">Familia</label>
            <select id="registro-familia" name="familia" required defaultValue="">
              <option value="" disabled>
                Elige una familia
              </option>
              {familias
                .filter((f) => f.archivado_en === null)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nombre}
                  </option>
                ))}
            </select>
          </div>
          <div className="admin-form-actions">
            <button type="submit" className="primary-action admin-button">
              Continuar
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
