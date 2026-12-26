import Link from "next/link";
import { formatMxn, formatMxnCorto } from "../../shared/format-mxn";
import { GraficaBarras } from "../../shared/grafica-barras";
import { diaCorto, etapas, hoyMexico, nombreMes, type Finanzas, type TableroComercial, type TableroEquipo } from "./datos";

type Tarea = { href: string; n: number; uno: string; varios: string; tono?: "peligro" | "alerta" | "oro" };

// Lo que espera una acción hoy. Solo aparece lo que tiene algo pendiente.
export function Pendientes({ tareas }: { tareas: Tarea[] }) {
  const vivas = tareas.filter((t) => t.n > 0);
  if (vivas.length === 0) return <p className="empty-note">Nada pendiente por ahora.</p>;
  return (
    <ul className="tareas">
      {vivas.map((t) => (
        <li key={t.href + t.varios}>
          <Link href={t.href} data-tono={t.tono ?? "oro"}>
            <strong className="cifra">{t.n}</strong>
            <span>{t.n === 1 ? t.uno : t.varios}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Dinero({ f }: { f: Finanzas }) {
  const cubierto = f.por_cobrar_centavos > 0 ? Math.round((f.vencido_centavos / f.por_cobrar_centavos) * 100) : 0;
  return (
    <dl className="telemetria">
      <div className="telemetria-principal">
        <dt>Cobrado este mes</dt>
        <dd className="cifra">{formatMxnCorto(f.cobrado_mes_centavos)}</dd>
      </div>
      <div>
        <dt>Por cobrar</dt>
        <dd className="cifra">{formatMxnCorto(f.por_cobrar_centavos)}</dd>
        {f.vencido_centavos > 0 ? (
          <dd className="telemetria-nota" data-tono="peligro">
            <Link href="/admin/pagos/cobros?vencidos=1">
              {formatMxnCorto(f.vencido_centavos)} vencido, {cubierto}%
            </Link>
          </dd>
        ) : (
          <dd className="telemetria-nota">Nada vencido</dd>
        )}
      </div>
      <div>
        <dt>En caja y bancos</dt>
        <dd className="cifra">{formatMxnCorto(f.saldo_cuentas_centavos)}</dd>
      </div>
      <div>
        <dt>Saldos a favor</dt>
        <dd className="cifra">{formatMxnCorto(f.a_favor_centavos)}</dd>
      </div>
    </dl>
  );
}

function Meses({ f }: { f: Finanzas }) {
  return (
    <GraficaBarras
      titulo="Últimos seis meses"
      etiquetas={f.meses.map((m) => nombreMes(m.mes))}
      series={[
        { clave: "emitido", nombre: "Cargos", valores: f.meses.map((m) => m.emitido) },
        { clave: "cobrado", nombre: "Cobrado", valores: f.meses.map((m) => m.cobrado) },
        { clave: "gastado", nombre: "Gastos", valores: f.meses.map((m) => m.gastado) },
      ]}
    />
  );
}

function Comprobantes({ f }: { f: Finanzas }) {
  return (
    <section aria-labelledby="t-comprobantes">
      <div className="bloque-titulo">
        <h2 id="t-comprobantes">Comprobantes por revisar</h2>
        {f.por_revisar > 0 ? <span className="cifra tenue">{formatMxn(f.por_revisar_centavos)}</span> : null}
      </div>
      {f.comprobantes.length === 0 ? (
        <p className="empty-note">Todo revisado.</p>
      ) : (
        <ul className="renglones">
          {f.comprobantes.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/pagos/${c.id}`}>
                <span>{c.familia}</span>
                <span className="tenue">{diaCorto(c.registrado_en)}</span>
                <span className="importe">{formatMxn(c.importe_centavos)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TableroDelEquipo({ d, children }: { d: TableroEquipo; children: React.ReactNode }) {
  const mayor = Math.max(1, ...d.categorias.map((c) => c.alumnos));
  return (
    <>
      <Pendientes
        tareas={[
          { href: "/admin/pagos", n: d.por_revisar, uno: "comprobante por revisar", varios: "comprobantes por revisar" },
          { href: "/admin/pagos/cobros?vencidos=1", n: d.vencidos, uno: "cargo vencido", varios: "cargos vencidos", tono: "peligro" },
          { href: "/admin/servicios", n: d.solicitudes, uno: "servicio solicitado", varios: "servicios solicitados" },
          { href: "/admin/documentos", n: d.documentos_pendientes, uno: "documento por revisar", varios: "documentos por revisar" },
          { href: "/admin/alumnos", n: d.sin_plan, uno: "alumno activo sin plan", varios: "alumnos activos sin plan", tono: "alerta" },
        ]}
      />
      <Dinero f={d} />
      <div className="tablero-rejilla">
        <div>
          <Meses f={d} />
          <Comprobantes f={d} />
        </div>
        <div>
          {children}
          <section aria-labelledby="t-riders">
            <div className="bloque-titulo">
              <h2 id="t-riders">Riders</h2>
              <span className="tenue">
                {d.alumnos_activos} activos{d.alumnos_suspendidos ? `, ${d.alumnos_suspendidos} suspendidos` : ""}
              </span>
            </div>
            <ul className="medidas">
              {d.categorias.map((c) => (
                <li key={c.nombre}>
                  <span>{c.nombre}</span>
                  <span className="medida" aria-hidden="true">
                    <i style={{ width: `${(c.alumnos / mayor) * 100}%` }} />
                  </span>
                  <strong className="cifra">{c.alumnos}</strong>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

export function TableroDeComercio({ d }: { d: TableroComercial }) {
  const hoy = hoyMexico();
  const mayor = Math.max(1, ...d.carga.map((c) => c.abiertos));
  return (
    <>
      <Pendientes
        tareas={[
          { href: "/admin/taller?etapa=sin_abrir", n: d.vouchers.solicitado ?? 0, uno: "voucher sin abrir", varios: "vouchers sin abrir" },
          { href: "/admin/taller", n: d.atrasados, uno: "trabajo atrasado", varios: "trabajos atrasados", tono: "peligro" },
          { href: "/admin/pagos", n: d.por_revisar, uno: "comprobante por revisar", varios: "comprobantes por revisar" },
          { href: "/admin/tienda/pedidos", n: d.pedidos_por_entregar, uno: "pedido por entregar", varios: "pedidos por entregar" },
          { href: "/admin/taller", n: d.sin_mecanico, uno: "voucher sin mecánico", varios: "vouchers sin mecánico", tono: "alerta" },
          { href: "/admin/servicios", n: d.solicitudes, uno: "servicio solicitado", varios: "servicios solicitados" },
        ]}
      />
      <section className="flujo" aria-label="Trabajos por etapa">
        {etapas.map(([clave, nombre]) => (
          <div key={clave} data-vacia={d.vouchers[clave] ? undefined : ""}>
            <strong className="cifra">{d.vouchers[clave] ?? 0}</strong>
            <span>{nombre}</span>
          </div>
        ))}
      </section>
      <Dinero f={d} />
      <div className="tablero-rejilla">
        <div>
          <section aria-labelledby="t-entregas">
            <div className="bloque-titulo">
              <h2 id="t-entregas">Próximas entregas</h2>
              <Link className="enlace" href="/admin/taller">
                Ver taller
              </Link>
            </div>
            {d.proximas_entregas.length === 0 ? (
              <p className="empty-note">Sin trabajos en curso.</p>
            ) : (
              <ul className="renglones">
                {d.proximas_entregas.map((v) => (
                  <li key={v.id}>
                    <Link href={`/admin/taller/${v.id}`}>
                      <span>
                        <strong className="cifra">{v.numero}</strong> {v.bicicleta ? `${v.bicicleta.marca} ${v.bicicleta.modelo}` : v.titulo}
                        <small>{v.cliente}</small>
                      </span>
                      <span className="tenue">{v.mecanico ?? "Sin mecánico"}</span>
                      <span className="estado-tag" data-tono={v.estado === "listo" ? "ok" : v.prometido_para && v.prometido_para < hoy ? "peligro" : "oro"}>
                        {v.estado === "listo" ? "Listo" : v.prometido_para ? diaCorto(v.prometido_para) : "Sin fecha"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <Meses f={d} />
          <Comprobantes f={d} />
        </div>
        <div>
          <section aria-labelledby="t-carga">
            <h2 id="t-carga">Carga por mecánico</h2>
            <ul className="medidas">
              {d.carga.map((c) => (
                <li key={c.mecanico}>
                  <span>{c.mecanico}</span>
                  <span className="medida" aria-hidden="true">
                    <i style={{ width: `${(c.abiertos / mayor) * 100}%` }} />
                  </span>
                  <strong className="cifra">{c.abiertos}</strong>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="t-inventario">
            <h2 id="t-inventario">Inventario bajo</h2>
            {d.inventario_bajo.length === 0 ? (
              <p className="empty-note">Existencias por encima del mínimo.</p>
            ) : (
              <ul className="renglones">
                {d.inventario_bajo.map((p) => (
                  <li key={p.producto_id + p.variante}>
                    <Link href={`/admin/tienda/productos/${p.producto_id}`}>
                      <span>
                        {p.producto}
                        <small>{p.variante}</small>
                      </span>
                      <span className="estado-tag" data-tono={p.disponible <= 0 ? "peligro" : "alerta"}>
                        {p.disponible <= 0 ? "Agotado" : `Quedan ${p.disponible}`}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {d.mas_vendidos.length > 0 ? (
            <section aria-labelledby="t-vendidos">
              <h2 id="t-vendidos">Más vendido en 90 días</h2>
              <ul className="renglones">
                {d.mas_vendidos.map((p) => (
                  <li key={p.producto}>
                    <div>
                      <span>{p.producto}</span>
                      <strong className="cifra">{p.unidades}</strong>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}
