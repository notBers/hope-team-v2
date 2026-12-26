import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../modules/areas/areas";
import { Encabezado } from "../../../../modules/finanzas/encabezado";
import { crearLote, pausarProgramador } from "../../../../modules/finanzas/emision/acciones";
import {
  configuracionEn,
  leerProgramador,
  listarConfiguraciones,
  listarLotes,
  vistaEmision,
  type FilaVista,
  type ResumenLote,
  type VistaEmision,
} from "../../../../modules/finanzas/emision/datos";
import { periodoPorEmitir, textoEstadoPrevisto, textoOrigenLote, type EstadoPrevisto } from "../../../../modules/finanzas/emision/textos";
import { listarPlanes } from "../../../../modules/finanzas/planes/datos";
import { leerDia } from "../../../../modules/finanzas/planes/validacion";
import { formatearDia, hoyEnMexicoIso } from "../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../shared/format-mxn";
import { Paginacion, ResumenResultados } from "../../../../shared/listado";
import { construirRuta, leerPagina, TAMANO_PAGINA, valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Cobro automático" };

const estadosPrevistos: EstadoPrevisto[] = ["emitir", "revision", "omitido", "cubierto", "beca", "ya_procesado"];

function ResultadoLote({ l }: { l: ResumenLote }) {
  const partes = [
    l.emitidos > 0 ? `${l.emitidos} emitidos` : null,
    l.pendientes > 0 ? `${l.pendientes} pendientes` : null,
    l.revisiones > 0 ? `${l.revisiones} para revisar` : null,
    l.fallidos > 0 ? `${l.fallidos} con falla` : null,
    l.omitidos > 0 ? `${l.omitidos} omitidos` : null,
    l.cubiertos + l.becas > 0 ? `${l.cubiertos + l.becas} sin cargo nuevo` : null,
  ].filter(Boolean);
  return <>{partes.length > 0 ? partes.join(" · ") : "Sin candidatos"}</>;
}

function conteoPrevisto(t: VistaEmision["totales"], estado: EstadoPrevisto): number {
  return estado === "emitir" ? t.emitir : t[estado];
}

function plural(n: number, uno: string, varios: string) {
  return `${n} ${n === 1 ? uno : varios}`;
}

// Resumen en una frase, solo con lo que aparece.
function resumenVista(t: VistaEmision["totales"]): string {
  const partes = [
    t.cubierto > 0 ? `${plural(t.cubierto, "ya tiene", "ya tienen")} cargo` : null,
    t.beca > 0 ? `${t.beca} con beca total` : null,
    t.omitido > 0 ? plural(t.omitido, "se omite", "se omiten") : null,
    t.ya_procesado > 0 ? plural(t.ya_procesado, "ya procesado", "ya procesados") : null,
  ].filter(Boolean);
  const frases = [`${plural(t.candidatos, "candidato", "candidatos")}${partes.length > 0 ? `: ${partes.join(", ")}` : ""}.`];
  if (t.cuenta_ambigua > 0) frases.push(`${plural(t.cuenta_ambigua, "alumno está", "alumnos están")} en más de una cuenta: su saldo a favor queda para revisión.`);
  if (t.saldo_aplicado_centavos > 0) frases.push("El saldo a favor es una estimación; al emitir se vuelve a calcular.");
  return frases.join(" ");
}

function TablaVista({ filas }: { filas: FilaVista[] }) {
  return (
    <div className="admin-card emision-tabla">
      <table className="admin-table" aria-label="Candidatos de la vista previa">
        <thead>
          <tr>
            <th scope="col">Alumno</th>
            <th scope="col">Plan y período</th>
            <th scope="col">Resultado</th>
            <th scope="col" className="importe">
              Importe
            </th>
            <th scope="col" className="importe">
              Saldo a favor
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={`${f.plan_id}-${f.alumno_id}`}>
              <th scope="row">
                <Link href={`/admin/alumnos/${f.alumno_id}`}>{f.alumno}</Link>
              </th>
              <td data-etiqueta="Plan">
                {f.plan} · {formatearDia(f.periodo_desde)} al {formatearDia(f.periodo_hasta)}
              </td>
              <td data-etiqueta="Resultado">
                <span className={`estado-tag emision-${f.estado}`}>{textoEstadoPrevisto[f.estado]}</span>
                {f.cuenta_ambigua ? <span className="muted"> El saldo a favor no se aplicó solo porque el alumno está en más de una cuenta. Revísalo y aplícalo a mano.</span> : null}
                {f.motivo ? <span className="emision-motivo">{f.motivo}</span> : null}
              </td>
              <td data-etiqueta="Importe" className="importe">
                {f.importe_centavos !== null && f.estado !== "ya_procesado" ? formatMxn(f.importe_centavos) : "—"}
              </td>
              <td data-etiqueta="Saldo a favor" className="importe">
                {f.saldo_aplicado_centavos > 0 ? formatMxn(f.saldo_aplicado_centavos) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function EmisionPage({ searchParams }: PageProps<"/admin/emision">) {
  const { supabase, area, puedeGestionar } = await exigirArea("/admin/emision", "academia");
  const { data: general } = await supabase.rpc("es_general");
  const parametros = await searchParams;
  const hoy = hoyEnMexicoIso();

  // Vista previa pedida por la URL: fecha (hoy o anterior) y, para recuperar
  // un período, plan e inicio del período.
  const pedirVista = valor(parametros, "vista") === "si";
  const fechaLeida = leerDia(valor(parametros, "fecha") ?? hoy, "la fecha");
  const fecha = "error" in fechaLeida || fechaLeida.datos > hoy ? hoy : fechaLeida.datos;
  const planPedido = valor(parametros, "plan");
  const plan = esUuid(planPedido) ? planPedido : null;
  const periodoLeido = valor(parametros, "periodo") ? leerDia(valor(parametros, "periodo") ?? null, "el período") : null;
  const periodo = periodoLeido && "datos" in periodoLeido ? periodoLeido.datos : null;
  const estadoPedido = valor(parametros, "resultado");
  const resultado = estadosPrevistos.find((e) => e === estadoPedido) ?? null;
  const paginaVista = leerPagina(valor(parametros, "pv"));
  const paginaLotes = leerPagina(valor(parametros, "pagina"));

  const [programador, configuraciones, planes, lotes, vista] = await Promise.all([
    leerProgramador(supabase),
    listarConfiguraciones(supabase),
    listarPlanes(supabase, area.id),
    listarLotes(supabase, paginaLotes, area.id),
    pedirVista && puedeGestionar ? vistaEmision(supabase, { fecha, plan, periodo, area: area.id }) : Promise.resolve(null),
  ]);
  const automaticos = planes.filter((p) => p.archivado_en === null && (p.periodicidad === "mensual" || p.periodicidad === "semanal"));
  const filasVista = vista && "vista" in vista ? vista.vista.candidatos.filter((f) => resultado === null || f.estado === resultado) : [];
  const paginaFilas = filasVista.slice((paginaVista - 1) * TAMANO_PAGINA, paginaVista * TAMANO_PAGINA);
  const rutaVista = (extra: Record<string, string | number | null>) =>
    construirRuta("/admin/emision", { vista: "si", fecha, plan, periodo: plan ? periodo : null, resultado, ...extra });

  return (
    <main className="shell admin-page">
      <Encabezado titulo="Cobro automático" area={area} />
      <p className="admin-lead">Revisa la vista previa antes de emitir. Nadie recibe dos veces el mismo cargo; lo que no se puede calcular queda para revisión.</p>

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="programador-titulo">
          <h2 id="programador-titulo">
            Programador
            <span className={`status-tag ${programador?.pausado === false ? "programador-activo" : "programador-pausado"}`}>
              {programador?.pausado === false ? "Activo" : "En pausa"}
            </span>
          </h2>
          <p className="admin-fact">
            {programador?.ultima_ejecucion_en
              ? `Última ejecución: ${formatearFecha(programador.ultima_ejecucion_en)}, para el ${formatearDia(programador.ultima_fecha_referencia!)}.`
              : "El servidor todavía no lo ejecutó."}
          </p>
          {general === true ? (
          <FormularioAccion
            accion={pausarProgramador.bind(null, programador?.pausado === false)}
            boton={programador?.pausado === false ? "Pausar" : "Activar"}
            enviando="Guardando…"
            variante={programador?.pausado === false ? "secundario" : "principal"}
            etiqueta="Estado del programador"
            className="admin-inline"
          >
            <div className="field field-medium">
              <label htmlFor="lote-maximo">Candidatos por ejecución</label>
              <input id="lote-maximo" name="lote_maximo" inputMode="numeric" defaultValue={programador?.lote_maximo ?? 25} required />
            </div>
          </FormularioAccion>
          ) : (
            <p className="field-help">Lo activa o pausa la administración general.</p>
          )}
        </section>

        <section className="admin-card" aria-labelledby="planes-emision-titulo">
          <h2 id="planes-emision-titulo">Planes</h2>
          {automaticos.length === 0 ? (
            <p className="empty-note">
              No hay planes mensuales o semanales. <Link href="/admin/planes">Ir a Planes y servicios</Link>
            </p>
          ) : null}
          <ul className="admin-history emision-planes" aria-label="Configuración por plan">
            {automaticos.map((p) => {
              const vigente = configuracionEn(configuraciones, p.id, hoy);
              const proxima = configuraciones.find((c) => c.plan_id === p.id && c.vigente_desde > hoy);
              const siguiente = vigente?.activa ? periodoPorEmitir(p.periodicidad as "mensual" | "semanal", hoy, vigente.dias_anticipacion) : null;
              return (
                <li key={p.id}>
                  <div>
                    <Link href={`/admin/planes#plan-${p.id}`}>{p.nombre}</Link>
                    <span className="estado-tag">{!vigente ? "Sin configurar" : vigente.activa ? "Automática" : "En pausa"}</span>
                  </div>
                  {siguiente && vigente && siguiente.desde >= vigente.inicio ? (
                    <span className="muted">
                      Hoy corresponde el período del {formatearDia(siguiente.desde)} al {formatearDia(siguiente.hasta)}.
                    </span>
                  ) : null}
                  {proxima ? <span className="muted"> Cambio programado desde el {formatearDia(proxima.vigente_desde)}.</span> : null}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {puedeGestionar ? (
      <section className="admin-block" aria-labelledby="vista-titulo">
        <h2 id="vista-titulo">Vista previa</h2>
        <p className="admin-fact">
          Elige una fecha para ver qué se emitiría ese día. Si además eliges un plan y el inicio de un período, puedes emitir un período que quedó sin emitir, aunque el plan esté en pausa.
        </p>
        <Form action="/admin/emision" className="admin-filters" aria-label="Preparar vista previa">
          <input type="hidden" name="vista" value="si" />
          <div className="field">
            <label htmlFor="vista-fecha">Fecha de la emisión</label>
            <input id="vista-fecha" name="fecha" type="date" max={hoy} defaultValue={fecha} required />
          </div>
          <div className="field">
            <label htmlFor="vista-plan">Plan (para recuperar)</label>
            <select id="vista-plan" name="plan" defaultValue={plan ?? ""}>
              <option value="">Todos los planes</option>
              {automaticos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="vista-periodo">Inicio del período</label>
            <input id="vista-periodo" name="periodo" type="date" defaultValue={periodo ?? ""} />
          </div>
          <button type="submit" className="secondary-action admin-button">
            Ver vista previa
          </button>
        </Form>

        {vista && "error" in vista ? (
          <p className="form-alert" role="alert">
            {vista.error}
          </p>
        ) : null}
        {vista && "vista" in vista ? (
          <>
            <dl className="balance-summary emision-totales" aria-label="Totales de la vista previa">
              <div>
                <dt>Se emiten</dt>
                <dd>{vista.vista.totales.emitir}</dd>
              </div>
              <div>
                <dt>Importe</dt>
                <dd>{formatMxn(vista.vista.totales.importe_centavos)}</dd>
              </div>
              <div>
                <dt>Saldo a favor aplicado</dt>
                <dd>{formatMxn(vista.vista.totales.saldo_aplicado_centavos)}</dd>
              </div>
              <div>
                <dt>Para revisar</dt>
                <dd>{vista.vista.totales.revision}</dd>
              </div>
            </dl>
            <p className="admin-fact">{resumenVista(vista.vista.totales)}</p>
            <nav className="admin-tabs" aria-label="Resultado previsto">
              <Link href={rutaVista({ resultado: null })} aria-current={resultado === null ? "page" : undefined}>
                Todos ({vista.vista.totales.candidatos})
              </Link>
              {estadosPrevistos
                .filter((e) => conteoPrevisto(vista.vista.totales, e) > 0 || e === resultado)
                .map((e) => (
                  <Link key={e} href={rutaVista({ resultado: e })} aria-current={resultado === e ? "page" : undefined}>
                    {textoEstadoPrevisto[e]} ({conteoPrevisto(vista.vista.totales, e)})
                  </Link>
                ))}
            </nav>
            {filasVista.length === 0 ? (
              <p className="empty-note">No hay candidatos con ese resultado.</p>
            ) : (
              <>
                <ResumenResultados total={filasVista.length} pagina={paginaVista} unidad={["candidato", "candidatos"]} />
                <TablaVista filas={paginaFilas} />
                <Paginacion pagina={paginaVista} total={filasVista.length} enlace={(n) => rutaVista({ pv: n })} etiqueta="Páginas de la vista previa" />
              </>
            )}
            {vista.vista.totales.candidatos > vista.vista.totales.ya_procesado ? (
              <FormularioAccion accion={crearLote} boton="Crear lote" enviando="Creando…" etiqueta="Crear lote de emisión" className="admin-inline emision-crear">
                <input type="hidden" name="clave" value={randomUUID()} />
                <input type="hidden" name="p_area" value={area.id} />
                <input type="hidden" name="fecha" value={fecha} />
                <input type="hidden" name="plan" value={plan && periodo ? plan : ""} />
                <input type="hidden" name="periodo" value={plan && periodo ? periodo : ""} />
                <p className="field-help">
                  Al crear el lote se guardan estos alumnos. Después lo procesas y ves qué pasó con cada uno. Si la emisión automática de hoy ya los incluyó, no se repiten.
                </p>
              </FormularioAccion>
            ) : null}
          </>
        ) : null}
      </section>
      ) : null}

      <section className="admin-block" aria-labelledby="lotes-titulo">
        <h2 id="lotes-titulo">Lotes</h2>
        {lotes.total === 0 ? (
          <p className="empty-note">Todavía no hay lotes de emisión.</p>
        ) : (
          <>
            <ResumenResultados total={lotes.total} pagina={paginaLotes} unidad={["lote", "lotes"]} />
            <div className="admin-card emision-tabla">
              <table className="admin-table" aria-label="Lotes de emisión">
                <thead>
                  <tr>
                    <th scope="col">Lote</th>
                    <th scope="col">Resultado</th>
                    <th scope="col" className="importe">
                      Emitido
                    </th>
                    <th scope="col" className="importe">
                      Saldo aplicado
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lotes.filas.map((l) => (
                    <tr key={l.id}>
                      <th scope="row">
                        <Link href={`/admin/emision/lotes/${l.id}`}>
                          {textoOrigenLote[l.origen]} del {formatearDia(l.fecha_referencia)}
                          {l.plan ? ` · ${l.plan} desde ${formatearDia(l.periodo_desde!)}` : ""}
                        </Link>
                        <span className="muted emision-creado">Creado {formatearFecha(l.creado_en)}</span>
                      </th>
                      <td data-etiqueta="Resultado">
                        <ResultadoLote l={l} />
                      </td>
                      <td data-etiqueta="Emitido" className="importe">
                        {formatMxn(l.importe_centavos)}
                      </td>
                      <td data-etiqueta="Saldo aplicado" className="importe">
                        {formatMxn(l.aplicado_centavos)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={paginaLotes} total={lotes.total} enlace={(n) => construirRuta("/admin/emision", { pagina: n })} etiqueta="Páginas de lotes" />
          </>
        )}
      </section>
    </main>
  );
}
